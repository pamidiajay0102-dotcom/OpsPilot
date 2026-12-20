require('../src/models');
const { buildTicketFilter, buildTicketSort, escapeRegex } = require('../src/utils/ticketQuery');
const { parsePagination, buildPagination } = require('../src/utils/pagination');
const { validateTicketInput, validateMessageInput, isValidId } = require('../src/utils/validate');

const ME = 'a'.repeat(24);
const OTHER = 'b'.repeat(24);

describe('buildTicketFilter', () => {
  it('returns an empty filter when no query is given', () => {
    expect(buildTicketFilter({}, ME)).toEqual({});
  });

  it('filters by a single status or priority', () => {
    expect(buildTicketFilter({ status: 'open' }, ME)).toEqual({ status: 'open' });
    expect(buildTicketFilter({ priority: 'urgent' }, ME)).toEqual({ priority: 'urgent' });
  });

  it('filters by several statuses at once with $in, ignoring duplicates and spaces', () => {
    expect(buildTicketFilter({ status: 'open, in_progress,open' }, ME)).toEqual({ status: { $in: ['open', 'in_progress'] } });
  });

  it.each([
    [{ status: 'banana' }, /status must be one or more of/],
    [{ priority: 'open,nope' }, /priority must be one or more of/],
    [{ status: '' }, /status must be one or more of/],
    [{ status: ['open', 'closed'] }, /comma-separated string/],
  ])('rejects invalid enum values %j', (q, message) => {
    expect(() => buildTicketFilter(q, ME)).toThrow(message);
  });

  it('resolves assignee=me, assignee=unassigned and an explicit user id', () => {
    expect(buildTicketFilter({ assignee: 'me' }, ME)).toEqual({ assignee: ME });
    expect(buildTicketFilter({ assignee: 'unassigned' }, ME)).toEqual({ assignee: null });
    expect(buildTicketFilter({ assignee: OTHER }, ME)).toEqual({ assignee: OTHER });
  });

  it('rejects a malformed assignee', () => {
    expect(() => buildTicketFilter({ assignee: 'bob' }, ME)).toThrow(/assignee must be/);
  });

  it('builds a created-date range', () => {
    const filter = buildTicketFilter({ createdFrom: '2026-01-01', createdTo: '2026-01-31T23:59:59Z' }, ME);
    expect(filter.createdAt.$gte).toEqual(new Date('2026-01-01'));
    expect(filter.createdAt.$lte).toEqual(new Date('2026-01-31T23:59:59Z'));
  });

  it('rejects an invalid date', () => {
    expect(() => buildTicketFilter({ createdFrom: 'yesterday' }, ME)).toThrow(/createdFrom must be a valid ISO 8601 date/);
  });

  it('searches title, description and requester fields, case-insensitively', () => {
    const { $or } = buildTicketFilter({ search: 'Printer' }, ME);
    expect($or.map((c) => Object.keys(c)[0])).toEqual(['title', 'description', 'requester.name', 'requester.email']);
    expect($or[0].title.flags).toBe('i');
    expect($or[0].title.test('the PRINTER is broken')).toBe(true);
  });

  it.each(['42', 'TKT-42', 'tkt42'])('also matches ticket number 42 for search "%s"', (term) => {
    const { $or } = buildTicketFilter({ search: term }, ME);
    expect($or).toContainEqual({ ticketNumber: 42 });
  });

  it('does not add a ticket-number clause for ordinary words', () => {
    const { $or } = buildTicketFilter({ search: 'printer 42' }, ME);
    expect($or.some((c) => c.ticketNumber !== undefined)).toBe(false);
  });

  it('escapes regex characters so search input cannot be used as a pattern', () => {
    const { $or } = buildTicketFilter({ search: '(a+)+$' }, ME);
    expect($or[0].title.source).toBe('\\(a\\+\\)\\+\\$');
    expect($or[0].title.test('(a+)+$')).toBe(true);
    expect($or[0].title.test('aaaa')).toBe(false);
    expect(escapeRegex('.*')).toBe('\\.\\*');
  });

  it('ignores a blank search and rejects an overlong or non-string one', () => {
    expect(buildTicketFilter({ search: '   ' }, ME)).toEqual({});
    expect(() => buildTicketFilter({ search: 'x'.repeat(101) }, ME)).toThrow(/at most 100/);
    expect(() => buildTicketFilter({ search: { $ne: '' } }, ME)).toThrow(/search must be a string/);
  });

  it('combines several filters with AND semantics', () => {
    const filter = buildTicketFilter({ status: 'open', priority: 'high', assignee: 'unassigned', search: 'vpn' }, ME);
    expect(filter).toMatchObject({ status: 'open', priority: 'high', assignee: null });
    expect(filter.$or).toBeDefined();
  });
});

describe('buildTicketSort', () => {
  it('defaults to newest first', () => {
    expect(buildTicketSort(undefined)).toEqual({ createdAt: -1, _id: -1 });
  });

  it('sorts ascending by default and descending with a leading "-", with an _id tie-breaker', () => {
    expect(buildTicketSort('title')).toEqual({ title: 1, _id: 1 });
    expect(buildTicketSort('-ticketNumber')).toEqual({ ticketNumber: -1, _id: -1 });
  });

  it('rejects fields that are not sortable', () => {
    expect(() => buildTicketSort('password')).toThrow(/sort must be one of/);
    expect(() => buildTicketSort(['createdAt'])).toThrow(/sort must be a string/);
  });
});

describe('pagination', () => {
  it('defaults to page 1, limit 20', () => {
    expect(parsePagination({})).toEqual({ page: 1, limit: 20, skip: 0 });
  });

  it('computes skip from page and limit', () => {
    expect(parsePagination({ page: '3', limit: '10' })).toEqual({ page: 3, limit: 10, skip: 20 });
  });

  it.each([
    [{ page: '0' }, /page must be a positive integer/],
    [{ page: '-1' }, /page must be a positive integer/],
    [{ page: '1.5' }, /page must be a positive integer/],
    [{ page: 'abc' }, /page must be a positive integer/],
    [{ limit: '0' }, /limit must be a positive integer/],
    [{ limit: '101' }, /limit must be at most 100/],
    [{ limit: ['5', '6'] }, /limit must be a positive integer/],
  ])('rejects %j', (q, message) => {
    expect(() => parsePagination(q)).toThrow(message);
  });

  it('builds page metadata', () => {
    expect(buildPagination({ page: 2, limit: 10 }, 45)).toEqual({ page: 2, limit: 10, total: 45, totalPages: 5, hasNext: true, hasPrev: true });
    expect(buildPagination({ page: 5, limit: 10 }, 45)).toMatchObject({ hasNext: false, hasPrev: true });
    expect(buildPagination({ page: 1, limit: 10 }, 0)).toEqual({ page: 1, limit: 10, total: 0, totalPages: 1, hasNext: false, hasPrev: false });
  });
});

describe('input validation', () => {
  const valid = { title: 'Cannot log in', description: 'Password reset fails.', requester: { name: 'Sam', email: 'Sam@Example.com' } };

  it('accepts a valid ticket, trims strings and lowercases the requester email', () => {
    const clean = validateTicketInput({ ...valid, title: '  Cannot log in  ', priority: 'high' }, { partial: false });
    expect(clean).toEqual({ title: 'Cannot log in', description: 'Password reset fails.', priority: 'high', requester: { name: 'Sam', email: 'sam@example.com' } });
  });

  it('drops fields clients must not set', () => {
    const clean = validateTicketInput({ ...valid, ticketNumber: 1, assignee: ME, createdBy: ME, resolvedAt: 'x' }, { partial: false });
    expect(Object.keys(clean).sort()).toEqual(['description', 'requester', 'title']);
  });

  it('reports every problem at once, with field names', () => {
    try {
      validateTicketInput({ title: 'x', status: 'nope', requester: { name: '', email: 'bad' } }, { partial: false });
      throw new Error('should have thrown');
    } catch (err) {
      expect(err.statusCode).toBe(400);
      expect(err.details.map((d) => d.field).sort()).toEqual(['description', 'requester.email', 'requester.name', 'status', 'title']);
    }
  });

  it('allows a partial update of a single field but rejects an empty one', () => {
    expect(validateTicketInput({ status: 'resolved' }, { partial: true })).toEqual({ status: 'resolved' });
    expect(() => validateTicketInput({}, { partial: true })).toThrow('Validation failed');
    expect(() => validateTicketInput({ unknown: 1 }, { partial: true })).toThrow('Validation failed');
  });

  it('rejects bodies that are not objects, and non-string values', () => {
    expect(() => validateTicketInput(undefined, { partial: false })).toThrow('Validation failed');
    expect(() => validateTicketInput([valid], { partial: false })).toThrow('Validation failed');
    expect(() => validateTicketInput({ ...valid, title: { $gt: '' } }, { partial: false })).toThrow('Validation failed');
  });

  it('enforces length limits', () => {
    expect(() => validateTicketInput({ ...valid, title: 'ab' }, { partial: false })).toThrow('Validation failed');
    expect(() => validateTicketInput({ ...valid, title: 'x'.repeat(201) }, { partial: false })).toThrow('Validation failed');
    expect(() => validateTicketInput({ ...valid, description: 'x'.repeat(5001) }, { partial: false })).toThrow('Validation failed');
  });

  it('validates messages', () => {
    expect(validateMessageInput({ body: ' hi ', isInternal: true })).toEqual({ body: 'hi', isInternal: true });
    expect(() => validateMessageInput({})).toThrow('Validation failed');
    expect(() => validateMessageInput({ body: '   ' })).toThrow('Validation failed');
    expect(() => validateMessageInput({ body: 'ok', isInternal: 'yes' })).toThrow('Validation failed');
  });

  it('recognises only 24-character hex ids', () => {
    expect(isValidId(ME)).toBe(true);
    expect(isValidId('abc')).toBe(false);
    expect(isValidId('z'.repeat(24))).toBe(false);
    expect(isValidId(undefined)).toBe(false);
  });
});
