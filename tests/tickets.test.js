const request = require('supertest');
const app = require('../src/app');
const Ticket = require('../src/models/Ticket');
const Message = require('../src/models/Message');
const Activity = require('../src/models/Activity');
const Counter = require('../src/models/Counter');
const { makeUser, mockUserStore, bearer, query, makeTicket } = require('./helpers');

const MISSING_ID = 'f'.repeat(24);

let admin;
let agent;
let otherAgent;
let inactiveAgent;
let tickets;
let activityCreate;

const types = () => activityCreate.mock.calls.map(([row]) => row.type);

beforeEach(() => {
  admin = makeUser({ name: 'Ada Admin', email: 'admin@example.com', role: 'admin' });
  agent = makeUser({ name: 'Alex Agent', email: 'agent@example.com', role: 'agent' });
  otherAgent = makeUser({ name: 'Olive Agent', email: 'olive@example.com', role: 'agent' });
  inactiveAgent = makeUser({ name: 'Gone Agent', email: 'gone@example.com', role: 'agent', isActive: false });
  // In production users are loaded without their password hash (select: false). Mirror that here so the
  // "no hash in responses" assertions test what the API really returns.
  [admin, agent, otherAgent, inactiveAgent].forEach((u) => { u.password = undefined; });
  mockUserStore([admin, agent, otherAgent, inactiveAgent]);

  tickets = [];
  jest.spyOn(Ticket, 'findById').mockImplementation((id) => query(tickets.find((t) => t.id === id) || null));
  jest.spyOn(Ticket.prototype, 'save').mockImplementation(function save() { return Promise.resolve(this); });
  jest.spyOn(Message.prototype, 'save').mockImplementation(function save() { return Promise.resolve(this); });
  jest.spyOn(Ticket, 'updateOne').mockResolvedValue({ modifiedCount: 1 }); // records the first response (Phase 4)
  activityCreate = jest.spyOn(Activity, 'create').mockResolvedValue({});
  jest.spyOn(Counter, 'findOneAndUpdate').mockResolvedValue({ seq: 7 });
});

afterEach(() => jest.restoreAllMocks());

const seedTicket = (overrides = {}) => {
  const t = makeTicket({ createdBy: admin, ...overrides });
  tickets.push(t);
  return t;
};

describe('authentication on ticket routes', () => {
  it.each([
    ['get', '/api/tickets'],
    ['post', '/api/tickets'],
    ['get', `/api/tickets/${MISSING_ID}`],
    ['patch', `/api/tickets/${MISSING_ID}`],
    ['delete', `/api/tickets/${MISSING_ID}`],
    ['put', `/api/tickets/${MISSING_ID}/assignee`],
    ['get', `/api/tickets/${MISSING_ID}/messages`],
    ['post', `/api/tickets/${MISSING_ID}/messages`],
    ['get', `/api/tickets/${MISSING_ID}/activity`],
  ])('%s %s returns 401 without a token', async (method, path) => {
    const res = await request(app)[method](path);
    expect(res.status).toBe(401);
    expect(res.body.message).toBe('Authentication required');
  });
});

describe('POST /api/tickets', () => {
  const valid = {
    title: 'VPN keeps disconnecting',
    description: 'Drops every ten minutes since Monday.',
    requester: { name: 'Riley Remote', email: 'Riley@Remote.com' },
  };

  it('creates a ticket as an agent: 201, next sequence number, defaults, creator, history entry', async () => {
    const res = await request(app).post('/api/tickets').set('Authorization', bearer(agent)).send(valid);

    expect(res.status).toBe(201);
    expect(res.body.status).toBe('success');
    expect(res.body.data).toMatchObject({
      ticketNumber: 7,
      reference: 'TKT-7',
      title: 'VPN keeps disconnecting',
      status: 'open',
      priority: 'medium',
      assignee: null,
      resolvedAt: null,
      closedAt: null,
      requester: { name: 'Riley Remote', email: 'riley@remote.com' },
      createdBy: { id: agent.id, name: 'Alex Agent' },
    });
    expect(res.body.data.id).toMatch(/^[a-f0-9]{24}$/);
    expect(JSON.stringify(res.body)).not.toMatch(/\$2[aby]\$|"password"/);
    expect(Ticket.prototype.save).toHaveBeenCalledTimes(1);
    expect(activityCreate).toHaveBeenCalledWith({
      ticket: res.body.data.id,
      actor: agent.id,
      type: 'ticket_created',
      details: { ticketNumber: 7, status: 'open', priority: 'medium' },
    });
  });

  it('lets an admin create a ticket with an explicit priority', async () => {
    const res = await request(app).post('/api/tickets').set('Authorization', bearer(admin)).send({ ...valid, priority: 'urgent' });
    expect(res.status).toBe(201);
    expect(res.body.data.priority).toBe('urgent');
  });

  it('ignores fields clients are not allowed to set', async () => {
    const res = await request(app)
      .post('/api/tickets')
      .set('Authorization', bearer(agent))
      .send({ ...valid, ticketNumber: 1, assignee: otherAgent.id, createdBy: admin.id, resolvedAt: '2020-01-01' });
    expect(res.status).toBe(201);
    expect(res.body.data.ticketNumber).toBe(7);
    expect(res.body.data.assignee).toBeNull();
    expect(res.body.data.createdBy.id).toBe(agent.id);
    expect(res.body.data.resolvedAt).toBeNull();
  });

  it('returns 400 with per-field details for an invalid body, and saves nothing', async () => {
    const res = await request(app)
      .post('/api/tickets')
      .set('Authorization', bearer(agent))
      .send({ title: 'x', priority: 'asap', requester: { name: 'A', email: 'nope' } });

    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Validation failed');
    expect(res.body.details.map((d) => d.field).sort()).toEqual(['description', 'priority', 'requester.email', 'title']);
    expect(Ticket.prototype.save).not.toHaveBeenCalled();
    expect(Counter.findOneAndUpdate).not.toHaveBeenCalled(); // no ticket number is burned on a bad request
    expect(activityCreate).not.toHaveBeenCalled();
  });

  it('returns 400 for an empty body', async () => {
    const res = await request(app).post('/api/tickets').set('Authorization', bearer(agent)).send({});
    expect(res.status).toBe(400);
  });

  it('creating a ticket already marked resolved stamps resolvedAt', async () => {
    const res = await request(app).post('/api/tickets').set('Authorization', bearer(agent)).send({ ...valid, status: 'resolved' });
    expect(res.status).toBe(201);
    expect(res.body.data.resolvedAt).not.toBeNull();
  });
});

describe('GET /api/tickets (list, search, filter, pagination)', () => {
  let findSpy;
  let lastQuery;
  let rows;

  beforeEach(() => {
    rows = [
      makeTicket({ ticketNumber: 2, title: 'Second', createdBy: admin, assignee: agent }),
      makeTicket({ ticketNumber: 1, title: 'First', createdBy: admin }),
    ];
    findSpy = jest.spyOn(Ticket, 'find').mockImplementation(() => (lastQuery = query(rows)));
    jest.spyOn(Ticket, 'countDocuments').mockResolvedValue(2);
  });

  const list = (qs = '', user = agent) => request(app).get(`/api/tickets${qs}`).set('Authorization', bearer(user));

  it('returns tickets with populated users and pagination metadata (defaults: page 1, 20 per page, newest first)', async () => {
    const res = await list();

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('success');
    expect(res.body.data).toHaveLength(2);
    expect(res.body.data[0]).toMatchObject({ ticketNumber: 2, reference: 'TKT-2', assignee: { id: agent.id, name: 'Alex Agent' } });
    expect(res.body.data[1].assignee).toBeNull();
    expect(res.body.pagination).toEqual({ page: 1, limit: 20, total: 2, totalPages: 1, hasNext: false, hasPrev: false });

    expect(findSpy).toHaveBeenCalledWith({});
    expect(lastQuery.calls.sort[0][0]).toEqual({ createdAt: -1, _id: -1 });
    expect(lastQuery.calls.skip[0][0]).toBe(0);
    expect(lastQuery.calls.limit[0][0]).toBe(20);
    expect(lastQuery.calls.populate.map(([path]) => path)).toEqual(['assignee', 'createdBy']);
  });

  it('applies page and limit', async () => {
    Ticket.countDocuments.mockResolvedValue(45);
    const res = await list('?page=3&limit=10');
    expect(lastQuery.calls.skip[0][0]).toBe(20);
    expect(lastQuery.calls.limit[0][0]).toBe(10);
    expect(res.body.pagination).toEqual({ page: 3, limit: 10, total: 45, totalPages: 5, hasNext: true, hasPrev: true });
  });

  it('returns an empty page (not an error) beyond the last page', async () => {
    rows = [];
    Ticket.countDocuments.mockResolvedValue(2);
    const res = await list('?page=9&limit=10');
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([]);
    expect(res.body.pagination).toMatchObject({ page: 9, total: 2, hasNext: false, hasPrev: true });
  });

  it('counts with the same filter it searches with', async () => {
    await list('?status=open&priority=high');
    expect(Ticket.countDocuments).toHaveBeenCalledWith({ status: 'open', priority: 'high' });
  });

  it('filters by status, priority and assignee', async () => {
    await list('?status=open,in_progress&priority=urgent&assignee=unassigned');
    expect(findSpy).toHaveBeenCalledWith({ status: { $in: ['open', 'in_progress'] }, priority: 'urgent', assignee: null });
  });

  it('resolves assignee=me to the logged-in user', async () => {
    await list('?assignee=me', otherAgent);
    expect(findSpy).toHaveBeenCalledWith({ assignee: otherAgent.id });
  });

  it('searches text and ticket numbers', async () => {
    await list('?search=TKT-42');
    const filter = findSpy.mock.calls[0][0];
    expect(filter.$or).toContainEqual({ ticketNumber: 42 });
    expect(filter.$or[0].title.test('tkt-42 broken')).toBe(true);
  });

  it('sorts as requested', async () => {
    await list('?sort=-ticketNumber');
    expect(lastQuery.calls.sort[0][0]).toEqual({ ticketNumber: -1, _id: -1 });
  });

  it('lets admins and agents list tickets', async () => {
    expect((await list('', admin)).status).toBe(200);
    expect((await list('', agent)).status).toBe(200);
  });

  it.each([
    ['?page=0', /page must be/],
    ['?limit=1000', /limit must be at most 100/],
    ['?status=bogus', /status must be one or more of/],
    ['?priority=bogus', /priority must be one or more of/],
    ['?assignee=nobody', /assignee must be/],
    ['?sort=password', /sort must be one of/],
    ['?createdFrom=soon', /createdFrom must be a valid/],
    ['?search=a&search=b', /search must be a string/], // repeated parameter => array
    ['?status=open&status=closed', /comma-separated string/],
  ])('returns 400 for %s without querying the database', async (qs, message) => {
    const res = await list(qs);
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(message);
    expect(findSpy).not.toHaveBeenCalled();
  });

  it('cannot be injected with MongoDB operators through the query string (bracket syntax is inert)', async () => {
    const res = await list('?search[$ne]=x&status[$ne]=open&assignee[$ne]=');
    expect(res.status).toBe(200);
    expect(findSpy).toHaveBeenCalledWith({}); // none of the operator-style keys reached the filter
  });
});

describe('GET /api/tickets/:id', () => {
  it('returns one ticket with its assignee and creator', async () => {
    const t = seedTicket({ assignee: agent });
    const res = await request(app).get(`/api/tickets/${t.id}`).set('Authorization', bearer(otherAgent));
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ id: t.id, title: 'Printer is on fire', assignee: { id: agent.id }, createdBy: { id: admin.id } });
  });

  it('returns 404 for a well-formed id that does not exist', async () => {
    const res = await request(app).get(`/api/tickets/${MISSING_ID}`).set('Authorization', bearer(agent));
    expect(res.status).toBe(404);
    expect(res.body.message).toBe('Ticket not found');
  });

  it('returns 400 for a malformed id', async () => {
    const res = await request(app).get('/api/tickets/not-an-id').set('Authorization', bearer(agent));
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Invalid ticket id');
    expect(Ticket.findById).not.toHaveBeenCalled();
  });
});

describe('PATCH /api/tickets/:id', () => {
  const patch = (t, body, user = agent) => request(app).patch(`/api/tickets/${t.id}`).set('Authorization', bearer(user)).send(body);

  it('changes status, stamps resolvedAt, and records a status_changed entry', async () => {
    const t = seedTicket();
    const res = await patch(t, { status: 'resolved' });

    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('resolved');
    expect(res.body.data.resolvedAt).not.toBeNull();
    expect(res.body.data.closedAt).toBeNull();
    expect(Ticket.prototype.save).toHaveBeenCalledTimes(1);
    expect(activityCreate).toHaveBeenCalledWith({
      ticket: t.id,
      actor: agent.id,
      type: 'status_changed',
      details: { from: 'open', to: 'resolved' },
    });
  });

  it('closing a ticket stamps closedAt and keeps resolvedAt; reopening clears both', async () => {
    const t = seedTicket({ status: 'resolved', resolvedAt: new Date('2026-01-01') });
    const closed = await patch(t, { status: 'closed' });
    expect(closed.body.data.closedAt).not.toBeNull();
    expect(new Date(closed.body.data.resolvedAt).toISOString()).toBe('2026-01-01T00:00:00.000Z');

    const reopened = await patch(t, { status: 'open' });
    expect(reopened.body.data).toMatchObject({ status: 'open', resolvedAt: null, closedAt: null });
  });

  it('changes priority and logs it separately', async () => {
    const t = seedTicket();
    const res = await patch(t, { priority: 'urgent' }, admin);
    expect(res.body.data.priority).toBe('urgent');
    expect(types()).toEqual(['priority_changed']);
    expect(activityCreate.mock.calls[0][0].details).toEqual({ from: 'medium', to: 'urgent' });
  });

  it('edits title, description and requester with one ticket_updated entry listing the fields', async () => {
    const t = seedTicket();
    const res = await patch(t, { title: 'New title here', description: 'New text', requester: { email: 'NEW@customer.com' } });

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      title: 'New title here',
      description: 'New text',
      requester: { name: 'Casey Customer', email: 'new@customer.com' }, // name untouched
    });
    expect(types()).toEqual(['ticket_updated']);
    expect(activityCreate.mock.calls[0][0].details).toEqual({ fields: ['title', 'description', 'requester'] });
  });

  it('records one history entry per kind of change when several change together', async () => {
    const t = seedTicket();
    await patch(t, { title: 'Renamed ticket', status: 'in_progress', priority: 'high' });
    expect(types().sort()).toEqual(['priority_changed', 'status_changed', 'ticket_updated']);
  });

  it('is a no-op when nothing actually changes: 200, no save, no history', async () => {
    const t = seedTicket({ status: 'open', priority: 'medium' });
    const res = await patch(t, { status: 'open', priority: 'medium', title: t.title });
    expect(res.status).toBe(200);
    expect(Ticket.prototype.save).not.toHaveBeenCalled();
    expect(activityCreate).not.toHaveBeenCalled();
  });

  it('does not let a client change protected fields', async () => {
    const t = seedTicket();
    const res = await patch(t, { status: 'in_progress', ticketNumber: 999, assignee: agent.id, createdBy: agent.id });
    expect(res.body.data.ticketNumber).toBe(1);
    expect(res.body.data.assignee).toBeNull();
    expect(res.body.data.createdBy.id).toBe(admin.id);
  });

  it.each([
    [{}, 'an empty body'],
    [{ status: 'done' }, 'an invalid status'],
    [{ priority: 5 }, 'a non-string priority'],
    [{ title: 'x' }, 'a too-short title'],
    [{ requester: { email: 'bad' } }, 'a bad requester email'],
  ])('returns 400 for %j (%s)', async (body) => {
    const t = seedTicket();
    const res = await patch(t, body);
    expect(res.status).toBe(400);
    expect(Ticket.prototype.save).not.toHaveBeenCalled();
  });

  it('returns 404 for an unknown ticket and 400 for a malformed id', async () => {
    expect((await request(app).patch(`/api/tickets/${MISSING_ID}`).set('Authorization', bearer(agent)).send({ status: 'closed' })).status).toBe(404);
    expect((await request(app).patch('/api/tickets/xyz').set('Authorization', bearer(agent)).send({ status: 'closed' })).status).toBe(400);
  });
});

describe('PUT /api/tickets/:id/assignee (assignment)', () => {
  const assign = (t, body, user) => request(app).put(`/api/tickets/${t.id}/assignee`).set('Authorization', bearer(user)).send(body);

  it('lets an admin assign a ticket to an agent and records who, from and to', async () => {
    const t = seedTicket();
    const res = await assign(t, { assigneeId: agent.id }, admin);

    expect(res.status).toBe(200);
    expect(res.body.data.assignee).toMatchObject({ id: agent.id, name: 'Alex Agent', role: 'agent' });
    expect(Ticket.prototype.save).toHaveBeenCalledTimes(1);
    expect(activityCreate).toHaveBeenCalledWith({
      ticket: t.id,
      actor: admin.id,
      type: 'assigned',
      details: { from: null, to: agent.id, toName: 'Alex Agent' },
    });
  });

  it('lets an admin reassign a ticket from one agent to another', async () => {
    const t = seedTicket({ assignee: agent });
    const res = await assign(t, { assigneeId: otherAgent.id }, admin);
    expect(res.body.data.assignee.id).toBe(otherAgent.id);
    expect(activityCreate.mock.calls[0][0].details).toMatchObject({ from: agent.id, to: otherAgent.id });
  });

  it('lets an admin unassign anyone', async () => {
    const t = seedTicket({ assignee: agent });
    const res = await assign(t, { assigneeId: null }, admin);
    expect(res.status).toBe(200);
    expect(res.body.data.assignee).toBeNull();
    expect(types()).toEqual(['unassigned']);
    expect(activityCreate.mock.calls[0][0].details).toMatchObject({ from: agent.id, fromName: 'Alex Agent' });
  });

  it('lets an agent assign a ticket to themselves', async () => {
    const t = seedTicket();
    const res = await assign(t, { assigneeId: agent.id }, agent);
    expect(res.status).toBe(200);
    expect(res.body.data.assignee.id).toBe(agent.id);
    expect(types()).toEqual(['assigned']);
  });

  it('lets an agent release a ticket they hold', async () => {
    const t = seedTicket({ assignee: agent });
    const res = await assign(t, { assigneeId: null }, agent);
    expect(res.status).toBe(200);
    expect(res.body.data.assignee).toBeNull();
  });

  it('forbids an agent from assigning a ticket to someone else (403)', async () => {
    const t = seedTicket();
    const res = await assign(t, { assigneeId: otherAgent.id }, agent);
    expect(res.status).toBe(403);
    expect(res.body.message).toBe('Agents can only assign tickets to themselves');
    expect(Ticket.prototype.save).not.toHaveBeenCalled();
    expect(activityCreate).not.toHaveBeenCalled();
  });

  it("forbids an agent from unassigning another agent's ticket, or stealing it (403)", async () => {
    const t = seedTicket({ assignee: otherAgent });
    expect((await assign(t, { assigneeId: null }, agent)).status).toBe(403);
    expect((await assign(t, { assigneeId: agent.id }, agent)).status).toBe(200); // self-assign IS allowed
  });

  it('refuses to assign to a deactivated user (400)', async () => {
    const t = seedTicket();
    const res = await assign(t, { assigneeId: inactiveAgent.id }, admin);
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Cannot assign a ticket to a deactivated user');
  });

  it('returns 404 when the assignee does not exist', async () => {
    const t = seedTicket();
    const res = await assign(t, { assigneeId: MISSING_ID }, admin);
    expect(res.status).toBe(404);
    expect(res.body.message).toBe('Assignee not found');
  });

  it('is a no-op when the ticket is already assigned to that user or already unassigned', async () => {
    const held = seedTicket({ assignee: agent });
    expect((await assign(held, { assigneeId: agent.id }, admin)).status).toBe(200);
    const free = seedTicket();
    expect((await assign(free, { assigneeId: null }, admin)).status).toBe(200);
    expect(Ticket.prototype.save).not.toHaveBeenCalled();
    expect(activityCreate).not.toHaveBeenCalled();
  });

  it.each([
    [undefined, 'missing assigneeId'],
    [{}, 'an empty object'],
    [{ assigneeId: 'nope' }, 'a malformed id'],
    [{ assigneeId: 123 }, 'a number'],
    [{ assigneeId: { $ne: null } }, 'an operator object'],
  ])('returns 400 for %j (%s)', async (body) => {
    const t = seedTicket();
    const req = request(app).put(`/api/tickets/${t.id}/assignee`).set('Authorization', bearer(admin));
    const res = await (body === undefined ? req : req.send(body));
    expect(res.status).toBe(400);
  });

  it('returns 404 for an unknown ticket', async () => {
    const res = await request(app).put(`/api/tickets/${MISSING_ID}/assignee`).set('Authorization', bearer(admin)).send({ assigneeId: null });
    expect(res.status).toBe(404);
  });
});

describe('DELETE /api/tickets/:id', () => {
  beforeEach(() => {
    jest.spyOn(Ticket.prototype, 'deleteOne').mockResolvedValue({});
    jest.spyOn(Message, 'deleteMany').mockResolvedValue({});
    jest.spyOn(Activity, 'deleteMany').mockResolvedValue({});
  });

  it('lets an admin delete a ticket: 204, and removes its messages and history too', async () => {
    const t = seedTicket();
    const res = await request(app).delete(`/api/tickets/${t.id}`).set('Authorization', bearer(admin));

    expect(res.status).toBe(204);
    expect(res.text).toBe('');
    expect(Ticket.prototype.deleteOne).toHaveBeenCalledTimes(1);
    expect(Message.deleteMany).toHaveBeenCalledWith({ ticket: t._id });
    expect(Activity.deleteMany).toHaveBeenCalledWith({ ticket: t._id });
  });

  it('forbids agents from deleting (403) and changes nothing', async () => {
    const t = seedTicket();
    const res = await request(app).delete(`/api/tickets/${t.id}`).set('Authorization', bearer(agent));
    expect(res.status).toBe(403);
    expect(Ticket.prototype.deleteOne).not.toHaveBeenCalled();
    expect(Message.deleteMany).not.toHaveBeenCalled();
  });

  it('returns 404 for an unknown ticket and cleans up nothing', async () => {
    const res = await request(app).delete(`/api/tickets/${MISSING_ID}`).set('Authorization', bearer(admin));
    expect(res.status).toBe(404);
    expect(Message.deleteMany).not.toHaveBeenCalled();
  });
});

describe('ticket messages', () => {
  describe('POST /api/tickets/:id/messages', () => {
    const post = (t, body, user = agent) => request(app).post(`/api/tickets/${t.id}/messages`).set('Authorization', bearer(user)).send(body);

    it('adds a public reply: 201, author populated, history entry written', async () => {
      const t = seedTicket();
      const res = await post(t, { body: '  We are looking into it.  ' });

      expect(res.status).toBe(201);
      expect(res.body.data).toMatchObject({
        body: 'We are looking into it.',
        isInternal: false,
        ticket: t.id,
        author: { id: agent.id, name: 'Alex Agent', role: 'agent' },
      });
      expect(Message.prototype.save).toHaveBeenCalledTimes(1);
      expect(activityCreate).toHaveBeenCalledWith({
        ticket: t.id,
        actor: agent.id,
        type: 'message_added',
        details: { messageId: res.body.data.id, isInternal: false },
      });
    });

    it('adds an internal note when isInternal is true', async () => {
      const t = seedTicket();
      const res = await post(t, { body: 'Customer is on the VIP plan.', isInternal: true }, admin);
      expect(res.status).toBe(201);
      expect(res.body.data.isInternal).toBe(true);
      expect(activityCreate.mock.calls[0][0].details.isInternal).toBe(true);
    });

    it('does not let the client choose the author or ticket', async () => {
      const t = seedTicket();
      const res = await post(t, { body: 'hi', author: admin.id, ticket: MISSING_ID });
      expect(res.body.data.author.id).toBe(agent.id);
      expect(res.body.data.ticket).toBe(t.id);
    });

    it('rejects a message on a closed ticket with 409', async () => {
      const t = seedTicket({ status: 'closed' });
      const res = await post(t, { body: 'hello?' });
      expect(res.status).toBe(409);
      expect(Message.prototype.save).not.toHaveBeenCalled();
      expect(activityCreate).not.toHaveBeenCalled();
    });

    it('still allows messages on resolved tickets', async () => {
      const t = seedTicket({ status: 'resolved' });
      expect((await post(t, { body: 'Following up.' })).status).toBe(201);
    });

    it.each([
      [{}, 'missing body'],
      [{ body: '   ' }, 'blank body'],
      [{ body: 42 }, 'non-string body'],
      [{ body: 'x'.repeat(5001) }, 'too-long body'],
      [{ body: 'ok', isInternal: 'yes' }, 'non-boolean isInternal'],
    ])('returns 400 for %s', async (body) => {
      const t = seedTicket();
      const res = await post(t, body);
      expect(res.status).toBe(400);
      expect(Message.prototype.save).not.toHaveBeenCalled();
    });

    it('returns 404 for an unknown ticket and 400 for a malformed id', async () => {
      expect((await request(app).post(`/api/tickets/${MISSING_ID}/messages`).set('Authorization', bearer(agent)).send({ body: 'x' })).status).toBe(404);
      expect((await request(app).post('/api/tickets/bad/messages').set('Authorization', bearer(agent)).send({ body: 'x' })).status).toBe(400);
    });
  });

  describe('GET /api/tickets/:id/messages', () => {
    it('lists messages oldest first with authors and pagination', async () => {
      const t = seedTicket();
      jest.spyOn(Ticket, 'exists').mockResolvedValue({ _id: t._id });
      const msgs = [
        new Message({ ticket: t._id, author: agent, body: 'first' }),
        new Message({ ticket: t._id, author: admin, body: 'second', isInternal: true }),
      ];
      let q;
      const find = jest.spyOn(Message, 'find').mockImplementation(() => (q = query(msgs)));
      jest.spyOn(Message, 'countDocuments').mockResolvedValue(25);

      const res = await request(app).get(`/api/tickets/${t.id}/messages?page=2&limit=10`).set('Authorization', bearer(agent));

      expect(res.status).toBe(200);
      expect(res.body.data.map((m) => m.body)).toEqual(['first', 'second']);
      expect(res.body.data[0].author).toMatchObject({ id: agent.id, name: 'Alex Agent' });
      expect(res.body.pagination).toEqual({ page: 2, limit: 10, total: 25, totalPages: 3, hasNext: true, hasPrev: true });
      expect(find).toHaveBeenCalledWith({ ticket: t.id });
      expect(q.calls.sort[0][0]).toEqual({ createdAt: 1, _id: 1 });
      expect(q.calls.skip[0][0]).toBe(10);
      expect(q.calls.populate[0][0]).toBe('author');
    });

    it('returns 404 for an unknown ticket, 400 for bad paging', async () => {
      jest.spyOn(Ticket, 'exists').mockResolvedValue(null);
      expect((await request(app).get(`/api/tickets/${MISSING_ID}/messages`).set('Authorization', bearer(agent))).status).toBe(404);
      Ticket.exists.mockResolvedValue({ _id: MISSING_ID });
      expect((await request(app).get(`/api/tickets/${MISSING_ID}/messages?limit=0`).set('Authorization', bearer(agent))).status).toBe(400);
    });
  });
});

describe('GET /api/tickets/:id/activity (history)', () => {
  it('lists history newest first with the actor of each change', async () => {
    const t = seedTicket();
    jest.spyOn(Ticket, 'exists').mockResolvedValue({ _id: t._id });
    const rows = [
      new Activity({ ticket: t._id, actor: agent, type: 'status_changed', details: { from: 'open', to: 'resolved' } }),
      new Activity({ ticket: t._id, actor: admin, type: 'ticket_created', details: { ticketNumber: 1 } }),
    ];
    let q;
    const find = jest.spyOn(Activity, 'find').mockImplementation(() => (q = query(rows)));
    jest.spyOn(Activity, 'countDocuments').mockResolvedValue(2);

    const res = await request(app).get(`/api/tickets/${t.id}/activity`).set('Authorization', bearer(otherAgent));

    expect(res.status).toBe(200);
    expect(res.body.data.map((a) => a.type)).toEqual(['status_changed', 'ticket_created']);
    expect(res.body.data[0]).toMatchObject({ actor: { id: agent.id, name: 'Alex Agent' }, details: { from: 'open', to: 'resolved' }, ticket: t.id });
    expect(res.body.pagination).toMatchObject({ page: 1, limit: 20, total: 2 });
    expect(find).toHaveBeenCalledWith({ ticket: t.id });
    expect(q.calls.sort[0][0]).toEqual({ createdAt: -1, _id: -1 });
    expect(q.calls.populate[0][0]).toBe('actor');
  });

  it('returns 404 for an unknown ticket and 400 for a malformed id', async () => {
    jest.spyOn(Ticket, 'exists').mockResolvedValue(null);
    expect((await request(app).get(`/api/tickets/${MISSING_ID}/activity`).set('Authorization', bearer(agent))).status).toBe(404);
    expect((await request(app).get('/api/tickets/nope/activity').set('Authorization', bearer(agent))).status).toBe(400);
  });
});

describe('ticket numbering', () => {
  it('increments the shared counter atomically with $inc and upsert', async () => {
    await request(app)
      .post('/api/tickets')
      .set('Authorization', bearer(agent))
      .send({ title: 'Any title', description: 'Any text', requester: { name: 'N', email: 'n@n.com' } });
    expect(Counter.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: 'ticket' },
      { $inc: { seq: 1 } },
      { upsert: true, returnDocument: 'after' }
    );
  });
});
