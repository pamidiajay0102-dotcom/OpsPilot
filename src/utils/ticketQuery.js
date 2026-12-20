const AppError = require('./AppError');
const { isValidId } = require('./validate');
const { TICKET_STATUSES, TICKET_PRIORITIES } = require('../models/Ticket');
const { SLA_FILTERS, buildSlaFilter } = require('../services/slaService');

const SORTABLE_FIELDS = ['createdAt', 'updatedAt', 'ticketNumber', 'title'];
const MAX_SEARCH_LENGTH = 100;

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// "open,resolved" -> ['open', 'resolved'], rejecting any value that isn't allowed.
function parseEnumList(raw, name, allowed) {
  if (typeof raw !== 'string') throw new AppError(`${name} must be a comma-separated string`, 400);
  const values = raw.split(',').map((v) => v.trim()).filter(Boolean);
  const bad = values.filter((v) => !allowed.includes(v));
  if (values.length === 0 || bad.length > 0) {
    throw new AppError(`${name} must be one or more of: ${allowed.join(', ')}`, 400);
  }
  return [...new Set(values)];
}

function parseDate(raw, name) {
  const date = new Date(raw);
  if (typeof raw !== 'string' || Number.isNaN(date.getTime())) {
    throw new AppError(`${name} must be a valid ISO 8601 date`, 400);
  }
  return date;
}

/**
 * Turns ?status=&priority=&assignee=&search=&createdFrom=&createdTo= into a MongoDB filter.
 * `currentUserId` resolves assignee=me.
 */
function buildTicketFilter(query, currentUserId, now = new Date()) {
  const filter = {};

  if (query.sla !== undefined) {
    if (typeof query.sla !== 'string' || !SLA_FILTERS.includes(query.sla)) {
      throw new AppError(`sla must be one of: ${SLA_FILTERS.join(', ')}`, 400);
    }
    // Wrapped in $and so it can sit beside the search $or and a status filter without overwriting them.
    filter.$and = [buildSlaFilter(query.sla, now)];
  }

  if (query.status !== undefined) {
    const list = parseEnumList(query.status, 'status', TICKET_STATUSES);
    filter.status = list.length === 1 ? list[0] : { $in: list };
  }

  if (query.priority !== undefined) {
    const list = parseEnumList(query.priority, 'priority', TICKET_PRIORITIES);
    filter.priority = list.length === 1 ? list[0] : { $in: list };
  }

  if (query.assignee !== undefined) {
    if (query.assignee === 'me') filter.assignee = currentUserId;
    else if (query.assignee === 'unassigned') filter.assignee = null;
    else if (isValidId(query.assignee)) filter.assignee = query.assignee;
    else throw new AppError('assignee must be "me", "unassigned" or a user id', 400);
  }

  if (query.createdFrom !== undefined || query.createdTo !== undefined) {
    filter.createdAt = {};
    if (query.createdFrom !== undefined) filter.createdAt.$gte = parseDate(query.createdFrom, 'createdFrom');
    if (query.createdTo !== undefined) filter.createdAt.$lte = parseDate(query.createdTo, 'createdTo');
  }

  if (query.search !== undefined) {
    if (typeof query.search !== 'string') throw new AppError('search must be a string', 400);
    const term = query.search.trim();
    if (term.length > MAX_SEARCH_LENGTH) throw new AppError(`search must be at most ${MAX_SEARCH_LENGTH} characters`, 400);
    if (term) {
      // Escaped, so user input can never act as a regex (no injection, no catastrophic patterns).
      const rx = new RegExp(escapeRegex(term), 'i');
      const or = [{ title: rx }, { description: rx }, { 'requester.name': rx }, { 'requester.email': rx }];
      // "42", "TKT-42" and "tkt42" all find ticket number 42.
      const numberMatch = /^(?:tkt-?)?(\d{1,9})$/i.exec(term);
      if (numberMatch) or.push({ ticketNumber: Number(numberMatch[1]) });
      filter.$or = or;
    }
  }

  return filter;
}

// ?sort=-createdAt (descending) or ?sort=title (ascending). Default: newest first.
function buildTicketSort(raw) {
  if (raw === undefined) return { createdAt: -1, _id: -1 };
  if (typeof raw !== 'string') throw new AppError('sort must be a string', 400);
  const direction = raw.startsWith('-') ? -1 : 1;
  const field = raw.replace(/^[-+]/, '');
  if (!SORTABLE_FIELDS.includes(field)) {
    throw new AppError(`sort must be one of: ${SORTABLE_FIELDS.join(', ')} (prefix with - for descending)`, 400);
  }
  // _id as a tie-breaker keeps page boundaries stable when many tickets share the same sort value.
  return { [field]: direction, _id: direction };
}

module.exports = { buildTicketFilter, buildTicketSort, escapeRegex, SORTABLE_FIELDS };
