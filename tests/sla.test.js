require('../src/models');
const Ticket = require('../src/models/Ticket');
const { SLA_POLICY, AT_RISK_WINDOW_MS, computeDeadlines, evaluateSla, buildSlaFilter, SLA_FILTERS } = require('../src/services/slaService');

const HOUR = 3600 * 1000;
const T0 = new Date('2026-03-02T09:00:00.000Z');
const hoursAfter = (d, h) => new Date(d.getTime() + h * HOUR);

describe('SLA policy', () => {
  it('has a policy for every ticket priority and nothing else', () => {
    expect(Object.keys(SLA_POLICY).sort()).toEqual([...Ticket.TICKET_PRIORITIES].sort());
  });

  it('gets strictly tighter as priority rises, for both deadlines', () => {
    const order = ['low', 'medium', 'high', 'urgent'];
    for (const field of ['firstResponseHours', 'resolutionHours']) {
      const hours = order.map((p) => SLA_POLICY[p][field]);
      expect([...hours].sort((a, b) => b - a)).toEqual(hours); // descending as priority rises
      expect(new Set(hours).size).toBe(4); // no two priorities share a deadline
    }
  });

  it('always requires a reply well before the resolution deadline', () => {
    for (const p of Object.values(SLA_POLICY)) expect(p.firstResponseHours).toBeLessThan(p.resolutionHours);
  });

  it('is immutable, so nothing can quietly change a deadline at runtime', () => {
    expect(Object.isFrozen(SLA_POLICY)).toBe(true);
    expect(Object.isFrozen(SLA_POLICY.urgent)).toBe(true);
  });
});

describe('computeDeadlines', () => {
  it.each([
    ['urgent', 1, 4],
    ['high', 4, 24],
    ['medium', 8, 72],
    ['low', 24, 168],
  ])('%s: first reply within %ih, resolution within %ih of creation', (priority, reply, resolve) => {
    const d = computeDeadlines(priority, T0);
    expect(d.firstResponseDueAt).toEqual(hoursAfter(T0, reply));
    expect(d.resolutionDueAt).toEqual(hoursAfter(T0, resolve));
  });

  it('crosses day boundaries in plain calendar hours', () => {
    expect(computeDeadlines('low', T0).resolutionDueAt).toEqual(new Date('2026-03-09T09:00:00.000Z')); // exactly 7 days
  });

  it('does not mutate its input and accepts a date string', () => {
    const start = new Date(T0);
    computeDeadlines('high', start);
    expect(start).toEqual(T0);
    expect(computeDeadlines('high', T0.toISOString()).resolutionDueAt).toEqual(hoursAfter(T0, 24));
  });

  it('throws for a priority with no policy rather than inventing a deadline', () => {
    expect(() => computeDeadlines('critical', T0)).toThrow(/No SLA policy/);
  });
});

describe('evaluateSla', () => {
  const base = (over = {}) => ({
    status: 'open',
    priority: 'high', // reply by +4h, resolve by +24h
    ...computeDeadlines('high', T0),
    firstRespondedAt: null,
    resolvedAt: null,
    closedAt: null,
    ...over,
  });

  it('open, unanswered, early: pending and on track', () => {
    const s = evaluateSla(base(), hoursAfter(T0, 1));
    expect(s.firstResponse.state).toBe('pending');
    expect(s.resolution.state).toBe('on_track');
    expect(s.resolution.minutesRemaining).toBe(23 * 60);
    expect(s.isOverdue).toBe(false);
    expect(s.isAtRisk).toBe(false);
  });

  it('flags first response as overdue once its deadline passes', () => {
    const s = evaluateSla(base(), hoursAfter(T0, 4.01));
    expect(s.firstResponse.state).toBe('overdue');
    expect(s.isOverdue).toBe(true);
    expect(s.isAtRisk).toBe(false); // overdue wins over at risk
  });

  it('is not overdue at the exact deadline (strictly after is late)', () => {
    expect(evaluateSla(base(), hoursAfter(T0, 4)).firstResponse.state).toBe('pending');
    expect(evaluateSla(base(), hoursAfter(T0, 24)).resolution.state).toBe('at_risk');
    expect(evaluateSla(base(), new Date(hoursAfter(T0, 24).getTime() + 1)).resolution.state).toBe('overdue');
  });

  it('marks at risk inside the final hour, but not before it', () => {
    expect(AT_RISK_WINDOW_MS).toBe(HOUR);
    expect(evaluateSla(base({ firstRespondedAt: T0 }), hoursAfter(T0, 22.9)).resolution.state).toBe('on_track');
    const s = evaluateSla(base({ firstRespondedAt: T0 }), hoursAfter(T0, 23.5));
    expect(s.resolution.state).toBe('at_risk');
    expect(s.isAtRisk).toBe(true);
  });

  it('also marks at risk when only the first-response deadline is near', () => {
    const s = evaluateSla(base(), hoursAfter(T0, 3.5));
    expect(s.firstResponse.state).toBe('pending');
    expect(s.isAtRisk).toBe(true);
  });

  it('a reply stops the first-response clock: met if on time, breached if late', () => {
    expect(evaluateSla(base({ firstRespondedAt: hoursAfter(T0, 3) }), hoursAfter(T0, 50)).firstResponse.state).toBe('met');
    expect(evaluateSla(base({ firstRespondedAt: hoursAfter(T0, 5) }), hoursAfter(T0, 6)).firstResponse.state).toBe('breached');
  });

  it('resolving stops the resolution clock: met if on time, breached if late, whatever "now" is', () => {
    const later = hoursAfter(T0, 500);
    expect(evaluateSla(base({ status: 'resolved', resolvedAt: hoursAfter(T0, 20) }), later).resolution.state).toBe('met');
    expect(evaluateSla(base({ status: 'resolved', resolvedAt: hoursAfter(T0, 30) }), later).resolution.state).toBe('breached');
    expect(evaluateSla(base({ status: 'closed', resolvedAt: hoursAfter(T0, 10), closedAt: hoursAfter(T0, 11) }), later).resolution.state).toBe('met');
  });

  it('a finished ticket is never overdue, even long past its deadlines', () => {
    const s = evaluateSla(base({ status: 'resolved', resolvedAt: hoursAfter(T0, 100), firstRespondedAt: hoursAfter(T0, 99) }), hoursAfter(T0, 9999));
    expect(s.isOverdue).toBe(false);
    expect(s.isAtRisk).toBe(false);
  });

  it('a ticket resolved without any public reply has no first-response verdict', () => {
    expect(evaluateSla(base({ status: 'resolved', resolvedAt: hoursAfter(T0, 1) }), hoursAfter(T0, 9)).firstResponse.state).toBe('not_applicable');
  });

  it('tickets from before SLA tracking are "unknown", never overdue', () => {
    const s = evaluateSla({ status: 'open', priority: 'urgent', firstResponseDueAt: null, resolutionDueAt: null }, hoursAfter(T0, 9999));
    expect(s.firstResponse.state).toBe('unknown');
    expect(s.resolution.state).toBe('unknown');
    expect(s.isOverdue).toBe(false);
  });

  it('is exposed on every Ticket as a computed `sla` field in JSON', () => {
    const ticket = new Ticket({
      ticketNumber: 1,
      title: 'Computed',
      description: 'd',
      requester: { name: 'A', email: 'a@a.com' },
      createdBy: new (require('mongoose').Types.ObjectId)(),
      priority: 'urgent',
      createdAt: new Date(Date.now() - 6 * HOUR),
    });
    ticket.set(computeDeadlines('urgent', ticket.createdAt));
    const sla = ticket.toJSON().sla;
    expect(sla.resolution.state).toBe('overdue'); // urgent: 4h allowed, 6h elapsed
    expect(sla.isOverdue).toBe(true);
  });
});

describe('buildSlaFilter', () => {
  const NOW = new Date('2026-03-02T12:00:00Z');

  it('response_overdue: open + unanswered + deadline strictly before now', () => {
    expect(buildSlaFilter('response_overdue', NOW)).toEqual({
      status: { $in: ['open', 'in_progress'] },
      firstRespondedAt: null,
      firstResponseDueAt: { $lt: NOW },
    });
  });

  it('resolution_overdue: open + deadline strictly before now', () => {
    expect(buildSlaFilter('resolution_overdue', NOW)).toEqual({
      status: { $in: ['open', 'in_progress'] },
      resolutionDueAt: { $lt: NOW },
    });
  });

  it('overdue is either of the two', () => {
    expect(buildSlaFilter('overdue', NOW).$or).toEqual([buildSlaFilter('response_overdue', NOW), buildSlaFilter('resolution_overdue', NOW)]);
  });

  it('never includes resolved or closed tickets in any filter', () => {
    const text = JSON.stringify(SLA_FILTERS.map((k) => buildSlaFilter(k, NOW)));
    expect(text).not.toMatch(/resolved|closed/);
    expect(text).toMatch(/in_progress/);
  });

  it('rejects an unknown kind', () => {
    expect(() => buildSlaFilter('late', NOW)).toThrow(/Unknown SLA filter/);
  });
});
