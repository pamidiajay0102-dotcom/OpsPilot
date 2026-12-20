const Ticket = require('../models/Ticket');
const asyncHandler = require('../utils/asyncHandler');
const { SLA_POLICY, AT_RISK_WINDOW_MS, buildSlaFilter, buildSummaryPipeline } = require('../services/slaService');
const { TICKET_PRIORITIES } = require('../models/Ticket');

const emptyRow = () => ({ open: 0, responseOverdue: 0, resolutionOverdue: 0, overdue: 0 });

// GET /api/sla/policy   the deadline each priority gets, so a UI can show it
const getPolicy = (_req, res) => {
  res.json({
    status: 'success',
    data: {
      clock: 'calendar hours, measured from ticket creation; stops when the ticket is resolved or closed',
      atRiskWindowMinutes: AT_RISK_WINDOW_MS / 60000,
      priorities: SLA_POLICY,
    },
  });
};

// GET /api/sla/summary   how many open tickets there are and how many are late, per priority
const getSummary = asyncHandler(async (_req, res) => {
  const now = new Date();

  // Two queries, both answered by the database: one aggregation for the per-priority counts, one count
  // for tickets about to breach.
  const [rows, atRisk] = await Promise.all([
    Ticket.aggregate(buildSummaryPipeline(now)),
    Ticket.countDocuments(buildSlaFilter('at_risk', now)),
  ]);

  // Every priority appears in the answer, even with zero tickets.
  const byPriority = Object.fromEntries(TICKET_PRIORITIES.map((p) => [p, emptyRow()]));
  for (const row of rows) {
    if (byPriority[row._id]) {
      byPriority[row._id] = {
        open: row.open,
        responseOverdue: row.responseOverdue,
        resolutionOverdue: row.resolutionOverdue,
        overdue: row.overdue,
      };
    }
  }

  // `overdue` is per ticket (late on either deadline), so it is summed from the rows, not from the two parts.
  const totals = Object.values(byPriority).reduce(
    (sum, r) => ({
      open: sum.open + r.open,
      responseOverdue: sum.responseOverdue + r.responseOverdue,
      resolutionOverdue: sum.resolutionOverdue + r.resolutionOverdue,
      overdue: sum.overdue + r.overdue,
    }),
    emptyRow()
  );

  res.json({ status: 'success', data: { generatedAt: now.toISOString(), totals: { ...totals, atRisk }, byPriority } });
});

module.exports = { getPolicy, getSummary };
