// Placeholders a template body may use. Each maps to a value taken from the ticket or the logged-in user.
const PLACEHOLDERS = Object.freeze([
  'customer_name',
  'customer_email',
  'ticket_number',
  'ticket_title',
  'ticket_priority',
  'ticket_status',
  'agent_name',
]);

function buildContext(ticket, user) {
  return {
    customer_name: ticket.requester.name,
    customer_email: ticket.requester.email,
    ticket_number: `TKT-${ticket.ticketNumber}`,
    ticket_title: ticket.title,
    ticket_priority: ticket.priority,
    ticket_status: ticket.status,
    agent_name: user.name,
  };
}

/**
 * Fills {{placeholders}} in one pass. Unknown placeholders are left exactly as written and reported, so a
 * typo is visible to the agent instead of silently disappearing. Values are inserted literally and never
 * re-scanned, so text a customer typed (e.g. a name containing "{{agent_name}}") cannot inject anything.
 */
function renderTemplate(body, context) {
  const unknown = new Set();
  const rendered = body.replace(/\{\{\s*([A-Za-z_]+)\s*\}\}/g, (match, rawKey) => {
    const key = rawKey.toLowerCase();
    if (Object.prototype.hasOwnProperty.call(context, key)) return String(context[key]);
    unknown.add(rawKey);
    return match;
  });
  return { body: rendered, unknownPlaceholders: [...unknown] };
}

module.exports = { PLACEHOLDERS, buildContext, renderTemplate };
