const Ticket = require('../models/Ticket');
const asyncHandler = require('../utils/asyncHandler');
const { parseRange, listDays, round } = require('../utils/range');
const { statusMap, priorityMap, sum } = require('../utils/reportShape');
const {
  buildStatusCountsPipeline,
  buildVolumePipeline,
  buildPriorityBreakdownPipeline,
  buildTopRequestersPipeline,
} = require('../services/reportService');

// GET /api/analytics/tickets?days=30
// What came in, what went out, how fast, and from whom, over the last N UTC days (today included).
const getTicketAnalytics = asyncHandler(async (req, res) => {
  const now = new Date();
  const { days, from } = parseRange(req.query, now);

  const [statusRows, priorityRows, createdRows, resolvedRows, requesterRows] = await Promise.all([
    Ticket.aggregate(buildStatusCountsPipeline({ createdAt: { $gte: from } })),
    Ticket.aggregate(buildPriorityBreakdownPipeline(from)),
    Ticket.aggregate(buildVolumePipeline('createdAt', from)),
    Ticket.aggregate(buildVolumePipeline('resolvedAt', from)),
    Ticket.aggregate(buildTopRequestersPipeline(from, 5)),
  ]);

  const created = new Map(createdRows.map((r) => [r._id, r.count]));
  const resolved = new Map(resolvedRows.map((r) => [r._id, r.count]));
  // One point per day, zero-filled, so a chart never has gaps.
  const volume = listDays(from, days).map((date) => ({ date, created: created.get(date) || 0, resolved: resolved.get(date) || 0 }));

  res.json({
    status: 'success',
    data: {
      generatedAt: now.toISOString(),
      range: { days, from: from.toISOString(), to: now.toISOString() },
      totals: { created: sum(volume.map((v) => v.created)), resolved: sum(volume.map((v) => v.resolved)) },
      byStatus: statusMap(statusRows),
      byPriority: priorityMap(priorityRows, (r) => ({
        total: r.total || 0,
        open: r.open || 0,
        resolved: r.resolved || 0,
        avgFirstResponseHours: round(r.avgFirstResponseHours),
        avgResolutionHours: round(r.avgResolutionHours),
      })),
      volume,
      topRequesters: requesterRows.map((r) => ({
        email: r._id,
        name: r.name,
        customerId: r.customer ? String(r.customer) : null,
        tickets: r.tickets,
      })),
    },
  });
});

module.exports = { getTicketAnalytics };
