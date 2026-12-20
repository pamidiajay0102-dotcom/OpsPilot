require('../src/models');
const mongoose = require('mongoose');
const Ticket = require('../src/models/Ticket');
const { buildDemoTickets, DEMO_CUSTOMERS, SCENARIOS, DEMO_PREFIX } = require('../scripts/seedDemo');
const { evaluateSla, SLA_POLICY } = require('../src/services/slaService');

const ID = () => new mongoose.Types.ObjectId();
const NOW = new Date('2026-09-01T10:00:00Z');
const people = {
  creator: { _id: ID() },
  agents: [{ _id: ID() }, { _id: ID() }],
  customers: DEMO_CUSTOMERS.map((c) => ({ ...c, _id: ID() })),
};

describe('demo data', () => {
  const built = buildDemoTickets(NOW, people);
  const verdicts = built.map(({ ticket }) => ({ ticket, sla: evaluateSla(ticket, NOW) }));

  it('builds one valid Ticket document per scenario', async () => {
    expect(built).toHaveLength(SCENARIOS.length);
    for (const { ticket } of built) {
      const doc = new Ticket({ ...ticket, ticketNumber: 1 });
      await expect(doc.validate()).resolves.toBeUndefined();
      expect(ticket.title.startsWith(DEMO_PREFIX)).toBe(true);
    }
  });

  it('gives each ticket the deadlines its priority calls for', () => {
    for (const { ticket } of built) {
      const p = SLA_POLICY[ticket.priority];
      expect((ticket.firstResponseDueAt - ticket.createdAt) / 3600000).toBe(p.firstResponseHours);
      expect((ticket.resolutionDueAt - ticket.createdAt) / 3600000).toBe(p.resolutionHours);
    }
  });

  it('covers every SLA situation, so every endpoint has something to show', () => {
    const states = (pick) => verdicts.filter(pick).length;
    expect(states((v) => v.sla.firstResponse.state === 'overdue')).toBeGreaterThanOrEqual(2); // unanswered and late
    expect(states((v) => v.sla.resolution.state === 'overdue')).toBeGreaterThanOrEqual(1);
    expect(states((v) => v.sla.isAtRisk)).toBeGreaterThanOrEqual(1);
    expect(states((v) => v.sla.resolution.state === 'on_track')).toBeGreaterThanOrEqual(1);
    expect(states((v) => v.sla.resolution.state === 'met')).toBeGreaterThanOrEqual(1);
    expect(states((v) => v.sla.resolution.state === 'breached')).toBeGreaterThanOrEqual(1);
  });

  it('never marks a finished ticket overdue, and keeps both open priorities and unassigned tickets represented', () => {
    for (const { ticket, sla } of verdicts) {
      if (['resolved', 'closed'].includes(ticket.status)) expect(sla.isOverdue).toBe(false);
    }
    expect(built.some(({ ticket }) => ticket.assignee === null)).toBe(true);
    expect(new Set(built.map(({ ticket }) => ticket.priority)).size).toBe(4);
  });

  it('copies the customer into the requester snapshot and links the customer', () => {
    for (const { ticket } of built) {
      const customer = people.customers.find((c) => String(c._id) === String(ticket.customer));
      expect(customer).toBeDefined();
      expect(ticket.requester).toEqual({ name: customer.name, email: customer.email });
    }
  });

  it('only creates a reply for tickets that were answered, authored by the assignee', () => {
    for (const { ticket, reply } of built) {
      expect(Boolean(reply)).toBe(ticket.firstRespondedAt !== null);
      if (reply) expect(String(reply.author)).toBe(String(ticket.assignee));
    }
  });
});
