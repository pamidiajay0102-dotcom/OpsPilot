/**
 * SLA (service level agreement) rules.
 *
 * Every ticket gets two deadlines, both measured in calendar hours from the moment it was created:
 *   - firstResponseDueAt: when staff must have sent the first public reply
 *   - resolutionDueAt:    when the ticket must be resolved
 * Higher priority means a tighter deadline. The clock stops when the ticket is resolved or closed.
 *
 * Everything that can be expressed as a MongoDB query is: the overdue filters and the summary / workload
 * aggregations below are plain query objects, so the database does the work, not the application.
 */

const HOUR_MS = 60 * 60 * 1000;

// Hours allowed, by priority. Single source of truth: change numbers here and nowhere else.
const SLA_POLICY = Object.freeze({
  urgent: Object.freeze({ firstResponseHours: 1, resolutionHours: 4 }),
  high: Object.freeze({ firstResponseHours: 4, resolutionHours: 24 }),
  medium: Object.freeze({ firstResponseHours: 8, resolutionHours: 72 }),
  low: Object.freeze({ firstResponseHours: 24, resolutionHours: 168 }),
});

// A ticket is "at risk" when it is not overdue yet but a deadline falls within this window.
const AT_RISK_WINDOW_MS = HOUR_MS;

// Statuses where the SLA clock is running. Defined here (not imported from the Ticket model) so the
// Ticket model can use this file without a circular dependency.
const OPEN_STATUSES = Object.freeze(['open', 'in_progress']);

const SLA_FILTERS = Object.freeze(['overdue', 'response_overdue', 'resolution_overdue', 'at_risk']);

function computeDeadlines(priority, from = new Date()) {
  const policy = SLA_POLICY[priority];
  if (!policy) throw new Error(`No SLA policy for priority "${priority}"`);
  const start = new Date(from).getTime();
  return {
    firstResponseDueAt: new Date(start + policy.firstResponseHours * HOUR_MS),
    resolutionDueAt: new Date(start + policy.resolutionHours * HOUR_MS),
  };
}

/**
 * Describes where a ticket stands against its SLA at `now`. Pure: works on any object with the ticket's
 * fields, so it is used for the `sla` field in API responses.
 *
 * firstResponse.state: pending | overdue | met | breached | not_applicable | unknown
 * resolution.state:    on_track | at_risk | overdue | met | breached | unknown
 */
function evaluateSla(ticket, now = new Date()) {
  const t = now.getTime();
  const isOpen = OPEN_STATUSES.includes(ticket.status);
  const responseDue = ticket.firstResponseDueAt ? new Date(ticket.firstResponseDueAt).getTime() : null;
  const resolutionDue = ticket.resolutionDueAt ? new Date(ticket.resolutionDueAt).getTime() : null;

  let firstResponseState;
  if (responseDue === null) firstResponseState = 'unknown'; // ticket predates SLA tracking
  else if (ticket.firstRespondedAt) {
    firstResponseState = new Date(ticket.firstRespondedAt).getTime() <= responseDue ? 'met' : 'breached';
  } else if (!isOpen) firstResponseState = 'not_applicable'; // resolved without a public reply
  else firstResponseState = t > responseDue ? 'overdue' : 'pending';

  let resolutionState;
  let minutesRemaining = null;
  if (resolutionDue === null) resolutionState = 'unknown';
  else if (!isOpen) {
    const doneAt = ticket.resolvedAt || ticket.closedAt;
    resolutionState = doneAt && new Date(doneAt).getTime() <= resolutionDue ? 'met' : 'breached';
  } else {
    minutesRemaining = Math.round((resolutionDue - t) / 60000);
    if (t > resolutionDue) resolutionState = 'overdue';
    else if (resolutionDue - t <= AT_RISK_WINDOW_MS) resolutionState = 'at_risk';
    else resolutionState = 'on_track';
  }

  const responseAtRisk = firstResponseState === 'pending' && responseDue - t <= AT_RISK_WINDOW_MS;

  return {
    firstResponseDueAt: ticket.firstResponseDueAt || null,
    resolutionDueAt: ticket.resolutionDueAt || null,
    firstRespondedAt: ticket.firstRespondedAt || null,
    firstResponse: { state: firstResponseState },
    resolution: { state: resolutionState, minutesRemaining },
    isOverdue: firstResponseState === 'overdue' || resolutionState === 'overdue',
    isAtRisk: !(firstResponseState === 'overdue' || resolutionState === 'overdue') && (responseAtRisk || resolutionState === 'at_risk'),
  };
}

// ---- MongoDB queries (find filters) ---------------------------------------------------------------------

// Open ticket nobody has answered yet, whose first-response deadline has passed.
// (A missing or null deadline never matches `$lt`, so tickets from before SLA tracking are never "overdue".)
const responseOverdueFilter = (now) => ({
  status: { $in: OPEN_STATUSES },
  firstRespondedAt: null,
  firstResponseDueAt: { $lt: now },
});

// Open ticket whose resolution deadline has passed.
const resolutionOverdueFilter = (now) => ({
  status: { $in: OPEN_STATUSES },
  resolutionDueAt: { $lt: now },
});

/** Returns the filter for ?sla=<kind>, or throws for an unknown kind. */
function buildSlaFilter(kind, now = new Date()) {
  const soon = new Date(now.getTime() + AT_RISK_WINDOW_MS);
  switch (kind) {
    case 'response_overdue':
      return responseOverdueFilter(now);
    case 'resolution_overdue':
      return resolutionOverdueFilter(now);
    case 'overdue':
      return { $or: [responseOverdueFilter(now), resolutionOverdueFilter(now)] };
    case 'at_risk':
      // Not overdue yet, but a deadline falls within the next hour.
      return {
        status: { $in: OPEN_STATUSES },
        $nor: [responseOverdueFilter(now), resolutionOverdueFilter(now)],
        $or: [
          { firstRespondedAt: null, firstResponseDueAt: { $gte: now, $lte: soon } },
          { resolutionDueAt: { $gte: now, $lte: soon } },
        ],
      };
    default:
      throw new Error(`Unknown SLA filter "${kind}"`);
  }
}

// ---- MongoDB aggregation pieces -------------------------------------------------------------------------

const hasDate = (field) => ({ $eq: [{ $type: field }, 'date'] });

// The same overdue rules as above, written as aggregation expressions. `$ifNull` turns a missing field into
// null, because in aggregation a missing field is NOT equal to null.
const responseOverdueExpr = (now) => ({
  $and: [
    { $eq: [{ $ifNull: ['$firstRespondedAt', null] }, null] },
    hasDate('$firstResponseDueAt'),
    { $lt: ['$firstResponseDueAt', now] },
  ],
});
const resolutionOverdueExpr = (now) => ({ $and: [hasDate('$resolutionDueAt'), { $lt: ['$resolutionDueAt', now] }] });

const countIf = (condition) => ({ $sum: { $cond: [condition, 1, 0] } });

// Open tickets per priority, with how many are overdue. One query for the whole dashboard.
function buildSummaryPipeline(now = new Date()) {
  return [
    { $match: { status: { $in: OPEN_STATUSES } } },
    {
      $group: {
        _id: '$priority',
        open: { $sum: 1 },
        responseOverdue: countIf(responseOverdueExpr(now)),
        resolutionOverdue: countIf(resolutionOverdueExpr(now)),
        overdue: countIf({ $or: [responseOverdueExpr(now), resolutionOverdueExpr(now)] }),
      },
    },
  ];
}

// Open and overdue tickets per assignee, for the given agent ids (ObjectIds).
function buildWorkloadPipeline(agentIds, now = new Date()) {
  return [
    { $match: { assignee: { $in: agentIds }, status: { $in: OPEN_STATUSES } } },
    {
      $group: {
        _id: '$assignee',
        open: { $sum: 1 },
        overdue: countIf({ $or: [responseOverdueExpr(now), resolutionOverdueExpr(now)] }),
      },
    },
  ];
}

module.exports = {
  SLA_POLICY,
  AT_RISK_WINDOW_MS,
  OPEN_STATUSES,
  SLA_FILTERS,
  computeDeadlines,
  evaluateSla,
  buildSlaFilter,
  buildSummaryPipeline,
  buildWorkloadPipeline,
  // Building blocks, shared with the reports so "overdue" means exactly the same thing everywhere.
  responseOverdueExpr,
  resolutionOverdueExpr,
  countIf,
};
