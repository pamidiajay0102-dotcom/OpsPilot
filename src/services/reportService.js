/**
 * MongoDB queries behind the dashboard, analytics and reports.
 *
 * Every figure the API returns is computed here by the database from the ticket records, at request time.
 * Nothing in this file (or its callers) holds a precomputed or hardcoded statistic. Each builder is a pure
 * function returning a plain query / pipeline, so the same objects can be run against stored records in tests.
 */
const { OPEN_STATUSES, buildSlaFilter, responseOverdueExpr, resolutionOverdueExpr, countIf } = require('./slaService');

const HOUR_MS = 60 * 60 * 1000;
const FINISHED_STATUSES = Object.freeze(['resolved', 'closed']);

// ---- small expression helpers ---------------------------------------------------------------------------

const isDate = (field) => ({ $eq: [{ $type: field }, 'date'] });
const hoursBetween = (start, end) => ({ $divide: [{ $subtract: [end, start] }, HOUR_MS] });
const avgIf = (condition, value) => ({ $avg: { $cond: [condition, value, null] } });
const statusIn = (list) => ({ $in: ['$status', list] });
// The moment a ticket was finished. `closed` tickets always carry resolvedAt too, but be safe.
const DONE_AT = { $ifNull: ['$resolvedAt', '$closedAt'] };
// $ifNull makes a missing field behave like null, which compares below every date.
const resolvedInRange = (from) => ({ $and: [statusIn(FINISHED_STATUSES), isDate('$resolvedAt'), { $gte: ['$resolvedAt', from] }] });

// ---- dashboard + analytics ------------------------------------------------------------------------------

/** Ticket counts per status, optionally limited to a match filter. */
function buildStatusCountsPipeline(match = {}) {
  return [{ $match: match }, { $group: { _id: '$status', count: { $sum: 1 } } }];
}

/**
 * Average hours to first reply (tickets created in range) and to resolution (tickets resolved in range),
 * in one pass. No rows come back if no ticket qualifies; callers treat that as "no data" (null).
 */
function buildAveragesPipeline(from) {
  return [
    { $match: { $or: [{ createdAt: { $gte: from } }, { resolvedAt: { $gte: from } }] } },
    {
      $group: {
        _id: null,
        firstResponseHours: avgIf({ $and: [{ $gte: ['$createdAt', from] }, isDate('$firstRespondedAt')] }, hoursBetween('$createdAt', '$firstRespondedAt')),
        resolutionHours: avgIf(
          { $and: [isDate('$resolvedAt'), { $gte: [{ $ifNull: ['$resolvedAt', null] }, from] }] },
          hoursBetween('$createdAt', '$resolvedAt')
        ),
      },
    },
  ];
}

/** Tickets per UTC day, by the given date field (`createdAt` or `resolvedAt`), since `from`. */
function buildVolumePipeline(field, from) {
  return [
    { $match: { [field]: { $gte: from } } },
    { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: `$${field}` } }, count: { $sum: 1 } } },
  ];
}

/** Per priority, for tickets created since `from`: volume, outcome and speed. */
function buildPriorityBreakdownPipeline(from) {
  return [
    { $match: { createdAt: { $gte: from } } },
    {
      $group: {
        _id: '$priority',
        total: { $sum: 1 },
        open: countIf(statusIn(OPEN_STATUSES)),
        resolved: countIf(statusIn(FINISHED_STATUSES)),
        avgFirstResponseHours: avgIf(isDate('$firstRespondedAt'), hoursBetween('$createdAt', '$firstRespondedAt')),
        avgResolutionHours: avgIf(isDate('$resolvedAt'), hoursBetween('$createdAt', '$resolvedAt')),
      },
    },
  ];
}

/** Who raises the most tickets, grouped by requester email (works with or without a managed customer). */
function buildTopRequestersPipeline(from, limit = 5) {
  return [
    { $match: { createdAt: { $gte: from } } },
    { $group: { _id: '$requester.email', tickets: { $sum: 1 }, name: { $first: '$requester.name' }, customer: { $first: '$customer' } } },
    { $sort: { tickets: -1, _id: 1 } },
    { $limit: limit },
  ];
}

// ---- SLA reports ----------------------------------------------------------------------------------------

/**
 * SLA compliance per priority, for tickets created since `from`.
 * Only tickets with deadlines are "tracked" (older tickets are skipped until backfilled).
 *   met       the deadline was kept
 *   breached  the deadline was missed: answered/resolved late, or still open past the deadline
 *   pending   still open and the deadline has not passed yet
 */
function buildSlaReportPipeline(from, now = new Date()) {
  const tracked = isDate('$resolutionDueAt');
  const open = statusIn(OPEN_STATUSES);
  const finished = { $and: [statusIn(FINISHED_STATUSES), isDate(DONE_AT)] };
  const replied = isDate('$firstRespondedAt');
  const unanswered = { $ne: [{ $type: '$firstRespondedAt' }, 'date'] };
  const and = (...conditions) => ({ $and: conditions });
  const or = (...conditions) => ({ $or: conditions });

  return [
    { $match: { createdAt: { $gte: from } } },
    {
      $group: {
        _id: '$priority',
        total: { $sum: 1 },
        tracked: countIf(tracked),
        responseMet: countIf(and(tracked, replied, { $lte: ['$firstRespondedAt', '$firstResponseDueAt'] })),
        responseBreached: countIf(
          and(tracked, or(and(replied, { $gt: ['$firstRespondedAt', '$firstResponseDueAt'] }), and(unanswered, open, { $lt: ['$firstResponseDueAt', now] })))
        ),
        responsePending: countIf(and(tracked, unanswered, open, { $gte: ['$firstResponseDueAt', now] })),
        resolutionMet: countIf(and(tracked, finished, { $lte: [DONE_AT, '$resolutionDueAt'] })),
        resolutionBreached: countIf(and(tracked, or(and(finished, { $gt: [DONE_AT, '$resolutionDueAt'] }), and(open, { $lt: ['$resolutionDueAt', now] })))),
        resolutionPending: countIf(and(tracked, open, { $gte: ['$resolutionDueAt', now] })),
      },
    },
  ];
}

/** Tickets created since `from` that broke an SLA: answered late, resolved late, or overdue right now. */
function buildBreachesFilter(from, now = new Date()) {
  return {
    createdAt: { $gte: from },
    firstResponseDueAt: { $ne: null },
    resolutionDueAt: { $ne: null },
    $or: [
      { firstRespondedAt: { $ne: null }, $expr: { $gt: ['$firstRespondedAt', '$firstResponseDueAt'] } },
      { status: { $in: FINISHED_STATUSES }, $expr: { $gt: [DONE_AT, '$resolutionDueAt'] } },
      buildSlaFilter('response_overdue', now),
      buildSlaFilter('resolution_overdue', now),
    ],
  };
}

// ---- agent report ---------------------------------------------------------------------------------------

/**
 * One row per assignee: current open work (open + in progress), how much of it is overdue, and what they
 * resolved since `from` (and how much of that was on time). Unassigned tickets are not part of this.
 */
function buildAgentReportPipeline(from, now = new Date()) {
  const open = statusIn(OPEN_STATUSES);
  const done = resolvedInRange(from);
  const tracked = isDate('$resolutionDueAt');

  return [
    { $match: { assignee: { $ne: null }, $or: [{ status: { $in: OPEN_STATUSES } }, { resolvedAt: { $gte: from } }] } },
    {
      $group: {
        _id: '$assignee',
        open: countIf(open),
        inProgress: countIf({ $eq: ['$status', 'in_progress'] }),
        overdue: countIf({ $and: [open, { $or: [responseOverdueExpr(now), resolutionOverdueExpr(now)] }] }),
        resolved: countIf(done),
        resolvedOnTime: countIf({ $and: [done, tracked, { $lte: ['$resolvedAt', '$resolutionDueAt'] }] }),
        resolvedLate: countIf({ $and: [done, tracked, { $gt: ['$resolvedAt', '$resolutionDueAt'] }] }),
        avgResolutionHours: avgIf(done, hoursBetween('$createdAt', '$resolvedAt')),
      },
    },
  ];
}

module.exports = {
  HOUR_MS,
  FINISHED_STATUSES,
  buildStatusCountsPipeline,
  buildAveragesPipeline,
  buildVolumePipeline,
  buildPriorityBreakdownPipeline,
  buildTopRequestersPipeline,
  buildSlaReportPipeline,
  buildBreachesFilter,
  buildAgentReportPipeline,
};
