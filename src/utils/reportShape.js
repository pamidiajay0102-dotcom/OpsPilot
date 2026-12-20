const { TICKET_STATUSES, TICKET_PRIORITIES } = require('../models/Ticket');

// Aggregation results only contain groups that exist. The API always returns every status / priority
// (with zeros), so a frontend never has to guess whether a missing key means "none" or "unknown".

function statusMap(rows) {
  const map = Object.fromEntries(TICKET_STATUSES.map((s) => [s, 0]));
  for (const row of rows) if (row._id in map) map[row._id] = row.count;
  return map;
}

function priorityMap(rows, build) {
  const byId = new Map(rows.map((r) => [r._id, r]));
  return Object.fromEntries(TICKET_PRIORITIES.map((p) => [p, build(byId.get(p) || {})]));
}

const sum = (values) => values.reduce((a, b) => a + b, 0);

module.exports = { statusMap, priorityMap, sum };
