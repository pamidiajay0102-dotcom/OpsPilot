/**
 * Demo customers and tickets, so the SLA, overdue and customer features have real records to work on.
 *
 *   npm run seed        (first: creates the demo admin and agents)
 *   npm run seed:demo
 *
 * Tickets are back-dated relative to "now", so the set always contains tickets that are overdue, at risk,
 * on track, resolved on time and resolved late, whenever you run it. Re-running replaces the previous demo
 * tickets (only those whose title starts with "[Demo]") and leaves everything else alone.
 */
const env = require('../src/config/env');
require('../src/models');
const User = require('../src/models/User');
const Customer = require('../src/models/Customer');
const Ticket = require('../src/models/Ticket');
const Message = require('../src/models/Message');
const Activity = require('../src/models/Activity');
const { nextSequence } = require('../src/models/Counter');
const { connectDB, disconnectDB } = require('../src/config/db');
const { computeDeadlines } = require('../src/services/slaService');

const HOUR = 3600 * 1000;
const DEMO_PREFIX = '[Demo] ';

const DEMO_CUSTOMERS = [
  { name: 'Priya Sharma', email: 'priya@acme-demo.com', company: 'Acme Demo Ltd', phone: '+91 98000 00001' },
  { name: 'Marcus Lee', email: 'marcus@globex-demo.com', company: 'Globex Demo', phone: '+1 555 0100' },
  { name: 'Sofia Rossi', email: 'sofia@initech-demo.com', company: 'Initech Demo', phone: '' },
];

// Each ticket: how old it is, and what has happened to it. `agent` is an index into the demo agents.
const SCENARIOS = [
  { title: 'Production login is down', priority: 'urgent', ageH: 2, agent: 0 }, // nobody replied; reply was due 1h in: OVERDUE
  { title: 'Payment page errors', priority: 'urgent', ageH: 3.2, repliedAfterH: 0.5, agent: 1 }, // resolve due in 48 min: AT RISK
  { title: 'Cannot export reports', priority: 'high', ageH: 30, repliedAfterH: 1, agent: 0 }, // replied, but 24h resolve deadline passed: OVERDUE
  { title: 'Invoice PDF layout broken', priority: 'medium', ageH: 2, agent: null }, // fresh and unassigned: ON TRACK
  { title: 'Request for a new user seat', priority: 'low', ageH: 50, agent: null }, // 24h reply deadline passed: OVERDUE
  { title: 'Password reset email delayed', priority: 'high', ageH: 20, repliedAfterH: 1, resolvedAfterH: 10, status: 'resolved', agent: 1 }, // RESOLVED ON TIME
  { title: 'Dashboard chart wrong totals', priority: 'medium', ageH: 100, repliedAfterH: 2, resolvedAfterH: 95, status: 'closed', agent: 0 }, // RESOLVED LATE (72h allowed)
  { title: 'Question about data retention', priority: 'low', ageH: 1, agent: null }, // fresh: ON TRACK
];

/**
 * Pure: turns the scenarios into ticket field objects (no database access), for the given "now".
 * `people` = { creator, agents: [...], customers: [...] } of documents or { id, name, email } objects.
 */
function buildDemoTickets(now, people) {
  return SCENARIOS.map((s, i) => {
    const createdAt = new Date(now.getTime() - s.ageH * HOUR);
    const customer = people.customers[i % people.customers.length];
    const status = s.status || (s.agent !== null && s.repliedAfterH !== undefined ? 'in_progress' : 'open');
    const repliedAt = s.repliedAfterH === undefined ? null : new Date(createdAt.getTime() + s.repliedAfterH * HOUR);
    const resolvedAt = s.resolvedAfterH === undefined ? null : new Date(createdAt.getTime() + s.resolvedAfterH * HOUR);
    const assignee = s.agent === null ? null : people.agents[s.agent % people.agents.length];

    return {
      ticket: {
        title: DEMO_PREFIX + s.title,
        description: `Demo ticket: ${s.title}. Created ${s.ageH}h before the seed ran.`,
        priority: s.priority,
        status,
        requester: { name: customer.name, email: customer.email },
        customer: customer._id || customer.id,
        assignee: assignee ? assignee._id || assignee.id : null,
        createdBy: people.creator._id || people.creator.id,
        createdAt,
        ...computeDeadlines(s.priority, createdAt),
        firstRespondedAt: repliedAt,
        resolvedAt,
        closedAt: status === 'closed' ? resolvedAt : null,
      },
      reply: repliedAt && assignee ? { at: repliedAt, author: assignee._id || assignee.id } : null,
    };
  });
}

async function main() {
  if (env.isProduction) throw new Error('Refusing to seed demo data when NODE_ENV=production');
  await connectDB();

  const admin = await User.findOne({ email: (process.env.SEED_ADMIN_EMAIL || 'admin@example.com').trim().toLowerCase() });
  const agents = await User.find({ role: 'agent', isActive: true }).sort({ email: 1 }).limit(2);
  if (!admin || agents.length === 0) throw new Error('Demo users not found. Run "npm run seed" first.');

  const customers = [];
  for (const data of DEMO_CUSTOMERS) {
    customers.push(await Customer.findOneAndUpdate({ email: data.email }, { $set: { ...data, isActive: true } }, { upsert: true, returnDocument: 'after' }));
  }

  // Replace the previous demo tickets (and only those), so re-running always gives a fresh, accurate picture.
  const old = await Ticket.find({ title: new RegExp(`^${DEMO_PREFIX.replace(/[[\]]/g, '\\$&')}`) }).select('_id');
  if (old.length > 0) {
    const ids = old.map((t) => t._id);
    await Promise.all([Message.deleteMany({ ticket: { $in: ids } }), Activity.deleteMany({ ticket: { $in: ids } }), Ticket.deleteMany({ _id: { $in: ids } })]);
  }

  const built = buildDemoTickets(new Date(), { creator: admin, agents, customers });
  for (const { ticket: fields, reply } of built) {
    const ticket = new Ticket({ ...fields, ticketNumber: await nextSequence('ticket') });
    await ticket.save();
    await Activity.create({ ticket: ticket._id, actor: admin._id, type: 'ticket_created', details: { ticketNumber: ticket.ticketNumber } });
    if (reply) {
      await Message.create({ ticket: ticket._id, author: reply.author, body: 'Thanks for reaching out, we are looking into this.', createdAt: reply.at });
    }
  }

  console.log(`\nDemo data ready: ${customers.length} customers, ${built.length} tickets.`);
  console.log('Try: GET /api/tickets?sla=overdue   GET /api/sla/summary   GET /api/agents   GET /api/customers\n');
  await disconnectDB();
}

if (require.main === module) {
  main().catch(async (err) => {
    console.error('[seed:demo] Failed:', err.message);
    await disconnectDB().catch(() => {});
    process.exit(1);
  });
}

module.exports = { buildDemoTickets, DEMO_CUSTOMERS, SCENARIOS, DEMO_PREFIX };
