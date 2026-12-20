const mongoose = require('mongoose');
const Ticket = require('../models/Ticket');
const User = require('../models/User');
const Customer = require('../models/Customer');
const asyncHandler = require('../utils/asyncHandler');
const { parseRange, round } = require('../utils/range');
const { statusMap, sum } = require('../utils/reportShape');
const { OPEN_STATUSES, buildSlaFilter, buildSummaryPipeline, buildWorkloadPipeline } = require('../services/slaService');
const { buildStatusCountsPipeline, buildAveragesPipeline } = require('../services/reportService');

// GET /api/dashboard/stats?days=30
//
// Every number below is computed by MongoDB at request time from the ticket, user and customer records.
// The queries are independent, so they run in parallel.
const getStats = asyncHandler(async (req, res) => {
  const now = new Date();
  const { days, from } = parseRange(req.query, now);
  const me = new mongoose.Types.ObjectId(req.user.id); // aggregate() does not cast strings

  const [statusRows, slaRows, atRisk, unassignedOpen, createdInRange, resolvedInRange, averageRows, activeAgents, activeCustomers, myRows, myResolved] =
    await Promise.all([
      Ticket.aggregate(buildStatusCountsPipeline()),
      Ticket.aggregate(buildSummaryPipeline(now)),
      Ticket.countDocuments(buildSlaFilter('at_risk', now)),
      Ticket.countDocuments({ assignee: null, status: { $in: OPEN_STATUSES } }),
      Ticket.countDocuments({ createdAt: { $gte: from } }),
      Ticket.countDocuments({ resolvedAt: { $gte: from } }),
      Ticket.aggregate(buildAveragesPipeline(from)),
      User.countDocuments({ role: 'agent', isActive: true }),
      Customer.countDocuments({ isActive: true }),
      Ticket.aggregate(buildWorkloadPipeline([me], now)),
      Ticket.countDocuments({ assignee: me, resolvedAt: { $gte: from } }),
    ]);

  const byStatus = statusMap(statusRows);
  const averages = averageRows[0] || {};
  const mine = myRows[0] || {};

  res.json({
    status: 'success',
    data: {
      generatedAt: now.toISOString(),
      range: { days, from: from.toISOString() },
      tickets: {
        total: sum(Object.values(byStatus)),
        byStatus,
        unassignedOpen,
        createdInRange,
        resolvedInRange,
      },
      sla: {
        overdue: sum(slaRows.map((r) => r.overdue)),
        responseOverdue: sum(slaRows.map((r) => r.responseOverdue)),
        resolutionOverdue: sum(slaRows.map((r) => r.resolutionOverdue)),
        atRisk,
      },
      averages: {
        firstResponseHours: round(averages.firstResponseHours),
        resolutionHours: round(averages.resolutionHours),
      },
      people: { activeAgents, activeCustomers },
      mine: { open: mine.open || 0, overdue: mine.overdue || 0, resolvedInRange: myResolved },
    },
  });
});

module.exports = { getStats };
