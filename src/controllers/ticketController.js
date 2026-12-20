const Ticket = require('../models/Ticket');
const User = require('../models/User');
const Customer = require('../models/Customer');
const Message = require('../models/Message');
const Activity = require('../models/Activity');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { nextSequence } = require('../models/Counter');
const { logActivity } = require('../services/activityService');
const { computeDeadlines } = require('../services/slaService');
const { assertValidId, isValidId, validateTicketInput } = require('../utils/validate');
const { parsePagination, buildPagination } = require('../utils/pagination');
const { buildTicketFilter, buildTicketSort } = require('../utils/ticketQuery');

// Only these user fields are ever sent to clients as part of a ticket.
const USER_FIELDS = 'name email role';

const withUsers = (query) => query.populate('assignee', USER_FIELDS).populate('createdBy', USER_FIELDS);

// Works whether the reference is populated (a document), a raw ObjectId, or null.
const idOf = (ref) => (ref ? String(ref._id ?? ref) : null);

async function loadTicket(rawId) {
  assertValidId(rawId, 'ticket id');
  const ticket = await withUsers(Ticket.findById(rawId));
  if (!ticket) throw new AppError('Ticket not found', 404);
  return ticket;
}

// Keeps resolvedAt / closedAt consistent with the status.
function applyStatusTimestamps(ticket, status, now = new Date()) {
  if (status === 'resolved') {
    ticket.resolvedAt = now;
    ticket.closedAt = null;
  } else if (status === 'closed') {
    ticket.resolvedAt = ticket.resolvedAt || now;
    ticket.closedAt = now;
  } else {
    ticket.resolvedAt = null;
    ticket.closedAt = null;
  }
}

// POST /api/tickets
const createTicket = asyncHandler(async (req, res) => {
  const { customerId, ...fields } = validateTicketInput(req.body, { partial: false });

  // Check the customer BEFORE taking a ticket number, so a bad request never burns one.
  let customer = null;
  if (customerId) {
    customer = await Customer.findById(customerId);
    if (!customer) throw new AppError('Customer not found', 404);
    if (!customer.isActive) throw new AppError('Cannot create a ticket for a deactivated customer', 400);
  }

  const ticketNumber = await nextSequence('ticket');
  const now = new Date();

  const ticket = new Ticket({
    ...fields,
    // For a managed customer, the requester is a snapshot of their details at this moment.
    ...(customer && { customer: customer._id, requester: { name: customer.name, email: customer.email } }),
    ticketNumber,
    createdAt: now, // set explicitly so the SLA deadlines are measured from exactly this instant
    createdBy: req.user, // passing the document marks the field as populated, so no extra query
  });
  ticket.set(computeDeadlines(ticket.priority, now));
  applyStatusTimestamps(ticket, ticket.status);
  await ticket.save();

  await logActivity(ticket.id, req.user.id, 'ticket_created', {
    ticketNumber,
    status: ticket.status,
    priority: ticket.priority,
    ...(customer && { customerId: customer.id }),
  });

  res.status(201).json({ status: 'success', data: ticket });
});

// GET /api/tickets
const listTickets = asyncHandler(async (req, res) => {
  const paging = parsePagination(req.query);
  const filter = buildTicketFilter(req.query, req.user.id);
  const sort = buildTicketSort(req.query.sort);

  const [tickets, total] = await Promise.all([
    withUsers(Ticket.find(filter).sort(sort).skip(paging.skip).limit(paging.limit)),
    Ticket.countDocuments(filter),
  ]);

  res.json({ status: 'success', data: tickets, pagination: buildPagination(paging, total) });
});

// GET /api/tickets/:id
const getTicket = asyncHandler(async (req, res) => {
  const ticket = await loadTicket(req.params.id);
  res.json({ status: 'success', data: ticket });
});

// PATCH /api/tickets/:id
const updateTicket = asyncHandler(async (req, res) => {
  const clean = validateTicketInput(req.body, { partial: true });
  const ticket = await loadTicket(req.params.id);

  const edited = []; // title / description / requester changes share one history entry
  const history = []; // status and priority changes get their own, so they can be filtered on

  for (const field of ['title', 'description']) {
    if (clean[field] !== undefined && clean[field] !== ticket[field]) {
      ticket[field] = clean[field];
      edited.push(field);
    }
  }

  if (clean.requester) {
    for (const key of ['name', 'email']) {
      if (clean.requester[key] !== undefined && clean.requester[key] !== ticket.requester[key]) {
        ticket.requester[key] = clean.requester[key];
        if (!edited.includes('requester')) edited.push('requester');
      }
    }
  }

  if (clean.priority !== undefined && clean.priority !== ticket.priority) {
    history.push(['priority_changed', { from: ticket.priority, to: clean.priority }]);
    ticket.priority = clean.priority;
    // The deadlines follow the priority. They are still measured from when the ticket was created, so
    // raising the priority of an old ticket can make it overdue immediately.
    ticket.set(computeDeadlines(clean.priority, ticket.createdAt || new Date()));
  }

  if (clean.status !== undefined && clean.status !== ticket.status) {
    history.push(['status_changed', { from: ticket.status, to: clean.status }]);
    ticket.status = clean.status;
    applyStatusTimestamps(ticket, clean.status);
  }

  if (edited.length > 0) history.unshift(['ticket_updated', { fields: edited }]);

  // Nothing actually changed: succeed without touching the database or the history.
  if (history.length === 0) return res.json({ status: 'success', data: ticket });

  await ticket.save();
  for (const [type, details] of history) {
    await logActivity(ticket.id, req.user.id, type, details);
  }

  res.json({ status: 'success', data: ticket });
});

// PUT /api/tickets/:id/assignee   { "assigneeId": "<user id>" }  or  { "assigneeId": null } to unassign
//   admin: may assign to or unassign from anyone
//   agent: may only assign the ticket to themselves, or unassign a ticket they hold
const assignTicket = asyncHandler(async (req, res) => {
  const body = req.body;
  if (body === null || typeof body !== 'object' || body.assigneeId === undefined) {
    throw new AppError('assigneeId is required (a user id, or null to unassign)', 400);
  }
  const { assigneeId } = body;
  if (assigneeId !== null && !isValidId(assigneeId)) throw new AppError('Invalid assigneeId', 400);

  const ticket = await loadTicket(req.params.id);
  const previousId = idOf(ticket.assignee);
  const isAdmin = req.user.role === 'admin';

  if (assigneeId === null) {
    if (previousId === null) return res.json({ status: 'success', data: ticket });
    if (!isAdmin && previousId !== req.user.id) {
      throw new AppError('Agents can only unassign tickets assigned to themselves', 403);
    }
    const previous = ticket.assignee;
    ticket.assignee = null;
    await ticket.save();
    await logActivity(ticket.id, req.user.id, 'unassigned', {
      from: previousId,
      fromName: previous && previous.name ? previous.name : undefined,
    });
    return res.json({ status: 'success', data: ticket });
  }

  if (!isAdmin && assigneeId !== req.user.id) {
    throw new AppError('Agents can only assign tickets to themselves', 403);
  }

  const assignee = assigneeId === req.user.id ? req.user : await User.findById(assigneeId);
  if (!assignee) throw new AppError('Assignee not found', 404);
  if (!assignee.isActive) throw new AppError('Cannot assign a ticket to a deactivated user', 400);

  if (previousId === assigneeId) return res.json({ status: 'success', data: ticket });

  ticket.assignee = assignee; // document => populated in the response
  await ticket.save();
  await logActivity(ticket.id, req.user.id, 'assigned', {
    from: previousId,
    to: assigneeId,
    toName: assignee.name,
  });

  res.json({ status: 'success', data: ticket });
});

// DELETE /api/tickets/:id   (admin only; enforced in the router)
const deleteTicket = asyncHandler(async (req, res) => {
  const ticket = await loadTicket(req.params.id);
  await ticket.deleteOne();
  // A ticket's messages and history have no meaning without it.
  await Promise.all([Message.deleteMany({ ticket: ticket._id }), Activity.deleteMany({ ticket: ticket._id })]);
  res.status(204).end();
});

module.exports = {
  createTicket,
  listTickets,
  getTicket,
  updateTicket,
  assignTicket,
  deleteTicket,
  USER_FIELDS,
  withUsers,
};
