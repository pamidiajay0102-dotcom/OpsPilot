const mongoose = require('mongoose');
const User = require('../models/User');
const Ticket = require('../models/Ticket');
const Activity = require('../models/Activity');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { assertValidId, validateAgentInput } = require('../utils/validate');
const { parsePagination, buildPagination } = require('../utils/pagination');
const { escapeRegex } = require('../utils/ticketQuery');
const { OPEN_STATUSES, buildWorkloadPipeline } = require('../services/slaService');

// This controller only ever sees users whose role is "agent". Admins are not managed through it, which
// also means an admin cannot deactivate themselves here.
const AGENT_ONLY = { role: 'agent' };

async function loadAgent(rawId) {
  assertValidId(rawId, 'agent id');
  const agent = await User.findOne({ _id: rawId, ...AGENT_ONLY });
  if (!agent) throw new AppError('Agent not found', 404);
  return agent;
}

// How many open and overdue tickets each agent holds, from ONE aggregation for the whole page.
async function loadWorkloads(agents, now = new Date()) {
  if (agents.length === 0) return new Map();
  const ids = agents.map((a) => new mongoose.Types.ObjectId(a.id)); // aggregate() does not cast strings
  const rows = await Ticket.aggregate(buildWorkloadPipeline(ids, now));
  return new Map(rows.map((r) => [String(r._id), { open: r.open, overdue: r.overdue }]));
}

const present = (agent, workloads) => ({
  ...agent.toPublic(),
  createdAt: agent.createdAt,
  workload: workloads.get(agent.id) || { open: 0, overdue: 0 },
});

// POST /api/agents   (admin)
const createAgent = asyncHandler(async (req, res) => {
  const clean = validateAgentInput(req.body, { partial: false });
  const agent = new User({ ...clean, role: 'agent' }); // the role is fixed, never taken from the client
  await agent.save(); // password is hashed by the model; a duplicate email becomes a 409
  res.status(201).json({ status: 'success', data: present(agent, new Map()) });
});

// GET /api/agents?search=&isActive=&page=&limit=
const listAgents = asyncHandler(async (req, res) => {
  const paging = parsePagination(req.query);
  const filter = { ...AGENT_ONLY };

  if (req.query.isActive !== undefined) {
    if (!['true', 'false'].includes(req.query.isActive)) throw new AppError('isActive must be "true" or "false"', 400);
    filter.isActive = req.query.isActive === 'true';
  }
  if (req.query.search !== undefined) {
    if (typeof req.query.search !== 'string') throw new AppError('search must be a string', 400);
    const term = req.query.search.trim();
    if (term.length > 100) throw new AppError('search must be at most 100 characters', 400);
    if (term) {
      const rx = new RegExp(escapeRegex(term), 'i');
      filter.$or = [{ name: rx }, { email: rx }];
    }
  }

  const [agents, total] = await Promise.all([
    User.find(filter).sort({ name: 1, _id: 1 }).skip(paging.skip).limit(paging.limit),
    User.countDocuments(filter),
  ]);
  const workloads = await loadWorkloads(agents);

  res.json({ status: 'success', data: agents.map((a) => present(a, workloads)), pagination: buildPagination(paging, total) });
});

// GET /api/agents/:id
const getAgent = asyncHandler(async (req, res) => {
  const agent = await loadAgent(req.params.id);
  const workloads = await loadWorkloads([agent]);
  res.json({ status: 'success', data: present(agent, workloads) });
});

// PATCH /api/agents/:id   (admin)   name, email, password reset, activate / deactivate
const updateAgent = asyncHandler(async (req, res) => {
  const clean = validateAgentInput(req.body, { partial: true });
  const agent = await loadAgent(req.params.id);
  const deactivating = clean.isActive === false && agent.isActive;

  agent.set(clean);
  await agent.save();

  // A deactivated agent can no longer act on tickets, so their open work goes back to the unassigned
  // pool instead of sitting with someone who cannot touch it. Resolved and closed tickets keep their
  // assignee as a record of who handled them.
  let released = 0;
  if (deactivating) {
    const held = await Ticket.find({ assignee: agent._id, status: { $in: OPEN_STATUSES } }).select('_id');
    if (held.length > 0) {
      const ids = held.map((t) => t._id);
      await Ticket.updateMany({ _id: { $in: ids }, assignee: agent._id }, { $set: { assignee: null } });
      await Activity.insertMany(
        ids.map((ticket) => ({
          ticket,
          actor: req.user._id,
          type: 'unassigned',
          details: { from: agent.id, fromName: agent.name, reason: 'agent_deactivated' },
        }))
      );
      released = ids.length;
    }
  }

  const workloads = await loadWorkloads([agent]);
  res.json({ status: 'success', data: present(agent, workloads), meta: { releasedTickets: released } });
});

module.exports = { createAgent, listAgents, getAgent, updateAgent };
