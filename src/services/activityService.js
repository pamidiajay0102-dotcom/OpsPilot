const Activity = require('../models/Activity');

// Records one row in a ticket's history. Controllers call this AFTER the change itself has been saved,
// so the history never describes something that did not happen.
function logActivity(ticketId, actorId, type, details = {}) {
  return Activity.create({ ticket: ticketId, actor: actorId, type, details });
}

module.exports = { logActivity };
