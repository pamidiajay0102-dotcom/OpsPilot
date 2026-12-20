const request = require('supertest');
const mongoose = require('mongoose');
const app = require('../src/app');
const Ticket = require('../src/models/Ticket');
const Customer = require('../src/models/Customer');
const User = require('../src/models/User');
const Message = require('../src/models/Message');
const Activity = require('../src/models/Activity');
const Counter = require('../src/models/Counter');
const { SLA_POLICY, computeDeadlines } = require('../src/services/slaService');
const { makeUser, mockUserStore, bearer, query, makeTicket } = require('./helpers');

const HOUR = 3600 * 1000;
const MISSING_ID = 'f'.repeat(24);
const hoursBetween = (from, to) => (new Date(to) - new Date(from)) / HOUR;

let admin;
let agent;
let otherAgent;
let inactiveAgent;
let users;
let tickets;
let activityCreate;

beforeEach(() => {
  admin = makeUser({ name: 'Ada Admin', email: 'admin@example.com', role: 'admin' });
  agent = makeUser({ name: 'Alex Agent', email: 'agent@example.com', role: 'agent' });
  otherAgent = makeUser({ name: 'Olive Agent', email: 'olive@example.com', role: 'agent' });
  inactiveAgent = makeUser({ name: 'Gone Agent', email: 'gone@example.com', role: 'agent', isActive: false });
  users = [admin, agent, otherAgent, inactiveAgent];
  users.forEach((u) => { u.password = undefined; }); // real queries never return the hash
  mockUserStore(users);

  tickets = [];
  jest.spyOn(Ticket, 'findById').mockImplementation((id) => query(tickets.find((t) => t.id === id) || null));
  jest.spyOn(Ticket.prototype, 'save').mockImplementation(function save() { return Promise.resolve(this); });
  jest.spyOn(Message.prototype, 'save').mockImplementation(function save() { return Promise.resolve(this); });
  jest.spyOn(Ticket, 'updateOne').mockResolvedValue({ modifiedCount: 1 });
  jest.spyOn(Ticket, 'aggregate').mockResolvedValue([]);
  activityCreate = jest.spyOn(Activity, 'create').mockResolvedValue({});
  jest.spyOn(Counter, 'findOneAndUpdate').mockResolvedValue({ seq: 7 });
});

afterEach(() => jest.restoreAllMocks());

const seedTicket = (overrides = {}) => {
  const t = makeTicket({ createdBy: admin, ...overrides });
  tickets.push(t);
  return t;
};

const validTicket = {
  title: 'Cannot print invoices',
  description: 'Spooler keeps crashing.',
  requester: { name: 'Pat Print', email: 'pat@print.com' },
};

describe('priority-based SLA deadlines on ticket creation', () => {
  const create = (body, user = agent) => request(app).post('/api/tickets').set('Authorization', bearer(user)).send(body);

  it.each([
    ['urgent', 1, 4],
    ['high', 4, 24],
    ['medium', 8, 72],
    ['low', 24, 168],
  ])('%s priority: first reply due in %ih, resolution due in %ih after creation', async (priority, reply, resolve) => {
    const res = await create({ ...validTicket, priority });

    expect(res.status).toBe(201);
    const t = res.body.data;
    expect(hoursBetween(t.createdAt, t.firstResponseDueAt)).toBe(reply);
    expect(hoursBetween(t.createdAt, t.resolutionDueAt)).toBe(resolve);
    expect(t.sla.firstResponseDueAt).toBe(t.firstResponseDueAt);
    expect(t.sla.resolutionDueAt).toBe(t.resolutionDueAt);
    expect(t.firstRespondedAt).toBeNull();
    expect(t.sla.firstResponse.state).toBe('pending');
    expect(t.sla.isOverdue).toBe(false);
  });

  it('uses the medium policy when no priority is given', async () => {
    const t = (await create(validTicket)).body.data;
    expect(t.priority).toBe('medium');
    expect(hoursBetween(t.createdAt, t.firstResponseDueAt)).toBe(SLA_POLICY.medium.firstResponseHours);
    expect(hoursBetween(t.createdAt, t.resolutionDueAt)).toBe(SLA_POLICY.medium.resolutionHours);
  });

  it('gives urgent tickets strictly earlier deadlines than every lower priority', async () => {
    const due = {};
    for (const priority of ['urgent', 'high', 'medium', 'low']) {
      const t = (await create({ ...validTicket, priority })).body.data;
      due[priority] = hoursBetween(t.createdAt, t.resolutionDueAt);
    }
    expect(due.urgent).toBeLessThan(due.high);
    expect(due.high).toBeLessThan(due.medium);
    expect(due.medium).toBeLessThan(due.low);
  });

  it('does not let a client set the deadlines', async () => {
    const res = await create({ ...validTicket, priority: 'low', resolutionDueAt: '2020-01-01', firstResponseDueAt: '2020-01-01', firstRespondedAt: '2020-01-01' });
    const t = res.body.data;
    expect(hoursBetween(t.createdAt, t.resolutionDueAt)).toBe(168);
    expect(t.firstRespondedAt).toBeNull();
  });
});

describe('deadlines follow a priority change', () => {
  const patch = (t, body, user = agent) => request(app).patch(`/api/tickets/${t.id}`).set('Authorization', bearer(user)).send(body);
  const makeOld = (priority, hoursOld) => {
    const createdAt = new Date(Date.now() - hoursOld * HOUR);
    return seedTicket({ priority, createdAt, ...computeDeadlines(priority, createdAt) });
  };

  it('raising priority tightens both deadlines, still measured from creation, and can make the ticket overdue at once', async () => {
    const t = makeOld('medium', 10); // 10h old: fine at medium (reply by 8h... already late, resolve by 72h)
    const res = await patch(t, { priority: 'urgent' });

    const data = res.body.data;
    expect(res.status).toBe(200);
    expect(hoursBetween(data.createdAt, data.firstResponseDueAt)).toBe(1);
    expect(hoursBetween(data.createdAt, data.resolutionDueAt)).toBe(4);
    expect(data.sla.resolution.state).toBe('overdue'); // 10h old, only 4h allowed
    expect(data.sla.isOverdue).toBe(true);
  });

  it('lowering priority relaxes the deadlines and can clear an overdue ticket', async () => {
    const t = makeOld('urgent', 10);
    expect(t.toJSON().sla.isOverdue).toBe(true);

    const res = await patch(t, { priority: 'low' });
    expect(hoursBetween(res.body.data.createdAt, res.body.data.resolutionDueAt)).toBe(168);
    expect(res.body.data.sla.isOverdue).toBe(false);
    expect(res.body.data.sla.firstResponse.state).toBe('pending'); // reply allowed until 24h
  });

  it('leaves the deadlines alone when only something else changes', async () => {
    const t = makeOld('high', 3);
    const before = { r: t.firstResponseDueAt.toISOString(), d: t.resolutionDueAt.toISOString() };
    const res = await patch(t, { status: 'in_progress', title: 'Renamed ticket' });
    expect(res.body.data.firstResponseDueAt).toBe(before.r);
    expect(res.body.data.resolutionDueAt).toBe(before.d);
  });

  it('resolving a ticket stops its clock: it is no longer overdue', async () => {
    const t = makeOld('urgent', 10);
    const res = await patch(t, { status: 'resolved' });
    expect(res.body.data.sla.isOverdue).toBe(false);
    expect(res.body.data.sla.resolution.state).toBe('breached'); // done, but late
  });
});

describe('first response tracking', () => {
  const reply = (t, body, user = agent) => request(app).post(`/api/tickets/${t.id}/messages`).set('Authorization', bearer(user)).send(body);

  it('a public reply records firstRespondedAt, with a guard so only the first reply writes', async () => {
    const t = seedTicket();
    const res = await reply(t, { body: 'We are on it.' });

    expect(res.status).toBe(201);
    expect(Ticket.updateOne).toHaveBeenCalledTimes(1);
    expect(Ticket.updateOne).toHaveBeenCalledWith({ _id: t._id, firstRespondedAt: null }, { $set: { firstRespondedAt: expect.any(Date) } });
  });

  it('an internal note does NOT count as a response (the customer cannot see it)', async () => {
    const t = seedTicket();
    const res = await reply(t, { body: 'Customer seems upset.', isInternal: true });
    expect(res.status).toBe(201);
    expect(Ticket.updateOne).not.toHaveBeenCalled();
  });

  it('later replies leave the first response time alone', async () => {
    const t = seedTicket({ firstRespondedAt: new Date(Date.now() - HOUR) });
    await reply(t, { body: 'Any update?' }, admin);
    expect(Ticket.updateOne).not.toHaveBeenCalled();
  });

  it('a rejected message (closed ticket or invalid body) records nothing', async () => {
    const closed = seedTicket({ status: 'closed' });
    expect((await reply(closed, { body: 'hi' })).status).toBe(409);
    expect((await reply(seedTicket(), { body: '   ' })).status).toBe(400);
    expect(Ticket.updateOne).not.toHaveBeenCalled();
  });
});

describe('GET /api/tickets?sla= (overdue identification)', () => {
  let findSpy;
  const list = (qs, user = agent) => request(app).get(`/api/tickets${qs}`).set('Authorization', bearer(user));

  beforeEach(() => {
    const late = seedTicket({ priority: 'urgent', createdAt: new Date(Date.now() - 6 * HOUR), ...computeDeadlines('urgent', new Date(Date.now() - 6 * HOUR)) });
    findSpy = jest.spyOn(Ticket, 'find').mockImplementation(() => query([late]));
    jest.spyOn(Ticket, 'countDocuments').mockResolvedValue(1);
  });

  it('?sla=overdue asks the database for open tickets late on either deadline', async () => {
    const res = await list('?sla=overdue');
    expect(res.status).toBe(200);

    const filter = findSpy.mock.calls[0][0];
    const [clause] = filter.$and;
    expect(clause.$or).toHaveLength(2);
    for (const branch of clause.$or) {
      expect(branch.status).toEqual({ $in: ['open', 'in_progress'] }); // finished tickets are excluded in the query
    }
    const cutoff = clause.$or[1].resolutionDueAt.$lt;
    expect(cutoff).toBeInstanceOf(Date);
    expect(Math.abs(cutoff.getTime() - Date.now())).toBeLessThan(5000); // "late" means late as of this request
    expect(Ticket.countDocuments).toHaveBeenCalledWith(filter); // total uses the same filter
  });

  it('each ticket in the list carries its own SLA verdict', async () => {
    const res = await list('?sla=overdue');
    expect(res.body.data[0].sla).toMatchObject({ isOverdue: true, resolution: { state: 'overdue' } });
  });

  it.each([
    ['response_overdue', 'firstRespondedAt'],
    ['resolution_overdue', 'resolutionDueAt'],
    ['at_risk', '$nor'],
  ])('?sla=%s builds the matching query', async (kind, mustContain) => {
    await list(`?sla=${kind}`);
    expect(JSON.stringify(findSpy.mock.calls[0][0])).toContain(mustContain);
  });

  it('combines with search, status and priority without losing any of them', async () => {
    await list('?sla=overdue&search=vpn&status=open&priority=urgent');
    const filter = findSpy.mock.calls[0][0];
    expect(filter.$and).toHaveLength(1);
    expect(filter.$or).toHaveLength(4); // the search
    expect(filter.status).toBe('open');
    expect(filter.priority).toBe('urgent');
  });

  it('rejects an unknown value with 400 and does not query', async () => {
    const res = await list('?sla=late');
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/sla must be one of: overdue, response_overdue, resolution_overdue, at_risk/);
    expect(findSpy).not.toHaveBeenCalled();
  });

  it('is available to both roles', async () => {
    expect((await list('?sla=overdue', admin)).status).toBe(200);
    expect((await list('?sla=overdue', agent)).status).toBe(200);
  });
});

describe('SLA policy and summary endpoints', () => {
  it.each([['/api/sla/policy'], ['/api/sla/summary']])('%s requires a login', async (path) => {
    expect((await request(app).get(path)).status).toBe(401);
  });

  it('GET /api/sla/policy returns the deadline per priority to both roles', async () => {
    for (const user of [admin, agent]) {
      const res = await request(app).get('/api/sla/policy').set('Authorization', bearer(user));
      expect(res.status).toBe(200);
      expect(res.body.data.priorities).toEqual(SLA_POLICY);
      expect(res.body.data.atRiskWindowMinutes).toBe(60);
    }
  });

  it('GET /api/sla/summary reports per-priority counts from the database, zero-filled, with totals', async () => {
    Ticket.aggregate.mockResolvedValue([
      { _id: 'urgent', open: 3, responseOverdue: 2, resolutionOverdue: 1, overdue: 2 },
      { _id: 'low', open: 5, responseOverdue: 0, resolutionOverdue: 1, overdue: 1 },
    ]);
    jest.spyOn(Ticket, 'countDocuments').mockResolvedValue(4);

    const res = await request(app).get('/api/sla/summary').set('Authorization', bearer(agent));

    expect(res.status).toBe(200);
    const { totals, byPriority, generatedAt } = res.body.data;
    expect(byPriority.urgent).toEqual({ open: 3, responseOverdue: 2, resolutionOverdue: 1, overdue: 2 });
    expect(byPriority.high).toEqual({ open: 0, responseOverdue: 0, resolutionOverdue: 0, overdue: 0 }); // absent from the database result
    expect(byPriority.medium.open).toBe(0);
    expect(totals).toEqual({ open: 8, responseOverdue: 2, resolutionOverdue: 2, overdue: 3, atRisk: 4 });
    expect(new Date(generatedAt).toString()).not.toBe('Invalid Date');

    // The work is done by MongoDB: one aggregation (open tickets only) and one count of at-risk tickets.
    const pipeline = Ticket.aggregate.mock.calls[0][0];
    expect(pipeline[0]).toEqual({ $match: { status: { $in: ['open', 'in_progress'] } } });
    expect(pipeline[1].$group._id).toBe('$priority');
    expect(JSON.stringify(Ticket.countDocuments.mock.calls[0][0])).toContain('$nor');
  });

  it('GET /api/sla/summary works on an empty database', async () => {
    jest.spyOn(Ticket, 'countDocuments').mockResolvedValue(0);
    const res = await request(app).get('/api/sla/summary').set('Authorization', bearer(admin));
    expect(res.body.data.totals).toEqual({ open: 0, responseOverdue: 0, resolutionOverdue: 0, overdue: 0, atRisk: 0 });
  });
});

describe('customer management', () => {
  let customers;
  const makeCustomer = (over = {}) => {
    const c = new Customer({ name: 'Acme Buyer', email: 'buyer@acme.com', company: 'Acme', ...over });
    customers.push(c);
    return c;
  };
  const as = (user) => (method, path) => request(app)[method](path).set('Authorization', bearer(user));

  beforeEach(() => {
    customers = [];
    jest.spyOn(Customer, 'findById').mockImplementation((id) => Promise.resolve(customers.find((c) => c.id === id) || null));
    jest.spyOn(Customer.prototype, 'save').mockImplementation(function save() { return Promise.resolve(this); });
    jest.spyOn(Ticket, 'countDocuments').mockResolvedValue(0);
  });

  it.each([
    ['get', '/api/customers'],
    ['post', '/api/customers'],
    ['get', `/api/customers/${MISSING_ID}`],
    ['patch', `/api/customers/${MISSING_ID}`],
    ['delete', `/api/customers/${MISSING_ID}`],
    ['get', `/api/customers/${MISSING_ID}/tickets`],
  ])('%s %s returns 401 without a token', async (method, path) => {
    expect((await request(app)[method](path)).status).toBe(401);
  });

  describe('create', () => {
    it('lets an agent create a customer: 201, email normalised, defaults applied', async () => {
      const res = await as(agent)('post', '/api/customers').send({ name: '  Dana Doe ', email: 'DANA@Example.com', company: 'Doe Co' });
      expect(res.status).toBe(201);
      expect(res.body.data).toMatchObject({ name: 'Dana Doe', email: 'dana@example.com', company: 'Doe Co', phone: '', notes: '', isActive: true });
      expect(Customer.prototype.save).toHaveBeenCalledTimes(1);
    });

    it('lets an admin create a customer too', async () => {
      expect((await as(admin)('post', '/api/customers').send({ name: 'A', email: 'a@a.com' })).status).toBe(201);
    });

    it('returns 400 listing every invalid field, and saves nothing', async () => {
      const res = await as(agent)('post', '/api/customers').send({ email: 'nope', phone: 'x'.repeat(31), isActive: 'yes' });
      expect(res.status).toBe(400);
      expect(res.body.details.map((d) => d.field).sort()).toEqual(['email', 'isActive', 'name', 'phone']);
      expect(Customer.prototype.save).not.toHaveBeenCalled();
    });

    it('returns 409 for a duplicate email (unique index)', async () => {
      Customer.prototype.save.mockRejectedValue(Object.assign(new Error('E11000 duplicate key'), { code: 11000, keyValue: { email: 'dup@acme.com' } }));
      const res = await as(agent)('post', '/api/customers').send({ name: 'Dup', email: 'dup@acme.com' });
      expect(res.status).toBe(409);
      expect(res.body.message).toBe('Duplicate value for: email');
    });
  });

  describe('list', () => {
    let q;
    let findSpy;
    beforeEach(() => {
      findSpy = jest.spyOn(Customer, 'find').mockImplementation(() => (q = query([makeCustomer(), makeCustomer({ name: 'Zed', email: 'z@z.com' })])));
      jest.spyOn(Customer, 'countDocuments').mockResolvedValue(2);
    });

    it('lists customers A-Z by default with pagination', async () => {
      const res = await as(agent)('get', '/api/customers');
      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(2);
      expect(res.body.pagination).toEqual({ page: 1, limit: 20, total: 2, totalPages: 1, hasNext: false, hasPrev: false });
      expect(findSpy).toHaveBeenCalledWith({});
      expect(q.calls.sort[0][0]).toEqual({ name: 1, _id: 1 });
    });

    it('searches name, email and company, filters by active state, sorts and pages', async () => {
      await as(agent)('get', '/api/customers?search=ACME&isActive=false&sort=-createdAt&page=2&limit=5');
      const filter = findSpy.mock.calls[0][0];
      expect(filter.isActive).toBe(false);
      expect(filter.$or.map((c) => Object.keys(c)[0])).toEqual(['name', 'email', 'company']);
      expect(filter.$or[2].company.test('acme corp')).toBe(true);
      expect(q.calls.sort[0][0]).toEqual({ createdAt: -1, _id: -1 });
      expect(q.calls.skip[0][0]).toBe(5);
      expect(Customer.countDocuments).toHaveBeenCalledWith(filter);
    });

    it('escapes regex characters in search', async () => {
      await as(agent)('get', '/api/customers?search=a.*');
      expect(findSpy.mock.calls[0][0].$or[0].name.test('anything')).toBe(false);
    });

    it.each([['?isActive=maybe'], ['?sort=password'], ['?limit=500'], ['?search=a&search=b']])('returns 400 for %s', async (qs) => {
      expect((await as(agent)('get', `/api/customers${qs}`)).status).toBe(400);
      expect(findSpy).not.toHaveBeenCalled();
    });
  });

  describe('get one, with a ticket summary computed by the database', () => {
    it('returns the customer with ticket counts per status and the number overdue', async () => {
      const c = makeCustomer();
      Ticket.aggregate.mockResolvedValue([{ _id: 'open', count: 2 }, { _id: 'closed', count: 1 }]);
      Ticket.countDocuments.mockResolvedValue(1);

      const res = await as(agent)('get', `/api/customers/${c.id}`);

      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({ id: c.id, email: 'buyer@acme.com' });
      expect(res.body.data.tickets).toEqual({ total: 3, byStatus: { open: 2, in_progress: 0, resolved: 0, closed: 1 }, overdue: 1 });

      // aggregate() does not cast strings, so the customer id must be a real ObjectId.
      const [{ $match }] = Ticket.aggregate.mock.calls[0][0];
      expect($match.customer).toBeInstanceOf(mongoose.Types.ObjectId);
      expect(String($match.customer)).toBe(c.id);
      const countFilter = Ticket.countDocuments.mock.calls[0][0];
      expect(String(countFilter.customer)).toBe(c.id);
      expect(countFilter.$or).toHaveLength(2); // the overdue query
    });

    it('shows zero everywhere for a customer with no tickets', async () => {
      const c = makeCustomer();
      const res = await as(agent)('get', `/api/customers/${c.id}`);
      expect(res.body.data.tickets).toEqual({ total: 0, byStatus: { open: 0, in_progress: 0, resolved: 0, closed: 0 }, overdue: 0 });
    });

    it('returns 404 for an unknown customer and 400 for a malformed id', async () => {
      expect((await as(agent)('get', `/api/customers/${MISSING_ID}`)).status).toBe(404);
      expect((await as(agent)('get', '/api/customers/abc')).status).toBe(400);
    });
  });

  describe('update', () => {
    it('lets an agent edit details', async () => {
      const c = makeCustomer();
      const res = await as(agent)('patch', `/api/customers/${c.id}`).send({ phone: '555-0100', company: 'Acme Intl', email: 'NEW@acme.com' });
      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({ phone: '555-0100', company: 'Acme Intl', email: 'new@acme.com' });
      expect(Customer.prototype.save).toHaveBeenCalledTimes(1);
    });

    it('can deactivate and clear optional fields', async () => {
      const c = makeCustomer({ notes: 'VIP' });
      const res = await as(admin)('patch', `/api/customers/${c.id}`).send({ isActive: false, notes: '' });
      expect(res.body.data).toMatchObject({ isActive: false, notes: '' });
    });

    it('ignores fields that are not editable', async () => {
      const c = makeCustomer();
      const res = await as(agent)('patch', `/api/customers/${c.id}`).send({ phone: '1', id: MISSING_ID, createdAt: '2000-01-01' });
      expect(res.body.data.id).toBe(c.id);
    });

    it.each([[{}], [{ email: 'bad' }], [{ name: '' }], [{ isActive: 'no' }]])('returns 400 for %j', async (body) => {
      const c = makeCustomer();
      expect((await as(agent)('patch', `/api/customers/${c.id}`).send(body)).status).toBe(400);
      expect(Customer.prototype.save).not.toHaveBeenCalled();
    });

    it('returns 409 when the new email belongs to someone else, and 404 for an unknown customer', async () => {
      const c = makeCustomer();
      Customer.prototype.save.mockRejectedValue(Object.assign(new Error('E11000'), { code: 11000, keyValue: { email: 'x' } }));
      expect((await as(agent)('patch', `/api/customers/${c.id}`).send({ email: 'taken@acme.com' })).status).toBe(409);
      expect((await as(agent)('patch', `/api/customers/${MISSING_ID}`).send({ phone: '1' })).status).toBe(404);
    });
  });

  describe('delete (admin only)', () => {
    beforeEach(() => {
      jest.spyOn(Customer.prototype, 'deleteOne').mockResolvedValue({});
      jest.spyOn(Ticket, 'exists').mockResolvedValue(null);
    });

    it('lets an admin delete a customer who has no tickets: 204', async () => {
      const c = makeCustomer();
      const res = await as(admin)('delete', `/api/customers/${c.id}`);
      expect(res.status).toBe(204);
      expect(Ticket.exists).toHaveBeenCalledWith({ customer: c._id });
      expect(Customer.prototype.deleteOne).toHaveBeenCalledTimes(1);
    });

    it('refuses with 409 when the customer has tickets, and tells the admin to deactivate instead', async () => {
      const c = makeCustomer();
      Ticket.exists.mockResolvedValue({ _id: MISSING_ID });
      const res = await as(admin)('delete', `/api/customers/${c.id}`);
      expect(res.status).toBe(409);
      expect(res.body.message).toMatch(/Deactivate them instead/);
      expect(Customer.prototype.deleteOne).not.toHaveBeenCalled();
    });

    it('forbids agents (403) before touching anything', async () => {
      const c = makeCustomer();
      const res = await as(agent)('delete', `/api/customers/${c.id}`);
      expect(res.status).toBe(403);
      expect(Ticket.exists).not.toHaveBeenCalled();
      expect(Customer.prototype.deleteOne).not.toHaveBeenCalled();
    });

    it('returns 404 for an unknown customer', async () => {
      expect((await as(admin)('delete', `/api/customers/${MISSING_ID}`)).status).toBe(404);
    });
  });

  describe("a customer's tickets", () => {
    it('lists only that customer\'s tickets, with the usual filters, paging and sla', async () => {
      const c = makeCustomer();
      const find = jest.spyOn(Ticket, 'find').mockImplementation(() => query([]));
      await as(agent)('get', `/api/tickets`); // sanity: the plain list is unaffected
      find.mockClear();

      const res = await as(agent)('get', `/api/customers/${c.id}/tickets?status=open&sla=overdue&page=2&limit=10`);

      expect(res.status).toBe(200);
      const filter = find.mock.calls[0][0];
      expect(filter.customer).toEqual(c._id);
      expect(filter.status).toBe('open');
      expect(filter.$and).toHaveLength(1);
      expect(res.body.pagination).toMatchObject({ page: 2, limit: 10 });
    });

    it('returns 404 for an unknown customer and 400 for bad filters', async () => {
      const c = makeCustomer();
      jest.spyOn(Ticket, 'find').mockImplementation(() => query([]));
      expect((await as(agent)('get', `/api/customers/${MISSING_ID}/tickets`)).status).toBe(404);
      expect((await as(agent)('get', `/api/customers/${c.id}/tickets?sla=late`)).status).toBe(400);
    });
  });

  describe('creating a ticket for a customer', () => {
    const create = (body, user = agent) => request(app).post('/api/tickets').set('Authorization', bearer(user)).send(body);

    it('links the customer and copies their details into the ticket as a snapshot', async () => {
      const c = makeCustomer({ name: 'Acme Buyer', email: 'buyer@acme.com' });
      const res = await create({ title: 'Order missing', description: 'Never arrived.', customerId: c.id, priority: 'high' });

      expect(res.status).toBe(201);
      expect(res.body.data.customer).toBe(c.id);
      expect(res.body.data.requester).toEqual({ name: 'Acme Buyer', email: 'buyer@acme.com' });
      expect(activityCreate.mock.calls[0][0].details).toMatchObject({ customerId: c.id });
      expect(hoursBetween(res.body.data.createdAt, res.body.data.resolutionDueAt)).toBe(24); // priority SLA still applies
    });

    it('ignores a requester sent alongside customerId (the customer record wins)', async () => {
      const c = makeCustomer();
      const res = await create({ title: 'Order missing', description: 'x', customerId: c.id, requester: { name: 'Someone Else', email: 'else@x.com' } });
      expect(res.body.data.requester.email).toBe('buyer@acme.com');
    });

    it('refuses an unknown customer (404) or a deactivated one (400) without using up a ticket number', async () => {
      const gone = makeCustomer({ isActive: false });
      expect((await create({ title: 'Some title', description: 'x', customerId: MISSING_ID })).status).toBe(404);
      const res = await create({ title: 'Some title', description: 'x', customerId: gone.id });
      expect(res.status).toBe(400);
      expect(res.body.message).toBe('Cannot create a ticket for a deactivated customer');
      expect(Counter.findOneAndUpdate).not.toHaveBeenCalled();
      expect(Ticket.prototype.save).not.toHaveBeenCalled();
    });

    it('rejects a malformed customerId, and still requires a requester when there is no customer', async () => {
      const bad = await create({ title: 'Some title', description: 'x', customerId: 'abc' });
      expect(bad.status).toBe(400);
      expect(bad.body.details[0].field).toBe('customerId');
      const none = await create({ title: 'Some title', description: 'x' });
      expect(none.status).toBe(400);
      expect(none.body.details[0].field).toBe('requester');
    });
  });
});

describe('support agent management', () => {
  let saved;
  const as = (user) => (method, path) => request(app)[method](path).set('Authorization', bearer(user));
  const asId = (u) => new mongoose.Types.ObjectId(u.id);

  beforeEach(() => {
    saved = [];
    jest.spyOn(User.prototype, 'save').mockImplementation(function save() { saved.push(this); return Promise.resolve(this); });
    // The agent controller only ever looks users up by { _id, role: 'agent' }.
    User.findOne.mockImplementation((q) => Promise.resolve(users.find((u) => u.id === String(q._id) && u.role === q.role) || null));
  });

  it.each([
    ['get', '/api/agents'],
    ['post', '/api/agents'],
    ['get', `/api/agents/${MISSING_ID}`],
    ['patch', `/api/agents/${MISSING_ID}`],
  ])('%s %s returns 401 without a token', async (method, path) => {
    expect((await request(app)[method](path)).status).toBe(401);
  });

  describe('permissions: agents can look, only admins can change', () => {
    beforeEach(() => {
      jest.spyOn(User, 'find').mockImplementation(() => query([agent, otherAgent]));
      jest.spyOn(User, 'countDocuments').mockResolvedValue(2);
    });

    it('lets an agent list and view agents', async () => {
      expect((await as(agent)('get', '/api/agents')).status).toBe(200);
      expect((await as(agent)('get', `/api/agents/${otherAgent.id}`)).status).toBe(200);
    });

    it('forbids an agent from creating one (403)', async () => {
      const res = await as(agent)('post', '/api/agents').send({ name: 'Eve', email: 'eve@example.com', password: 'Passw0rd!x' });
      expect(res.status).toBe(403);
      expect(res.body.message).toBe('You do not have permission to perform this action');
      expect(User.prototype.save).not.toHaveBeenCalled();
    });

    it('forbids an agent from editing, deactivating or resetting the password of any agent, including themselves (403)', async () => {
      for (const target of [agent, otherAgent]) {
        for (const body of [{ name: 'Hacked' }, { isActive: false }, { password: 'Hacked-pass-1' }]) {
          expect((await as(agent)('patch', `/api/agents/${target.id}`).send(body)).status).toBe(403);
        }
      }
      expect(User.prototype.save).not.toHaveBeenCalled();
      expect(agent.name).toBe('Alex Agent');
    });
  });

  describe('list', () => {
    it('returns only agents, each with open/overdue workload from one aggregation', async () => {
      const findSpy = jest.spyOn(User, 'find').mockImplementation(() => query([agent, otherAgent]));
      jest.spyOn(User, 'countDocuments').mockResolvedValue(2);
      Ticket.aggregate.mockResolvedValue([{ _id: asId(agent), open: 3, overdue: 1 }]);

      const res = await as(admin)('get', '/api/agents');

      expect(res.status).toBe(200);
      expect(res.body.data[0]).toMatchObject({ id: agent.id, name: 'Alex Agent', email: 'agent@example.com', role: 'agent', isActive: true, workload: { open: 3, overdue: 1 } });
      expect(res.body.data[1]).toMatchObject({ id: otherAgent.id, workload: { open: 0, overdue: 0 } }); // no tickets: no row, zero workload
      expect(JSON.stringify(res.body)).not.toMatch(/\$2[aby]\$|"password"/);
      expect(res.body.pagination).toMatchObject({ total: 2, page: 1 });

      expect(findSpy.mock.calls[0][0]).toEqual({ role: 'agent' }); // admins are not in this list
      expect(Ticket.aggregate).toHaveBeenCalledTimes(1);
      const [{ $match }] = Ticket.aggregate.mock.calls[0][0];
      expect($match.assignee.$in.map(String)).toEqual([agent.id, otherAgent.id]); // ObjectIds, only this page's agents
      expect($match.assignee.$in[0]).toBeInstanceOf(mongoose.Types.ObjectId);
    });

    it('searches and filters by active state', async () => {
      const findSpy = jest.spyOn(User, 'find').mockImplementation(() => query([]));
      jest.spyOn(User, 'countDocuments').mockResolvedValue(0);
      await as(admin)('get', '/api/agents?search=ali.ce&isActive=true');
      const filter = findSpy.mock.calls[0][0];
      expect(filter).toMatchObject({ role: 'agent', isActive: true });
      expect(filter.$or[0].name.test('Alice')).toBe(false); // the dot is escaped, not a wildcard
      expect(filter.$or[0].name.test('Ali.ce')).toBe(true);
    });

    it('skips the workload query when the page is empty, and rejects bad parameters', async () => {
      jest.spyOn(User, 'find').mockImplementation(() => query([]));
      jest.spyOn(User, 'countDocuments').mockResolvedValue(0);
      const res = await as(admin)('get', '/api/agents');
      expect(res.body.data).toEqual([]);
      expect(Ticket.aggregate).not.toHaveBeenCalled();
      expect((await as(admin)('get', '/api/agents?isActive=perhaps')).status).toBe(400);
      expect((await as(admin)('get', '/api/agents?page=0')).status).toBe(400);
    });
  });

  describe('get one', () => {
    it('returns the agent with workload', async () => {
      Ticket.aggregate.mockResolvedValue([{ _id: asId(agent), open: 2, overdue: 2 }]);
      const res = await as(otherAgent)('get', `/api/agents/${agent.id}`);
      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({ id: agent.id, workload: { open: 2, overdue: 2 } });
    });

    it('does not expose admins through this endpoint (404), nor unknown ids; malformed ids are 400', async () => {
      expect((await as(admin)('get', `/api/agents/${admin.id}`)).status).toBe(404);
      expect((await as(admin)('get', `/api/agents/${MISSING_ID}`)).status).toBe(404);
      expect((await as(admin)('get', '/api/agents/nope')).status).toBe(400);
    });
  });

  describe('create (admin)', () => {
    const body = { name: '  Eve Newhire ', email: 'EVE@Example.com', password: 'Passw0rd!x' };

    it('creates an agent: 201, normalised, no password in the response', async () => {
      const res = await as(admin)('post', '/api/agents').send(body);
      expect(res.status).toBe(201);
      expect(res.body.data).toMatchObject({ name: 'Eve Newhire', email: 'eve@example.com', role: 'agent', isActive: true, workload: { open: 0, overdue: 0 } });
      expect(JSON.stringify(res.body)).not.toMatch(/Passw0rd|password/);
      expect(saved).toHaveLength(1);
    });

    it('always creates an agent, whatever role the client asks for', async () => {
      const res = await as(admin)('post', '/api/agents').send({ ...body, role: 'admin' });
      expect(res.body.data.role).toBe('agent');
      expect(saved[0].role).toBe('agent');
    });

    it('stores the password through the model, which hashes it on save', async () => {
      await as(admin)('post', '/api/agents').send(body);
      expect(saved[0].password).toBe('Passw0rd!x'); // save() is stubbed here, so this is the pre-hash value...
      expect(saved[0].isModified('password')).toBe(true); // ...and it is flagged for the model's pre-save hash
    });

    it.each([
      [{}, ['email', 'name', 'password']],
      [{ ...body, password: 'short' }, ['password']],
      [{ ...body, password: 'x'.repeat(73) }, ['password']],
      [{ ...body, password: 12345678 }, ['password']],
      [{ ...body, email: 'nope' }, ['email']],
    ])('returns 400 for %j', async (payload, fields) => {
      const res = await as(admin)('post', '/api/agents').send(payload);
      expect(res.status).toBe(400);
      expect(res.body.details.map((d) => d.field).sort()).toEqual(fields);
      expect(saved).toHaveLength(0);
    });

    it('returns 409 for an email that is already taken', async () => {
      User.prototype.save.mockRejectedValue(Object.assign(new Error('E11000'), { code: 11000, keyValue: { email: 'eve@example.com' } }));
      const res = await as(admin)('post', '/api/agents').send(body);
      expect(res.status).toBe(409);
    });
  });

  describe('update (admin)', () => {
    it('renames an agent and changes their email', async () => {
      const res = await as(admin)('patch', `/api/agents/${agent.id}`).send({ name: 'Alexandra Agent', email: 'ALEX@example.com' });
      expect(res.status).toBe(200);
      expect(res.body.data).toMatchObject({ name: 'Alexandra Agent', email: 'alex@example.com' });
      expect(res.body.meta).toEqual({ releasedTickets: 0 });
    });

    it('resets a password without ever returning it', async () => {
      const res = await as(admin)('patch', `/api/agents/${agent.id}`).send({ password: 'Brand-new-pass-1' });
      expect(res.status).toBe(200);
      expect(agent.isModified('password')).toBe(true);
      expect(JSON.stringify(res.body)).not.toMatch(/Brand-new|password/);
    });

    it('never changes the role, and cannot edit admins or unknown agents', async () => {
      await as(admin)('patch', `/api/agents/${agent.id}`).send({ name: 'Still Agent', role: 'admin' });
      expect(agent.role).toBe('agent');
      expect((await as(admin)('patch', `/api/agents/${admin.id}`).send({ isActive: false })).status).toBe(404); // an admin cannot lock themselves out
      expect((await as(admin)('patch', `/api/agents/${MISSING_ID}`).send({ name: 'Nobody' })).status).toBe(404);
      expect((await as(admin)('patch', '/api/agents/x').send({ name: 'Nobody' })).status).toBe(400);
    });

    it.each([[{}], [{ email: 'bad' }], [{ password: 'short' }], [{ isActive: 'false' }]])('returns 400 for %j', async (payload) => {
      expect((await as(admin)('patch', `/api/agents/${agent.id}`).send(payload)).status).toBe(400);
      expect(saved).toHaveLength(0);
    });
  });

  describe('deactivating an agent releases their open tickets', () => {
    let updateMany;
    let insertMany;
    let held;

    beforeEach(() => {
      held = [{ _id: new mongoose.Types.ObjectId() }, { _id: new mongoose.Types.ObjectId() }];
      jest.spyOn(Ticket, 'find').mockImplementation(() => query(held));
      updateMany = jest.spyOn(Ticket, 'updateMany').mockResolvedValue({ modifiedCount: 2 });
      insertMany = jest.spyOn(Activity, 'insertMany').mockResolvedValue([]);
    });

    it('unassigns every OPEN ticket they hold, and writes a history entry for each', async () => {
      const res = await as(admin)('patch', `/api/agents/${agent.id}`).send({ isActive: false });

      expect(res.status).toBe(200);
      expect(res.body.data.isActive).toBe(false);
      expect(res.body.meta).toEqual({ releasedTickets: 2 });
      expect(agent.isActive).toBe(false);

      // Only open work is released; resolved and closed tickets keep their assignee as a record.
      expect(Ticket.find).toHaveBeenCalledWith({ assignee: agent._id, status: { $in: ['open', 'in_progress'] } });
      expect(updateMany).toHaveBeenCalledWith({ _id: { $in: held.map((t) => t._id) }, assignee: agent._id }, { $set: { assignee: null } });
      expect(insertMany).toHaveBeenCalledTimes(1);
      const rows = insertMany.mock.calls[0][0];
      expect(rows).toHaveLength(2);
      expect(rows[0]).toEqual({
        ticket: held[0]._id,
        actor: admin._id,
        type: 'unassigned',
        details: { from: agent.id, fromName: 'Alex Agent', reason: 'agent_deactivated' },
      });
    });

    it('saves the agent before releasing tickets', async () => {
      const order = [];
      User.prototype.save.mockImplementation(function save() { order.push('save'); return Promise.resolve(this); });
      updateMany.mockImplementation(async () => { order.push('release'); return {}; });
      await as(admin)('patch', `/api/agents/${agent.id}`).send({ isActive: false });
      expect(order).toEqual(['save', 'release']);
    });

    it('does nothing extra when the agent holds no open tickets', async () => {
      held.length = 0;
      const res = await as(admin)('patch', `/api/agents/${agent.id}`).send({ isActive: false });
      expect(res.body.meta).toEqual({ releasedTickets: 0 });
      expect(updateMany).not.toHaveBeenCalled();
      expect(insertMany).not.toHaveBeenCalled();
    });

    it('does not release anything for an edit that is not a deactivation', async () => {
      await as(admin)('patch', `/api/agents/${agent.id}`).send({ name: 'Renamed' });
      await as(admin)('patch', `/api/agents/${inactiveAgent.id}`).send({ isActive: false }); // already inactive
      await as(admin)('patch', `/api/agents/${inactiveAgent.id}`).send({ isActive: true }); // reactivation
      expect(Ticket.find).not.toHaveBeenCalled();
      expect(updateMany).not.toHaveBeenCalled();
    });

    it('a deactivated agent\'s existing login stops working at once', async () => {
      const header = bearer(agent);
      await as(admin)('patch', `/api/agents/${agent.id}`).send({ isActive: false });
      jest.spyOn(User, 'find').mockImplementation(() => query([]));
      jest.spyOn(User, 'countDocuments').mockResolvedValue(0);
      const res = await request(app).get('/api/agents').set('Authorization', header);
      expect(res.status).toBe(401);
    });

    it('a deactivated agent cannot be assigned new tickets', async () => {
      const t = seedTicket();
      const res = await as(admin)('put', `/api/tickets/${t.id}/assignee`).send({ assigneeId: inactiveAgent.id });
      expect(res.status).toBe(400);
    });
  });
});
