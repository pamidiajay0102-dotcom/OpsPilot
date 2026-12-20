const Ticket = require('../models/Ticket');
const Message = require('../models/Message');
const Activity = require('../models/Activity');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { logActivity } = require('../services/activityService');
const { assertValidId, validateMessageInput } = require('../utils/validate');
const { parsePagination, buildPagination } = require('../utils/pagination');
const { USER_FIELDS } = require('./ticketController');

async function assertTicketExists(rawId) {
  assertValidId(rawId, 'ticket id');
  if (!(await Ticket.exists({ _id: rawId }))) throw new AppError('Ticket not found', 404);
}

// GET /api/tickets/:id/messages   oldest first, like a conversation
const listMessages = asyncHandler(async (req, res) => {
  await assertTicketExists(req.params.id);
  const paging = parsePagination(req.query);
  const filter = { ticket: req.params.id };

  const [messages, total] = await Promise.all([
    Message.find(filter)
      .sort({ createdAt: 1, _id: 1 })
      .skip(paging.skip)
      .limit(paging.limit)
      .populate('author', USER_FIELDS),
    Message.countDocuments(filter),
  ]);

  res.json({ status: 'success', data: messages, pagination: buildPagination(paging, total) });
});

// POST /api/tickets/:id/messages   { "body": "...", "isInternal": false }
const addMessage = asyncHandler(async (req, res) => {
  const clean = validateMessageInput(req.body);
  assertValidId(req.params.id, 'ticket id');

  const ticket = await Ticket.findById(req.params.id);
  if (!ticket) throw new AppError('Ticket not found', 404);
  if (ticket.status === 'closed') {
    throw new AppError('Cannot add messages to a closed ticket. Reopen it first.', 409);
  }

  const message = new Message({ ...clean, ticket: ticket._id, author: req.user });
  await message.save();

  // The first PUBLIC reply stops the first-response SLA clock. Internal notes do not count, because the
  // customer cannot see them. The `firstRespondedAt: null` condition makes this safe when two replies
  // arrive at once: only the first one writes.
  if (!message.isInternal && !ticket.firstRespondedAt) {
    await Ticket.updateOne({ _id: ticket._id, firstRespondedAt: null }, { $set: { firstRespondedAt: message.createdAt || new Date() } });
  }

  await logActivity(ticket.id, req.user.id, 'message_added', {
    messageId: message.id,
    isInternal: message.isInternal,
  });

  res.status(201).json({ status: 'success', data: message });
});

// GET /api/tickets/:id/activity   newest first
const listActivity = asyncHandler(async (req, res) => {
  await assertTicketExists(req.params.id);
  const paging = parsePagination(req.query);
  const filter = { ticket: req.params.id };

  const [entries, total] = await Promise.all([
    Activity.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip(paging.skip)
      .limit(paging.limit)
      .populate('actor', USER_FIELDS),
    Activity.countDocuments(filter),
  ]);

  res.json({ status: 'success', data: entries, pagination: buildPagination(paging, total) });
});

module.exports = { listMessages, addMessage, listActivity };
