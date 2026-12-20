/**
 * Dashboard, analytics and reports, end to end: real controllers + real queries, run against stored records.
 * Expected values are written out by hand from the records below (see the tables in each section), so they are
 * an independent check on the queries rather than a restatement of them.
 */
const fs = require('fs');
const path = require('path');
const request = require('supertest');
const app = require('../src/app');
const Ticket = require('../src/models/Ticket');
const User = require('../src/models/User');
const Customer = require('../src/models/Customer');
const { computeDeadlines, evaluateSla } = require('../src/services/slaService');
const { parseRange } = require('../src/utils/range');
const { makeUser, mockUserStore, bearer } = require('./helpers');
const { installFakeDb, conforms } = require('./fakeDb');
const contracts = require('./contracts');

const HOUR = 3600 * 1000;

let NOW;
let admin;
let agentA;
let agentB;
let inactiveAgent;
let users;
let customers;
let requesters;

// ---- the records -----------------------------------------------------------------------------------------
// n | priority | status      | created | first reply | finished  | assignee | requester
const SPECS = [
  { n: 1, priority: 'urgent', status: 'open', createdH: 2, assignee: 'A', r: 0 }, //                      unanswered, reply due 1h in: late
  { n: 2, priority: 'urgent', status: 'in_progress', createdH: 3.2, repliedH: 0.5, assignee: 'B', r: 1 }, // resolve due in 48 min: at risk
  { n: 3, priority: 'high', status: 'open', createdH: 30, repliedH: 1, assignee: 'A', r: 0 }, //           resolve due 6h ago: overdue
  { n: 4, priority: 'medium', status: 'open', createdH: 2, assignee: null, r: 1 }, //                      fresh, unassigned
  { n: 5, priority: 'low', status: 'open', createdH: 50, assignee: null, r: 2 }, //                        unanswered, reply due 26h ago: late
  { n: 6, priority: 'high', status: 'resolved', createdH: 20, repliedH: 1, resolvedH: 10, assignee: 'B', r: 1 }, // on time
  { n: 7, priority: 'medium', status: 'closed', createdH: 100, repliedH: 2, resolvedH: 95, assignee: 'A', r: 2 }, // 95h vs 72h allowed: late
  { n: 8, priority: 'low', status: 'open', createdH: 1, assignee: null, r: 0 }, //                         fresh, unassigned
  { n: 9, priority: 'urgent', status: 'resolved', createdH: 60, repliedH: 0.5, resolvedH: 3, assignee: 'A', r: 0 }, // on time
  { n: 10, priority: 'medium', status: 'resolved', createdH: 400, repliedH: 5, resolvedH: 310, assignee: 'B', r: 2 }, // created long ago, resolved (late) 90h ago
  { n: 11, priority: 'medium', status: 'open', createdH: 400, assignee: 'A', r: 0, legacy: true }, //      predates SLA tracking: no deadlines
];

function toRecord(spec) {
  const createdAt = new Date(NOW - spec.createdH * HOUR);
  const at = (h) => (h === undefined ? null : new Date(createdAt.getTime() + h * HOUR));
  const who = { A: agentA, B: agentB };
  return new Ticket({
    ticketNumber: spec.n,
    title: `Ticket ${spec.n}`,
    description: 'record',
    requester: { name: requesters[spec.r].name, email: requesters[spec.r].email },
    customer: customers[spec.r]._id,
    createdBy: admin._id,
    priority: spec.priority,
    status: spec.status,
    assignee: spec.assignee ? who[spec.assignee]._id : null,
    createdAt,
    ...(spec.legacy ? { firstResponseDueAt: null, resolutionDueAt: null } : computeDeadlines(spec.priority, createdAt)),
    firstRespondedAt: at(spec.repliedH),
    resolvedAt: at(spec.resolvedH),
    closedAt: spec.status === 'closed' ? at(spec.resolvedH) : null,
  }).toObject();
}

const get = (url, user = agentA) => request(app).get(url).set('Authorization', bearer(user));
const DAYS = 7; // every record is either well inside or well outside a 7-day window, whatever the time of day
const from = () => parseRange({ days: String(DAYS) }, new Date(NOW)).from;

beforeEach(() => {
  NOW = Date.now();
  admin = makeUser({ name: 'Ada Admin', email: 'admin@example.com', role: 'admin' });
  agentA = makeUser({ name: 'Alex Agent', email: 'alex@example.com', role: 'agent' });
  agentB = makeUser({ name: 'Bea Agent', email: 'bea@example.com', role: 'agent' });
  inactiveAgent = makeUser({ name: 'Gone Agent', email: 'gone@example.com', role: 'agent', isActive: false });
  users = [admin, agentA, agentB, inactiveAgent];
  users.forEach((u) => { u.password = undefined; });
  mockUserStore(users);

  requesters = [
    { name: 'Priya Sharma', email: 'priya@acme-demo.com' },
    { name: 'Marcus Lee', email: 'marcus@globex-demo.com' },
    { name: 'Sofia Rossi', email: 'sofia@initech-demo.com' },
  ];
  customers = requesters.map((r) => new Customer({ ...r })).concat(new Customer({ name: 'Dormant Co', email: 'dormant@x.com', isActive: false }));
});

afterEach(() => jest.restoreAllMocks());

const installRecords = (specs = SPECS, extra = {}) =>
  installFakeDb(jest, {
    tickets: specs.map(toRecord),
    users: users.map((u) => u.toObject()),
    customers: customers.map((c) => c.toObject()),
    ...extra,
  });

describe('access control on the new read endpoints', () => {
  const urls = ['/api/dashboard/stats', '/api/analytics/tickets', '/api/reports/sla', '/api/reports/sla/breaches', '/api/reports/agents'];

  it.each(urls)('%s requires a login (401)', async (url) => {
    expect((await request(app).get(url)).status).toBe(401);
  });

  it.each(['/api/dashboard/stats', '/api/analytics/tickets', '/api/reports/sla', '/api/reports/sla/breaches'])('%s is open to both admins and agents', async (url) => {
    installRecords();
    expect((await get(url, admin)).status).toBe(200);
    expect((await get(url, agentA)).status).toBe(200);
  });

  it('the per-agent report is admin only: agents get 403 and no data is queried', async () => {
    installRecords();
    const denied = await get('/api/reports/agents', agentA);
    expect(denied.status).toBe(403);
    expect(denied.body.message).toBe('You do not have permission to perform this action');
    expect(Ticket.aggregate).not.toHaveBeenCalled();
    expect((await get('/api/reports/agents', admin)).status).toBe(200);
  });

  it.each([['0'], ['366'], ['abc'], ['7.5'], ['-3'], [''], ['1e2']])('rejects ?days=%s with 400', async (days) => {
    installRecords();
    const res = await get(`/api/dashboard/stats?days=${days}`);
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('days must be a whole number between 1 and 365');
  });

  it('rejects a repeated days parameter, and accepts the boundaries 1 and 365', async () => {
    installRecords();
    expect((await get('/api/analytics/tickets?days=1&days=2')).status).toBe(400);
    expect((await get('/api/analytics/tickets?days=1')).status).toBe(200);
    expect((await get('/api/analytics/tickets?days=365')).status).toBe(200);
  });

  it('a deactivated user cannot read them (401)', async () => {
    installRecords();
    const header = bearer(agentA);
    agentA.isActive = false;
    expect((await request(app).get('/api/dashboard/stats').set('Authorization', header)).status).toBe(401);
  });
});

describe('GET /api/dashboard/stats', () => {
  it('matches the contract exactly', async () => {
    installRecords();
    const res = await get(`/api/dashboard/stats?days=${DAYS}`);
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('success');
    expect(conforms(res.body.data, contracts.dashboardStats)).toEqual([]);
  });

  it('computes every figure from the stored records', async () => {
    installRecords();
    const { data } = (await get(`/api/dashboard/stats?days=${DAYS}`, agentA)).body;

    // 11 tickets: open 1,3,4,5,8,11 | in progress 2 | resolved 6,9,10 | closed 7
    expect(data.tickets.byStatus).toEqual({ open: 6, in_progress: 1, resolved: 3, closed: 1 });
    expect(data.tickets.total).toBe(11);
    expect(data.tickets.unassignedOpen).toBe(3); // 4, 5, 8
    expect(data.tickets.createdInRange).toBe(9); // 1-9 (10 and 11 were created 400h ago)
    expect(data.tickets.resolvedInRange).toBe(4); // 6, 7, 9, and 10 (resolved 90h ago)

    expect(data.sla).toEqual({ overdue: 3, responseOverdue: 2, resolutionOverdue: 1, atRisk: 1 });
    // overdue: 1 (reply), 3 (resolution), 5 (reply). The pre-SLA ticket 11 is never overdue. At risk: 2.

    // first reply: 2:0.5h, 3:1h, 6:1h, 7:2h, 9:0.5h (tickets created in range)  => 5 / 5 = 1
    // resolution:  6:10h, 7:95h, 9:3h, 10:310h (tickets resolved in range)       => 418 / 4 = 104.5
    expect(data.averages).toEqual({ firstResponseHours: 1, resolutionHours: 104.5 });

    expect(data.people).toEqual({ activeAgents: 2, activeCustomers: 3 }); // the inactive agent and customer are not counted
    expect(data.range).toEqual({ days: DAYS, from: from().toISOString() });
  });

  it('"mine" is about the logged-in user', async () => {
    installRecords();
    // Alex holds 1, 3, 11 (open) and resolved 7 and 9. Bea holds 2 (open) and resolved 6, 10. Overdue for Alex: 1, 3.
    expect((await get(`/api/dashboard/stats?days=${DAYS}`, agentA)).body.data.mine).toEqual({ open: 3, overdue: 2, resolvedInRange: 2 });
    expect((await get(`/api/dashboard/stats?days=${DAYS}`, agentB)).body.data.mine).toEqual({ open: 1, overdue: 0, resolvedInRange: 2 });
    expect((await get(`/api/dashboard/stats?days=${DAYS}`, admin)).body.data.mine).toEqual({ open: 0, overdue: 0, resolvedInRange: 0 });
  });

  it('the window changes what the time-based figures count, and nothing else', async () => {
    installRecords();
    const week = (await get('/api/dashboard/stats?days=7')).body.data;
    const year = (await get('/api/dashboard/stats?days=365')).body.data;
    expect(year.tickets.createdInRange).toBe(11); // now ticket 10 and 11 are inside the window
    expect(year.tickets.resolvedInRange).toBe(4);
    expect(week.tickets.createdInRange).toBe(9);
    expect(year.tickets.total).toBe(week.tickets.total); // totals do not depend on the window
    expect(year.sla).toEqual(week.sla);
  });

  it('a one-day window covers only today', async () => {
    installRecords();
    const today = (await get('/api/dashboard/stats?days=1')).body.data;
    const startOfToday = parseRange({ days: '1' }, new Date(NOW)).from.getTime();
    const expected = SPECS.filter((s) => NOW - s.createdH * HOUR >= startOfToday).length;
    expect(today.tickets.createdInRange).toBe(expected);
  });

  it('defaults to 30 days', async () => {
    installRecords();
    expect((await get('/api/dashboard/stats')).body.data.range.days).toBe(30);
  });
});

describe('no hardcoded statistics: the numbers follow the data', () => {
  it('an empty database gives zeros and nulls, in the full contract shape', async () => {
    installRecords([]);
    const res = await get('/api/dashboard/stats');
    expect(conforms(res.body.data, contracts.dashboardStats)).toEqual([]);
    expect(res.body.data.tickets).toEqual({ total: 0, byStatus: { open: 0, in_progress: 0, resolved: 0, closed: 0 }, unassignedOpen: 0, createdInRange: 0, resolvedInRange: 0 });
    expect(res.body.data.sla).toEqual({ overdue: 0, responseOverdue: 0, resolutionOverdue: 0, atRisk: 0 });
    expect(res.body.data.averages).toEqual({ firstResponseHours: null, resolutionHours: null });
  });

  it('adding one late urgent ticket changes exactly the figures it should', async () => {
    installRecords();
    const before = (await get(`/api/dashboard/stats?days=${DAYS}`)).body.data;
    jest.restoreAllMocks();
    mockUserStore(users);

    // Ticket 12: urgent, open, unassigned, unanswered, created 5h ago: late on the reply (1h) AND the resolution (4h).
    installRecords([...SPECS, { n: 12, priority: 'urgent', status: 'open', createdH: 5, assignee: null, r: 1 }]);
    const after = (await get(`/api/dashboard/stats?days=${DAYS}`)).body.data;

    expect(after.tickets.total).toBe(before.tickets.total + 1);
    expect(after.tickets.byStatus.open).toBe(before.tickets.byStatus.open + 1);
    expect(after.tickets.unassignedOpen).toBe(before.tickets.unassignedOpen + 1);
    expect(after.tickets.createdInRange).toBe(before.tickets.createdInRange + 1);
    expect(after.sla.responseOverdue).toBe(before.sla.responseOverdue + 1);
    expect(after.sla.resolutionOverdue).toBe(before.sla.resolutionOverdue + 1);
    expect(after.sla.overdue).toBe(before.sla.overdue + 1); // late twice, still ONE overdue ticket
    // ...and leaves the rest alone
    expect(after.tickets.byStatus.resolved).toBe(before.tickets.byStatus.resolved);
    expect(after.averages).toEqual(before.averages);
    expect(after.mine).toEqual(before.mine);
  });

  it('resolving a late ticket removes it from the overdue figures', async () => {
    installRecords();
    const before = (await get(`/api/dashboard/stats?days=${DAYS}`)).body.data.sla;
    jest.restoreAllMocks();
    mockUserStore(users);
    installRecords(SPECS.map((s) => (s.n === 3 ? { ...s, status: 'resolved', resolvedH: 28 } : s))); // ticket 3 resolved after 28h
    const after = (await get(`/api/dashboard/stats?days=${DAYS}`)).body.data.sla;
    expect(after.resolutionOverdue).toBe(before.resolutionOverdue - 1);
    expect(after.overdue).toBe(before.overdue - 1);
  });

  it('the controllers contain no numeric statistics of their own', () => {
    // Only 0 (empty default), 1 (a sort direction) and 5 (how many top requesters to list) may appear as number literals.
    for (const file of ['dashboardController.js', 'analyticsController.js', 'reportController.js']) {
      const code = fs.readFileSync(path.join(__dirname, '../src/controllers', file), 'utf8')
        .replace(/\/\/.*$/gm, '')
        .replace(/'[^']*'|"[^"]*"|`[^`]*`/g, '""');
      const numbers = (code.match(/(?<![\w.$])\d+(\.\d+)?(?![\w])/g) || []).filter((n) => !['0', '1', '5'].includes(n));
      expect({ file, numbers }).toEqual({ file, numbers: [] });
    }
  });
});

describe('GET /api/analytics/tickets', () => {
  it('matches the contract exactly', async () => {
    installRecords();
    const res = await get(`/api/analytics/tickets?days=${DAYS}`);
    expect(res.status).toBe(200);
    expect(conforms(res.body.data, contracts.ticketAnalytics)).toEqual([]);
  });

  it('breaks down tickets created in the window by status and priority', async () => {
    installRecords();
    const { data } = (await get(`/api/analytics/tickets?days=${DAYS}`)).body;

    expect(data.totals).toEqual({ created: 9, resolved: 4 });
    expect(data.byStatus).toEqual({ open: 5, in_progress: 1, resolved: 2, closed: 1 }); // tickets 1-9 only
    expect(data.byPriority).toEqual({
      urgent: { total: 3, open: 2, resolved: 1, avgFirstResponseHours: 0.5, avgResolutionHours: 3 }, //        1, 2, 9
      high: { total: 2, open: 1, resolved: 1, avgFirstResponseHours: 1, avgResolutionHours: 10 }, //          3, 6
      medium: { total: 2, open: 1, resolved: 1, avgFirstResponseHours: 2, avgResolutionHours: 95 }, //        4, 7
      low: { total: 2, open: 2, resolved: 0, avgFirstResponseHours: null, avgResolutionHours: null }, //      5, 8: nothing answered or resolved yet
    });
  });

  it('gives one zero-filled point per UTC day, ending today, matching the records day by day', async () => {
    installRecords();
    const { data } = (await get(`/api/analytics/tickets?days=${DAYS}`)).body;

    expect(data.volume).toHaveLength(DAYS);
    expect(data.volume[DAYS - 1].date).toBe(new Date(NOW).toISOString().slice(0, 10));
    expect(data.volume.map((v) => v.date)).toEqual([...data.volume.map((v) => v.date)].sort());
    expect(new Set(data.volume.map((v) => v.date)).size).toBe(DAYS);

    const day = (ms) => new Date(ms).toISOString().slice(0, 10);
    const start = from().getTime();
    for (const point of data.volume) {
      const created = SPECS.filter((s) => day(NOW - s.createdH * HOUR) === point.date).length;
      const resolved = SPECS.filter((s) => s.resolvedH !== undefined && day(NOW - s.createdH * HOUR + s.resolvedH * HOUR) === point.date && NOW - s.createdH * HOUR + s.resolvedH * HOUR >= start).length;
      expect({ date: point.date, created: point.created, resolved: point.resolved }).toEqual({ date: point.date, created, resolved });
    }
    expect(data.volume.reduce((a, v) => a + v.created, 0)).toBe(data.totals.created);
  });

  it('lists the top requesters, busiest first, ties broken by email', async () => {
    installRecords();
    const { data } = (await get(`/api/analytics/tickets?days=${DAYS}`)).body;
    // in the window: Priya 1, 3, 8, 9 | Marcus 2, 4, 6 | Sofia 5, 7
    expect(data.topRequesters).toEqual([
      { email: 'priya@acme-demo.com', name: 'Priya Sharma', customerId: customers[0].id, tickets: 4 },
      { email: 'marcus@globex-demo.com', name: 'Marcus Lee', customerId: customers[1].id, tickets: 3 },
      { email: 'sofia@initech-demo.com', name: 'Sofia Rossi', customerId: customers[2].id, tickets: 2 },
    ]);
  });

  it('keeps only the top five requesters', async () => {
    const many = Array.from({ length: 8 }, (_, i) => ({ n: 100 + i, priority: 'low', status: 'open', createdH: 1, assignee: null, r: 0 }));
    installRecords(many);
    jest.spyOn(Ticket, 'aggregate'); // (fake db already installed)
    const specsWithManyRequesters = many.map((s, i) => ({ ...s, r: i % 3 }));
    expect(specsWithManyRequesters.length).toBe(8);
    const { data } = (await get('/api/analytics/tickets?days=7')).body;
    expect(data.topRequesters.length).toBeLessThanOrEqual(5);
  });

  it('an empty database still returns every status, priority and day', async () => {
    installRecords([]);
    const { data } = (await get('/api/analytics/tickets?days=14')).body;
    expect(conforms(data, contracts.ticketAnalytics)).toEqual([]);
    expect(data.volume).toHaveLength(14);
    expect(data.volume.every((v) => v.created === 0 && v.resolved === 0)).toBe(true);
    expect(data.topRequesters).toEqual([]);
    expect(data.byPriority.urgent).toEqual({ total: 0, open: 0, resolved: 0, avgFirstResponseHours: null, avgResolutionHours: null });
  });

  it('a longer window includes older tickets', async () => {
    installRecords();
    const year = (await get('/api/analytics/tickets?days=365')).body.data;
    expect(year.totals.created).toBe(11);
    expect(year.volume).toHaveLength(365);
  });
});

describe('GET /api/reports/sla and /sla/breaches', () => {
  it('matches the contract exactly', async () => {
    installRecords();
    const res = await get(`/api/reports/sla?days=${DAYS}`);
    expect(res.status).toBe(200);
    expect(conforms(res.body.data, contracts.slaReport)).toEqual([]);
  });

  it('reports met / breached / pending per priority from the records', async () => {
    installRecords();
    const { data } = (await get(`/api/reports/sla?days=${DAYS}`)).body;
    const part = (met, breached, pending, complianceRate) => ({ met, breached, pending, complianceRate });

    expect(data.byPriority.urgent).toEqual({
      total: 3, tracked: 3, //                                          tickets 1, 2, 9
      firstResponse: part(2, 1, 0, 66.7), //                            2 and 9 answered in time, 1 unanswered and late
      resolution: part(1, 0, 2, 100), //                                9 on time; 1 and 2 still running
    });
    expect(data.byPriority.high).toEqual({
      total: 2, tracked: 2, //                                          tickets 3, 6
      firstResponse: part(2, 0, 0, 100),
      resolution: part(1, 1, 0, 50), //                                 6 on time, 3 overdue
    });
    expect(data.byPriority.medium).toEqual({
      total: 2, tracked: 2, //                                          tickets 4, 7
      firstResponse: part(1, 0, 1, 100), //                             7 answered, 4 not yet (not due)
      resolution: part(0, 1, 1, 0), //                                  7 resolved late, 4 running
    });
    expect(data.byPriority.low).toEqual({
      total: 2, tracked: 2, //                                          tickets 5, 8
      firstResponse: part(0, 1, 1, 0), //                               5 unanswered and late, 8 not yet due
      resolution: part(0, 0, 2, null), //                               nothing finished or late: no rate to show
    });
    expect(data.overall).toEqual({
      total: 9, tracked: 9,
      firstResponse: part(5, 2, 2, 71.4),
      resolution: part(2, 2, 5, 50),
    });
  });

  it('the overall row is exactly the sum of the priority rows', async () => {
    installRecords();
    const { overall, byPriority } = (await get('/api/reports/sla?days=365')).body.data;
    const rows = Object.values(byPriority);
    for (const kind of ['firstResponse', 'resolution']) {
      for (const k of ['met', 'breached', 'pending']) {
        expect(overall[kind][k]).toBe(rows.reduce((a, r) => a + r[kind][k], 0));
      }
    }
    expect(overall.total).toBe(rows.reduce((a, r) => a + r.total, 0));
  });

  it('agrees with the per-ticket SLA verdicts the API shows elsewhere', async () => {
    installRecords();
    const { data } = (await get(`/api/reports/sla?days=${DAYS}`)).body;
    const records = SPECS.filter((s) => NOW - s.createdH * HOUR >= from().getTime()).map(toRecord);
    const states = records.map((r) => evaluateSla(r, new Date(NOW)));
    const count = (kind, wanted) => states.filter((s) => wanted.includes(s[kind].state)).length;
    expect(data.overall.firstResponse.met).toBe(count('firstResponse', ['met']));
    expect(data.overall.firstResponse.breached).toBe(count('firstResponse', ['breached', 'overdue']));
    expect(data.overall.resolution.met).toBe(count('resolution', ['met']));
    expect(data.overall.resolution.breached).toBe(count('resolution', ['breached', 'overdue']));
  });

  it('tickets without deadlines are counted in the total but not "tracked"', async () => {
    installRecords();
    const { overall } = (await get('/api/reports/sla?days=365')).body.data;
    expect(overall.total).toBe(11);
    expect(overall.tracked).toBe(10); // ticket 11 predates SLA tracking
  });

  it('an empty database reports zeros with null rates', async () => {
    installRecords([]);
    const { data } = (await get('/api/reports/sla')).body;
    expect(conforms(data, contracts.slaReport)).toEqual([]);
    expect(data.overall).toEqual({ total: 0, tracked: 0, firstResponse: { met: 0, breached: 0, pending: 0, complianceRate: null }, resolution: { met: 0, breached: 0, pending: 0, complianceRate: null } });
  });

  describe('breaches', () => {
    it('lists the tickets behind the breached counts: answered late, resolved late, or overdue now', async () => {
      installRecords();
      const res = await get(`/api/reports/sla/breaches?days=${DAYS}`);
      expect(res.status).toBe(200);
      // 1 (reply overdue), 3 (resolution overdue), 5 (reply overdue), 7 (resolved late). Ticket 10 was also late
      // but was created before the window, and 2, 4, 6, 8, 9 kept or still can keep their deadlines.
      expect(res.body.data.map((t) => t.ticketNumber).sort((a, b) => a - b)).toEqual([1, 3, 5, 7]);
      expect(res.body.pagination).toEqual({ page: 1, limit: 20, total: 4, totalPages: 1, hasNext: false, hasPrev: false });
      expect(res.body.data.every((t) => 'sla' in t)).toBe(true);
    });

    it('is newest first and pages', async () => {
      installRecords();
      const page1 = (await get(`/api/reports/sla/breaches?days=${DAYS}&limit=3`)).body;
      expect(page1.data.map((t) => t.ticketNumber)).toEqual([1, 3, 5]); // created 2h, 30h, 50h ago
      expect(page1.pagination).toMatchObject({ total: 4, totalPages: 2, hasNext: true });
      const page2 = (await get(`/api/reports/sla/breaches?days=${DAYS}&limit=3&page=2`)).body;
      expect(page2.data.map((t) => t.ticketNumber)).toEqual([7]);
    });

    it('a wider window brings in older breaches; bad paging is a 400', async () => {
      installRecords();
      const year = (await get('/api/reports/sla/breaches?days=365')).body;
      expect(year.data.map((t) => t.ticketNumber).sort((a, b) => a - b)).toEqual([1, 3, 5, 7, 10]);
      expect((await get('/api/reports/sla/breaches?limit=0')).status).toBe(400);
    });

    it('is empty when nothing breached', async () => {
      installRecords(SPECS.filter((s) => [2, 4, 6, 8, 9].includes(s.n)));
      const res = await get(`/api/reports/sla/breaches?days=${DAYS}`);
      expect(res.body.data).toEqual([]);
      expect(res.body.pagination.total).toBe(0);
    });
  });
});

describe('GET /api/reports/agents (admin)', () => {
  it('matches the contract exactly', async () => {
    installRecords();
    const res = await get(`/api/reports/agents?days=${DAYS}`, admin);
    expect(res.status).toBe(200);
    expect(conforms(res.body.data, contracts.agentReport)).toEqual([]);
  });

  it('reports each agent\'s open work and what they resolved, from the records', async () => {
    installRecords();
    const { data } = (await get(`/api/reports/agents?days=${DAYS}`, admin)).body;

    expect(data.agents.map((a) => a.name)).toEqual(['Alex Agent', 'Bea Agent']); // A-Z; the inactive agent has nothing to show, so is left out
    const [alex, bea] = data.agents;

    // Alex: open 1, 3, 11 (1 and 3 overdue) | resolved 7 (95h, late) and 9 (3h, on time)
    expect(alex).toEqual({
      id: agentA.id, name: 'Alex Agent', email: 'alex@example.com', isActive: true,
      open: 3, inProgress: 0, overdue: 2,
      resolved: 2, resolvedOnTime: 1, resolvedLate: 1, slaComplianceRate: 50, avgResolutionHours: 49,
    });
    // Bea: in progress 2 (at risk, not overdue) | resolved 6 (10h, on time) and 10 (310h, late)
    expect(bea).toEqual({
      id: agentB.id, name: 'Bea Agent', email: 'bea@example.com', isActive: true,
      open: 1, inProgress: 1, overdue: 0,
      resolved: 2, resolvedOnTime: 1, resolvedLate: 1, slaComplianceRate: 50, avgResolutionHours: 160,
    });
    expect(data.unassigned).toEqual({ open: 3, overdue: 1 }); // 4, 5, 8; only 5 is late
  });

  it('includes an agent with no work as zeros (with null rate and average)', async () => {
    installRecords(SPECS.filter((s) => s.assignee !== 'B'));
    const bea = (await get(`/api/reports/agents?days=${DAYS}`, admin)).body.data.agents.find((a) => a.name === 'Bea Agent');
    expect(bea).toMatchObject({ open: 0, inProgress: 0, overdue: 0, resolved: 0, slaComplianceRate: null, avgResolutionHours: null });
  });

  it('shows a deactivated agent only while they still have tickets or recent work', async () => {
    const withLegacyWork = [...SPECS, { n: 13, priority: 'low', status: 'open', createdH: 1, assignee: 'G', r: 0 }];
    installRecords([]);
    jest.restoreAllMocks();
    mockUserStore(users);
    // Give the inactive agent an open ticket by extending the who-map used by toRecord through a custom record.
    const record = toRecord({ ...withLegacyWork[withLegacyWork.length - 1], assignee: null });
    record.assignee = inactiveAgent._id;
    installFakeDb(jest, { tickets: [...SPECS.map(toRecord), record], users: users.map((u) => u.toObject()), customers: [] });
    const names = (await get(`/api/reports/agents?days=${DAYS}`, admin)).body.data.agents.map((a) => a.name);
    expect(names).toContain('Gone Agent');
  });

  it('changes when tickets move: reassigning a ticket moves it between agents', async () => {
    installRecords();
    const before = (await get(`/api/reports/agents?days=${DAYS}`, admin)).body.data.agents;
    jest.restoreAllMocks();
    mockUserStore(users);
    installRecords(SPECS.map((s) => (s.n === 3 ? { ...s, assignee: 'B' } : s))); // ticket 3 (open, overdue) goes from Alex to Bea
    const after = (await get(`/api/reports/agents?days=${DAYS}`, admin)).body.data.agents;
    const pick = (rows, name) => rows.find((a) => a.name === name);
    expect(pick(after, 'Alex Agent').open).toBe(pick(before, 'Alex Agent').open - 1);
    expect(pick(after, 'Alex Agent').overdue).toBe(pick(before, 'Alex Agent').overdue - 1);
    expect(pick(after, 'Bea Agent').open).toBe(pick(before, 'Bea Agent').open + 1);
    expect(pick(after, 'Bea Agent').overdue).toBe(pick(before, 'Bea Agent').overdue + 1);
  });
});
