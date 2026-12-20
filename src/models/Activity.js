const mongoose = require('mongoose');

const ACTIVITY_TYPES = Object.freeze([
  'ticket_created',
  'ticket_updated',
  'status_changed',
  'priority_changed',
  'assigned',
  'unassigned',
  'message_added',
]);

// Append-only audit trail. Rows are written by the controllers and never edited through the API.
const activitySchema = new mongoose.Schema(
  {
    ticket: { type: mongoose.Schema.Types.ObjectId, ref: 'Ticket', required: true },
    actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    type: { type: String, enum: ACTIVITY_TYPES, required: true },
    // Free-form facts about the change, e.g. { from: 'open', to: 'resolved' }.
    details: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

activitySchema.index({ ticket: 1, createdAt: -1 });

module.exports = mongoose.model('Activity', activitySchema);
module.exports.ACTIVITY_TYPES = ACTIVITY_TYPES;
