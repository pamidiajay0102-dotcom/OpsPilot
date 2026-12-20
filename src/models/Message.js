const mongoose = require('mongoose');

const messageSchema = new mongoose.Schema({
  ticket: { type: mongoose.Schema.Types.ObjectId, ref: 'Ticket', required: true },
  author: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  body: { type: String, required: [true, 'body is required'], trim: true, minlength: 1, maxlength: 5000 },
  // Internal notes are for staff only. All current users are staff, but the flag lets a customer-facing
  // view hide them later without a data migration.
  isInternal: { type: Boolean, default: false },
});

// Serves "all messages of a ticket in order" without a collection scan.
messageSchema.index({ ticket: 1, createdAt: 1 });

module.exports = mongoose.model('Message', messageSchema);
