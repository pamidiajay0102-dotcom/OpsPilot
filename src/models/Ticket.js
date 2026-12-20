const mongoose = require('mongoose');
const { evaluateSla } = require('../services/slaService');

const TICKET_STATUSES = Object.freeze(['open', 'in_progress', 'resolved', 'closed']);
const TICKET_PRIORITIES = Object.freeze(['low', 'medium', 'high', 'urgent']);

const ticketSchema = new mongoose.Schema({
  // Human-friendly sequential number (TKT-1, TKT-2, ...). Assigned by the controller from a counter.
  ticketNumber: { type: Number, required: true, unique: true },
  title: { type: String, required: [true, 'title is required'], trim: true, minlength: 3, maxlength: 200 },
  description: { type: String, required: [true, 'description is required'], trim: true, maxlength: 5000 },
  status: { type: String, enum: TICKET_STATUSES, default: 'open', index: true },
  priority: { type: String, enum: TICKET_PRIORITIES, default: 'medium', index: true },
  // The customer the ticket is about. They are not users of this system.
  requester: {
    name: { type: String, required: [true, 'requester name is required'], trim: true, maxlength: 100 },
    email: {
      type: String,
      required: [true, 'requester email is required'],
      trim: true,
      lowercase: true,
      match: [/^\S+@\S+\.\S+$/, 'requester email is not valid'],
    },
  },
  assignee: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null, index: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  resolvedAt: { type: Date, default: null },
  closedAt: { type: Date, default: null },
  // Optional link to a managed customer. `requester` stays as a snapshot, so old tickets never change
  // when a customer is edited.
  customer: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', default: null, index: true },
  // SLA tracking (Phase 4). Null on tickets created before SLA existed; scripts/backfillSla.js fills them in.
  firstResponseDueAt: { type: Date, default: null },
  resolutionDueAt: { type: Date, default: null },
  firstRespondedAt: { type: Date, default: null },
});

ticketSchema.index({ createdAt: -1 });
// Back the overdue queries, so "which open tickets are late?" never scans the whole collection.
ticketSchema.index({ status: 1, resolutionDueAt: 1 });
ticketSchema.index({ status: 1, firstRespondedAt: 1, firstResponseDueAt: 1 });

// Virtual, so it is always consistent with ticketNumber and never stored twice.
ticketSchema.virtual('reference').get(function reference() {
  return `TKT-${this.ticketNumber}`;
});

// Computed on read from the stored deadlines, so it is always current and never stored stale.
ticketSchema.virtual('sla').get(function sla() {
  return evaluateSla(this);
});

const Ticket = mongoose.model('Ticket', ticketSchema);

module.exports = Ticket;
module.exports.TICKET_STATUSES = TICKET_STATUSES;
module.exports.TICKET_PRIORITIES = TICKET_PRIORITIES;
