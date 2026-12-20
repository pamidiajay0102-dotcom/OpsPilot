const request = require('supertest');
const mongoose = require('mongoose');
const app = require('../src/app');
const User = require('../src/models/User');
const Ticket = require('../src/models/Ticket');
const ResponseTemplate = require('../src/models/ResponseTemplate');
const { PLACEHOLDERS, renderTemplate, buildContext } = require('../src/services/templateService');
const { makeUser, mockUserStore, bearer, query, makeTicket } = require('./helpers');
const { conforms } = require('./fakeDb');
const contracts = require('./contracts');

const MISSING_ID = 'f'.repeat(24);

let admin;
let alex; // an agent who authors templates
let bea; // another agent
let store;
let saved;

// What a populated read returns for the author: only these fields.
const asAuthor = (u) => User.hydrate({ _id: u._id, name: u.name, email: u.email, role: u.role }, { name: 1, email: 1, role: 1 });

function makeTemplate(over = {}) {
  const t = new ResponseTemplate({ name: 'Refund approved', body: 'Hi {{customer_name}}, your refund is on its way.', category: 'billing', createdBy: asAuthor(alex), ...over });
  t.createdAt = new Date('2026-05-01T10:00:00Z'); // saved documents always have these
  t.updatedAt = new Date('2026-05-02T10:00:00Z');
  store.push(t);
  return t;
}

const as = (user) => (method, path) => request(app)[method](path).set('Authorization', bearer(user));

beforeEach(() => {
  admin = makeUser({ name: 'Ada Admin', email: 'admin@example.com', role: 'admin' });
  alex = makeUser({ name: 'Alex Agent', email: 'alex@example.com', role: 'agent' });
  bea = makeUser({ name: 'Bea Agent', email: 'bea@example.com', role: 'agent' });
  [admin, alex, bea].forEach((u) => { u.password = undefined; });
  mockUserStore([admin, alex, bea]);

  store = [];
  saved = [];
  jest.spyOn(ResponseTemplate, 'findById').mockImplementation((id) => query(store.find((t) => t.id === id) || null));
  jest.spyOn(ResponseTemplate.prototype, 'save').mockImplementation(function save() {
    if (!this.createdAt) { this.createdAt = new Date(); this.updatedAt = new Date(); }
    saved.push(this);
    return Promise.resolve(this);
  });
  jest.spyOn(ResponseTemplate.prototype, 'deleteOne').mockResolvedValue({});
});

afterEach(() => jest.restoreAllMocks());

describe('access', () => {
  it.each([
    ['get', '/api/templates'],
    ['post', '/api/templates'],
    ['get', `/api/templates/${MISSING_ID}`],
    ['patch', `/api/templates/${MISSING_ID}`],
    ['delete', `/api/templates/${MISSING_ID}`],
    ['post', `/api/templates/${MISSING_ID}/render`],
  ])('%s %s returns 401 without a token', async (method, path) => {
    expect((await request(app)[method](path)).status).toBe(401);
  });
});

describe('create', () => {
  it('lets an agent create a template: 201, contract shape, author is the creator', async () => {
    const res = await as(alex)('post', '/api/templates').send({ name: '  Greeting ', body: ' Hello {{customer_name}}! ', category: 'general' });

    expect(res.status).toBe(201);
    expect(res.body.status).toBe('success');
    expect(res.body.data).toMatchObject({ name: 'Greeting', body: 'Hello {{customer_name}}!', category: 'general', isActive: true, createdBy: { id: alex.id, name: 'Alex Agent', email: 'alex@example.com', role: 'agent' } });
    expect(conforms(res.body.data, contracts.template)).toEqual([]);
    expect(String(saved[0].createdBy)).toBe(alex.id); // stored as a reference, not a copy of the user
  });

  it('lets an admin create one, defaulting category to an empty string', async () => {
    const res = await as(admin)('post', '/api/templates').send({ name: 'Closing', body: 'Thanks!' });
    expect(res.status).toBe(201);
    expect(res.body.data.category).toBe('');
  });

  it('ignores fields the client may not set', async () => {
    const res = await as(alex)('post', '/api/templates').send({ name: 'X', body: 'y', createdBy: bea.id, id: MISSING_ID });
    expect(res.body.data.createdBy.id).toBe(alex.id);
    expect(res.body.data.id).not.toBe(MISSING_ID);
  });

  it.each([
    [{}, ['body', 'name']],
    [{ name: '', body: 'x' }, ['name']],
    [{ name: 'x', body: '   ' }, ['body']],
    [{ name: 'x'.repeat(101), body: 'ok' }, ['name']],
    [{ name: 'x', body: 'y'.repeat(5001) }, ['body']],
    [{ name: 'x', body: 'y', category: 'c'.repeat(51) }, ['category']],
    [{ name: 'x', body: 'y', isActive: 'yes' }, ['isActive']],
    [{ name: 7, body: ['a'] }, ['body', 'name']],
  ])('returns 400 for %j', async (payload, fields) => {
    const res = await as(alex)('post', '/api/templates').send(payload);
    expect(res.status).toBe(400);
    expect(res.body.details.map((d) => d.field).sort()).toEqual(fields);
    expect(saved).toHaveLength(0);
  });

  it('returns 409 when a template with that name exists (names are unique)', async () => {
    ResponseTemplate.prototype.save.mockRejectedValue(Object.assign(new Error('E11000'), { code: 11000, keyValue: { name: 'Refund approved' } }));
    const res = await as(alex)('post', '/api/templates').send({ name: 'refund APPROVED', body: 'x' });
    expect(res.status).toBe(409);
    expect(res.body.message).toBe('Duplicate value for: name');
  });

  it('the name index is case-insensitive and unique', () => {
    const idx = ResponseTemplate.schema.indexes().find(([fields]) => fields.name === 1);
    expect(idx[1]).toMatchObject({ unique: true, collation: { locale: 'en', strength: 2 } });
  });
});

describe('read', () => {
  describe('list', () => {
    let findSpy;
    let q;
    beforeEach(() => {
      findSpy = jest.spyOn(ResponseTemplate, 'find').mockImplementation(() => (q = query([makeTemplate(), makeTemplate({ name: 'Closing', category: 'general' })])));
      jest.spyOn(ResponseTemplate, 'countDocuments').mockResolvedValue(2);
    });

    it('lists templates A-Z with the author and pagination, in the contract shape', async () => {
      const res = await as(bea)('get', '/api/templates');
      expect(res.status).toBe(200);
      expect(res.body.data).toHaveLength(2);
      for (const t of res.body.data) expect(conforms(t, contracts.template)).toEqual([]);
      expect(conforms(res.body.pagination, contracts.pagination)).toEqual([]);
      expect(findSpy).toHaveBeenCalledWith({});
      expect(q.calls.sort[0][0]).toEqual({ name: 1, _id: 1 });
      expect(q.calls.populate[0][0]).toBe('createdBy');
    });

    it('filters by category and active state, searches text, and pages', async () => {
      await as(bea)('get', '/api/templates?category=billing&isActive=true&search=REFUND&page=3&limit=5');
      const filter = findSpy.mock.calls[0][0];
      expect(filter).toMatchObject({ category: 'billing', isActive: true });
      expect(filter.$or.map((c) => Object.keys(c)[0])).toEqual(['name', 'body', 'category']);
      expect(filter.$or[1].body.test('your refund is on its way')).toBe(true);
      expect(q.calls.skip[0][0]).toBe(10);
      expect(ResponseTemplate.countDocuments).toHaveBeenCalledWith(filter);
    });

    it('treats search text literally, not as a pattern', async () => {
      await as(bea)('get', '/api/templates?search=(a%2B)%2B');
      expect(findSpy.mock.calls[0][0].$or[0].name.test('aaaa')).toBe(false);
    });

    it.each([['?isActive=maybe'], ['?limit=0'], ['?search=a&search=b'], ['?category=a&category=b']])('returns 400 for %s', async (qs) => {
      expect((await as(bea)('get', `/api/templates${qs}`)).status).toBe(400);
      expect(findSpy).not.toHaveBeenCalled();
    });
  });

  it('gets one template (any agent may read any template)', async () => {
    const t = makeTemplate();
    const res = await as(bea)('get', `/api/templates/${t.id}`);
    expect(res.status).toBe(200);
    expect(conforms(res.body.data, contracts.template)).toEqual([]);
    expect(res.body.data.createdBy.id).toBe(alex.id);
  });

  it('returns 404 for an unknown template and 400 for a malformed id', async () => {
    expect((await as(alex)('get', `/api/templates/${MISSING_ID}`)).status).toBe(404);
    expect((await as(alex)('get', '/api/templates/nope')).status).toBe(400);
  });
});

describe('update and delete: only the author or an admin', () => {
  it('lets the author edit their own template', async () => {
    const t = makeTemplate();
    const res = await as(alex)('patch', `/api/templates/${t.id}`).send({ body: 'Updated text', isActive: false });
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ name: 'Refund approved', body: 'Updated text', isActive: false });
    expect(conforms(res.body.data, contracts.template)).toEqual([]);
    expect(saved).toHaveLength(1);
  });

  it('lets an admin edit anyone\'s template, without becoming its author', async () => {
    const t = makeTemplate();
    const res = await as(admin)('patch', `/api/templates/${t.id}`).send({ category: 'finance' });
    expect(res.status).toBe(200);
    expect(res.body.data.category).toBe('finance');
    expect(res.body.data.createdBy.id).toBe(alex.id);
  });

  it('forbids another agent from editing (403) and changes nothing', async () => {
    const t = makeTemplate();
    const res = await as(bea)('patch', `/api/templates/${t.id}`).send({ body: 'Hijacked' });
    expect(res.status).toBe(403);
    expect(res.body.message).toBe('You can only modify templates you created');
    expect(saved).toHaveLength(0);
    expect(t.body).not.toBe('Hijacked');
  });

  it('does not let an edit change the author or other protected fields', async () => {
    const t = makeTemplate();
    await as(alex)('patch', `/api/templates/${t.id}`).send({ name: 'Renamed', createdBy: bea.id });
    expect(String(t.createdBy._id ?? t.createdBy)).toBe(alex.id);
  });

  it.each([[{}], [{ name: '' }], [{ isActive: 'no' }], [{ body: 'x'.repeat(5001) }]])('returns 400 for %j', async (payload) => {
    const t = makeTemplate();
    expect((await as(alex)('patch', `/api/templates/${t.id}`).send(payload)).status).toBe(400);
    expect(saved).toHaveLength(0);
  });

  it('returns 409 when renaming to a name that is taken', async () => {
    const t = makeTemplate();
    ResponseTemplate.prototype.save.mockRejectedValue(Object.assign(new Error('E11000'), { code: 11000, keyValue: { name: 'x' } }));
    expect((await as(alex)('patch', `/api/templates/${t.id}`).send({ name: 'Closing' })).status).toBe(409);
  });

  it('checks permission before validating nothing else is touched: 404 for unknown, 400 for malformed ids', async () => {
    expect((await as(alex)('patch', `/api/templates/${MISSING_ID}`).send({ name: 'x' })).status).toBe(404);
    expect((await as(alex)('patch', '/api/templates/bad').send({ name: 'x' })).status).toBe(400);
  });

  it('lets the author delete their template: 204', async () => {
    const t = makeTemplate();
    const res = await as(alex)('delete', `/api/templates/${t.id}`);
    expect(res.status).toBe(204);
    expect(res.text).toBe('');
    expect(ResponseTemplate.prototype.deleteOne).toHaveBeenCalledTimes(1);
  });

  it('lets an admin delete anyone\'s template', async () => {
    const t = makeTemplate();
    expect((await as(admin)('delete', `/api/templates/${t.id}`)).status).toBe(204);
  });

  it('forbids another agent from deleting (403)', async () => {
    const t = makeTemplate();
    const res = await as(bea)('delete', `/api/templates/${t.id}`);
    expect(res.status).toBe(403);
    expect(ResponseTemplate.prototype.deleteOne).not.toHaveBeenCalled();
  });

  it('returns 404 when deleting something that does not exist', async () => {
    expect((await as(admin)('delete', `/api/templates/${MISSING_ID}`)).status).toBe(404);
  });
});

describe('POST /api/templates/:id/render', () => {
  let ticket;
  beforeEach(() => {
    ticket = makeTicket({ ticketNumber: 42, title: 'Refund not received', priority: 'high', status: 'open', requester: { name: 'Priya Sharma', email: 'priya@acme.com' }, createdBy: admin });
    jest.spyOn(Ticket, 'findById').mockImplementation((id) => Promise.resolve(id === ticket.id ? ticket : null));
  });
  const render = (t, body, user = bea) => as(user)('post', `/api/templates/${t.id}/render`).send(body);

  it('fills in the ticket details and the logged-in agent\'s name, in the contract shape', async () => {
    const t = makeTemplate({ body: 'Hi {{customer_name}} ({{customer_email}}), re {{ticket_number}} "{{ticket_title}}" [{{ticket_priority}}/{{ticket_status}}]. Regards, {{agent_name}}' });
    const res = await render(t, { ticketId: ticket.id });

    expect(res.status).toBe(200);
    expect(res.body.data.body).toBe('Hi Priya Sharma (priya@acme.com), re TKT-42 "Refund not received" [high/open]. Regards, Bea Agent');
    expect(res.body.data).toMatchObject({ templateId: t.id, ticketId: ticket.id, unknownPlaceholders: [] });
    expect(conforms(res.body.data, contracts.renderedTemplate)).toEqual([]);
  });

  it('works for any agent, not only the author, and uses THAT agent\'s name', async () => {
    const t = makeTemplate({ body: 'From {{agent_name}}' });
    expect((await render(t, { ticketId: ticket.id }, alex)).body.data.body).toBe('From Alex Agent');
    expect((await render(t, { ticketId: ticket.id }, admin)).body.data.body).toBe('From Ada Admin');
  });

  it('leaves unknown placeholders as written and reports them', async () => {
    const t = makeTemplate({ body: 'Hi {{customer_name}}, your {{order_id}} and {{ Order_ID }} and {{discount}}' });
    const { data } = (await render(t, { ticketId: ticket.id })).body;
    expect(data.body).toBe('Hi Priya Sharma, your {{order_id}} and {{ Order_ID }} and {{discount}}');
    expect(data.unknownPlaceholders.sort()).toEqual(['Order_ID', 'discount', 'order_id']);
  });

  it('does not modify the stored template', async () => {
    const t = makeTemplate({ body: 'Hi {{customer_name}}' });
    await render(t, { ticketId: ticket.id });
    expect(t.body).toBe('Hi {{customer_name}}');
    expect(saved).toHaveLength(0);
  });

  it('refuses an inactive template (409)', async () => {
    const t = makeTemplate({ isActive: false });
    const res = await render(t, { ticketId: ticket.id });
    expect(res.status).toBe(409);
    expect(res.body.message).toBe('This template is inactive');
  });

  it.each([[undefined, 'missing body'], [{}, 'no ticketId'], [{ ticketId: 12 }, 'a number'], [{ ticketId: { $ne: null } }, 'an operator'], [{ ticketId: 'abc' }, 'a malformed id']])('returns 400 for %j (%s)', async (body) => {
    const t = makeTemplate();
    const req = as(bea)('post', `/api/templates/${t.id}/render`);
    expect((await (body === undefined ? req : req.send(body))).status).toBe(400);
  });

  it('returns 404 for an unknown template or ticket', async () => {
    const t = makeTemplate();
    expect((await render({ id: MISSING_ID }, { ticketId: ticket.id })).status).toBe(404);
    const res = await render(t, { ticketId: MISSING_ID });
    expect(res.status).toBe(404);
    expect(res.body.message).toBe('Ticket not found');
  });
});

describe('templateService.renderTemplate (pure)', () => {
  const ctx = { customer_name: 'Pat', agent_name: 'Alex' };

  it('replaces every occurrence, with or without spaces and in any case', () => {
    expect(renderTemplate('{{customer_name}} {{ customer_name }} {{CUSTOMER_NAME}}', ctx).body).toBe('Pat Pat Pat');
  });

  it('does not re-scan inserted values (a customer cannot inject placeholders)', () => {
    const r = renderTemplate('Hi {{customer_name}}, from {{agent_name}}', { customer_name: '{{agent_name}}', agent_name: 'Alex' });
    expect(r.body).toBe('Hi {{agent_name}}, from Alex');
  });

  it('ignores prototype keys and malformed braces', () => {
    const r = renderTemplate('{{constructor}} {{__proto__}} {customer_name} {{customer_name}', ctx);
    expect(r.body).toBe('{{constructor}} {{__proto__}} {customer_name} {{customer_name}');
    expect(r.unknownPlaceholders).toEqual(['constructor', '__proto__']); // left as written and reported, never resolved from Object.prototype
  });

  it('returns the text unchanged when there are no placeholders', () => {
    expect(renderTemplate('Plain text.', ctx)).toEqual({ body: 'Plain text.', unknownPlaceholders: [] });
  });

  it('every documented placeholder has a value for a ticket', () => {
    const ticket = makeTicket({ ticketNumber: 3, createdBy: new mongoose.Types.ObjectId() });
    const context = buildContext(ticket, { name: 'Alex' });
    expect(Object.keys(context).sort()).toEqual([...PLACEHOLDERS].sort());
    for (const key of PLACEHOLDERS) expect(String(context[key]).length).toBeGreaterThan(0);
  });
});
