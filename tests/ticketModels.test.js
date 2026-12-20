require('../src/models');
const mongoose = require('mongoose');
const Ticket = require('../src/models/Ticket');
const Message = require('../src/models/Message');
const Activity = require('../src/models/Activity');

const ID = () => new mongoose.Types.ObjectId();
const errorsOf = (doc) => doc.validate().then(() => ({}), (e) => e.errors);

const validTicket = () => ({
  ticketNumber: 1,
  title: 'Valid title',
  description: 'Valid description',
  requester: { name: 'Sam', email: 'sam@example.com' },
  createdBy: ID(),
});

describe('Ticket schema (the validation that save() runs in production)', () => {
  it('accepts a valid ticket and applies defaults', async () => {
    const t = new Ticket(validTicket());
    expect(await errorsOf(t)).toEqual({});
    expect(t).toMatchObject({ status: 'open', priority: 'medium', assignee: null, resolvedAt: null, closedAt: null });
    expect(t.reference).toBe('TKT-1');
  });

  it.each([
    ['ticketNumber', { ticketNumber: undefined }],
    ['title', { title: undefined }],
    ['title', { title: 'ab' }],
    ['description', { description: undefined }],
    ['status', { status: 'done' }],
    ['priority', { priority: 'asap' }],
    ['requester.email', { requester: { name: 'Sam', email: 'nope' } }],
    ['requester.name', { requester: { email: 'sam@example.com' } }],
    ['createdBy', { createdBy: undefined }],
  ])('rejects an invalid %s', async (path, override) => {
    const errors = await errorsOf(new Ticket({ ...validTicket(), ...override }));
    expect(errors[path]).toBeDefined();
  });

  it('indexes ticketNumber as unique, and status/priority/assignee for filtering', () => {
    const indexes = Ticket.schema.indexes().map(([fields, opts]) => ({ fields, unique: !!(opts && opts.unique) }));
    expect(indexes).toContainEqual({ fields: { ticketNumber: 1 }, unique: true });
    for (const field of ['status', 'priority', 'assignee']) {
      expect(indexes.some((i) => i.fields[field] === 1)).toBe(true);
    }
  });

  it('serialises with id, reference and timestamps, and without _id or __v', () => {
    const json = new Ticket(validTicket()).toJSON();
    expect(json.id).toBeDefined();
    expect(json.reference).toBe('TKT-1');
    expect(json._id).toBeUndefined();
    expect(json.__v).toBeUndefined();
  });
});

describe('Message schema', () => {
  it('accepts a valid message, defaulting to a public reply', async () => {
    const m = new Message({ ticket: ID(), author: ID(), body: 'Hello' });
    expect(await errorsOf(m)).toEqual({});
    expect(m.isInternal).toBe(false);
  });

  it.each([
    ['ticket', { ticket: undefined }],
    ['author', { author: undefined }],
    ['body', { body: undefined }],
    ['body', { body: 'x'.repeat(5001) }],
  ])('rejects an invalid %s', async (path, override) => {
    const errors = await errorsOf(new Message({ ticket: ID(), author: ID(), body: 'ok', ...override }));
    expect(errors[path]).toBeDefined();
  });
});

describe('Activity schema', () => {
  it('accepts every defined type and has createdAt but no updatedAt (append-only)', async () => {
    for (const type of Activity.ACTIVITY_TYPES) {
      expect(await errorsOf(new Activity({ ticket: ID(), actor: ID(), type }))).toEqual({});
    }
    expect(Activity.schema.path('createdAt')).toBeDefined();
    expect(Activity.schema.path('updatedAt')).toBeUndefined();
  });

  it('rejects an unknown type', async () => {
    const errors = await errorsOf(new Activity({ ticket: ID(), actor: ID(), type: 'exploded' }));
    expect(errors.type).toBeDefined();
  });
});
