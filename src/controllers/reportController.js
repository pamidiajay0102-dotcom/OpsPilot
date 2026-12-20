const Ticket = require('../models/Ticket');
const User = require('../models/User');
const asyncHandler = require('../utils/asyncHandler');
const { parseRange, round, rate } = require('../utils/range');
const { priorityMap } = require('../utils/reportShape');
const { parsePagination, buildPagination } = require('../utils/pagination');
const { OPEN_STATUSES, buildSlaFilter } = require('../services/slaService');
const { buildSlaReportPipeline, buildBreachesFilter, buildAgentReportPipeline } = require('../services/reportService');
const { withUsers } = require('./ticketController');

const slaPart = (met, breached, pending) => ({ met, breached, pending, complianceRate: rate(met, breached) });

// GET /api/reports/sla?days=30
// How well each priority met its deadlines, for tickets created in the window.
const getSlaReport = asyncHandler(async (req, res) => {
  const now = new Date();
  const { days, from } = parseRange(req.query, now);
  const rows = await Ticket.aggregate(buildSlaReportPipeline(from, now));

  const byPriority = priorityMap(rows, (r) => ({
    total: r.total || 0,
    tracked: r.tracked || 0,
    firstResponse: slaPart(r.responseMet || 0, r.responseBreached || 0, r.responsePending || 0),
    resolution: slaPart(r.resolutionMet || 0, r.resolutionBreached || 0, r.resolutionPending || 0),
  }));

  // The overall row is built from the per-priority counts, so the two can never disagree.
  const all = Object.values(byPriority);
  const add = (pick) => all.reduce((acc, p) => acc + pick(p), 0);
  const overall = {
    total: add((p) => p.total),
    tracked: add((p) => p.tracked),
    firstResponse: slaPart(add((p) => p.firstResponse.met), add((p) => p.firstResponse.breached), add((p) => p.firstResponse.pending)),
    resolution: slaPart(add((p) => p.resolution.met), add((p) => p.resolution.breached), add((p) => p.resolution.pending)),
  };

  res.json({ status: 'success', data: { generatedAt: now.toISOString(), range: { days, from: from.toISOString() }, overall, byPriority } });
});

// GET /api/reports/sla/breaches?days=30&page=&limit=
// The tickets behind the breached numbers: answered late, resolved late, or overdue right now.
const listSlaBreaches = asyncHandler(async (req, res) => {
  const now = new Date();
  const { from } = parseRange(req.query, now);
  const paging = parsePagination(req.query);
  const filter = buildBreachesFilter(from, now);

  const [tickets, total] = await Promise.all([
    withUsers(Ticket.find(filter).sort({ createdAt: -1, _id: -1 }).skip(paging.skip).limit(paging.limit)),
    Ticket.countDocuments(filter),
  ]);

  res.json({ status: 'success', data: tickets, pagination: buildPagination(paging, total) });
});

// GET /api/reports/agents?days=30    (admin only: it compares people's performance)
const getAgentReport = asyncHandler(async (req, res) => {
  const now = new Date();
  const { days, from } = parseRange(req.query, now);

  const [rows, agents, unassignedOpen, unassignedOverdue] = await Promise.all([
    Ticket.aggregate(buildAgentReportPipeline(from, now)),
    User.find({ role: 'agent' }).sort({ name: 1, _id: 1 }),
    Ticket.countDocuments({ assignee: null, status: { $in: OPEN_STATUSES } }),
    Ticket.countDocuments({ assignee: null, ...buildSlaFilter('overdue', now) }),
  ]);

  const stats = new Map(rows.map((r) => [String(r._id), r]));
  const report = agents
    .map((agent) => {
      const s = stats.get(agent.id) || {};
      return {
        id: agent.id,
        name: agent.name,
        email: agent.email,
        isActive: agent.isActive,
        open: s.open || 0,
        inProgress: s.inProgress || 0,
        overdue: s.overdue || 0,
        resolved: s.resolved || 0,
        resolvedOnTime: s.resolvedOnTime || 0,
        resolvedLate: s.resolvedLate || 0,
        slaComplianceRate: rate(s.resolvedOnTime || 0, s.resolvedLate || 0),
        avgResolutionHours: round(s.avgResolutionHours),
      };
    })
    // Deactivated agents only appear while they still have something to show.
    .filter((a) => a.isActive || a.open > 0 || a.resolved > 0);

  res.json({
    status: 'success',
    data: {
      generatedAt: now.toISOString(),
      range: { days, from: from.toISOString() },
      unassigned: { open: unassignedOpen, overdue: unassignedOverdue },
      agents: report,
    },
  });
});

module.exports = { getSlaReport, listSlaBreaches, getAgentReport };
