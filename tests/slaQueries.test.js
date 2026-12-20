/**
 * Runs the REAL MongoDB query objects and aggregation pipelines against a set of ticket records.
 *
 * The records are built from the actual Ticket schema (defaults, types and all) and the queries are the
 * exact objects the API sends to the database. They are evaluated by `mingo`, a MongoDB query-language
 * engine. This proves the query LOGIC (null vs missing fields, strict comparisons, $or/$and nesting,
 * aggregation expressions). It does not replace a run against a live MongoDB server.
 */
require('../src/models');
const mongoose = require('mongoose');
const { Query, Aggregator } = require('mingo');
const Ticket = require('../src/models/Ticket');
const { computeDeadlines, evaluateSla, buildSlaFilter, buildSummaryPipeline, buildWorkloadPipeline, SLA_FILTERS } = require('../src/services/slaService');
const { buildTicketFilter } = require('../src/utils/ticketQuery');

const HOUR = 3600 * 1000;
const NOW = new Date('2026-06-15T12:00:00.000Z');
const ago = (h) => new Date(NOW.getTime() - h * HOUR);
const ID = () => new mongoose.Types.ObjectId();

const agent1 = ID();
const agent2 = ID();
const agent3 = ID(); // holds nothing

let seq = 0;
// A stored ticket document, exactly as the schema would persist it.
function record(label, { priority, status = 'open', createdHoursAgo, repliedHoursAgo = null, title = 'printer', assignee = null, ...extra }) {
  const createdAt = ago(createdHoursAgo);
  seq += 1;
  const doc = new Ticket({
    ticketNumber: seq,
    title,
    description: 'records test',
    requester: { name: 'R', email: 'r@r.com' },
    createdBy: ID(),
    priority,
    status,
    assignee,
    createdAt,
    ...computeDeadlines(priority, createdAt),
    firstRespondedAt: repliedHoursAgo === null ? null : ago(repliedHoursAgo),
    ...extra,
  }).toObject();
  doc.label = label;
  return doc;
}

// Deadlines are creation + (reply, resolve) hours: urgent 1/4, high 4/24, medium 8/72, low 24/168.
const records = [
  record('A', { priority: 'urgent', createdHoursAgo: 2, title: 'vpn down', assignee: agent1 }), // reply due 1h ago, never answered
  record('B', { priority: 'urgent', createdHoursAgo: 5, repliedHoursAgo: 4.5, assignee: agent1 }), // answered, but resolve due 1h ago
  record('C', { priority: 'high', createdHoursAgo: 1, assignee: agent1 }), // everything comfortably in the future
  record('D', { priority: 'medium', status: 'in_progress', createdHoursAgo: 7.5, assignee: agent2 }), // reply due in 30 min
  record('E', { priority: 'low', createdHoursAgo: 30, title: 'vpn slow', assignee: agent2 }), // reply due 6h ago
  record('F', { priority: 'urgent', status: 'resolved', createdHoursAgo: 10, resolvedAt: ago(9), assignee: agent1 }), // finished: clock stopped
  record('G', { priority: 'medium', status: 'closed', createdHoursAgo: 500, resolvedAt: ago(400), closedAt: ago(399) }), // finished long ago
  record('H', { priority: 'medium', createdHoursAgo: 900, firstResponseDueAt: null, resolutionDueAt: null }), // legacy: null deadlines
  record('I', { priority: 'low', createdHoursAgo: 900 }), // legacy: fields missing entirely
  record('J', { priority: 'high', createdHoursAgo: 25, repliedHoursAgo: 24.5, assignee: agent1 }), // answered, resolve due 1h ago
  record('K', { priority: 'medium', createdHoursAgo: 72, repliedHoursAgo: 71 }), // resolve due exactly NOW
  record('L', { priority: 'urgent', createdHoursAgo: 2 }), // like A, but the firstRespondedAt field is missing (not null)
];
for (const key of ['firstResponseDueAt', 'resolutionDueAt', 'firstRespondedAt']) delete records[8][key]; // I: never had the fields
delete records[11].firstRespondedAt; // L: deadlines exist, but the field was never written

const labels = (docs) => docs.map((d) => d.label).sort();
const find = (filter) => labels(new Query(filter).find(records).all());

describe('overdue queries run against stored ticket records', () => {
  it('sets the data up as intended (deadline arithmetic per priority)', () => {
    const byLabel = Object.fromEntries(records.map((r) => [r.label, r]));
    expect(byLabel.A.firstResponseDueAt).toEqual(ago(1));
    expect(byLabel.B.resolutionDueAt).toEqual(ago(1));
    expect(byLabel.E.firstResponseDueAt).toEqual(ago(6));
    expect(byLabel.K.resolutionDueAt).toEqual(NOW);
    expect(byLabel.H.resolutionDueAt).toBeNull();
    expect('resolutionDueAt' in byLabel.I).toBe(false);
  });

  it('response_overdue finds exactly the unanswered tickets past their reply deadline', () => {
    // L has no firstRespondedAt field at all; it must still count as unanswered.
    expect(find(buildSlaFilter('response_overdue', NOW))).toEqual(['A', 'E', 'L']);
  });

  it('resolution_overdue finds open tickets past their resolution deadline, but not one due exactly now', () => {
    expect(find(buildSlaFilter('resolution_overdue', NOW))).toEqual(['B', 'J']);
  });

  it('overdue is the union of both', () => {
    expect(find(buildSlaFilter('overdue', NOW))).toEqual(['A', 'B', 'E', 'J', 'L']);
  });

  it('at_risk finds tickets whose deadline falls within the next hour and are not already overdue', () => {
    // D: reply due in 30 min. K: resolution due exactly now (boundary).
    expect(find(buildSlaFilter('at_risk', NOW))).toEqual(['D', 'K']);
  });

  it('never matches resolved, closed, or pre-SLA (null / missing deadline) tickets', () => {
    for (const kind of SLA_FILTERS) {
      const hit = find(buildSlaFilter(kind, NOW));
      for (const never of ['F', 'G', 'H', 'I']) expect(hit).not.toContain(never);
    }
  });

  it('agrees with the JavaScript evaluator on every record (the query and evaluateSla cannot drift apart)', () => {
    const expectOverdue = records.filter((r) => evaluateSla(r, NOW).isOverdue).map((r) => r.label).sort();
    const expectAtRisk = records.filter((r) => evaluateSla(r, NOW).isAtRisk).map((r) => r.label).sort();
    expect(find(buildSlaFilter('overdue', NOW))).toEqual(expectOverdue);
    expect(find(buildSlaFilter('at_risk', NOW))).toEqual(expectAtRisk);
  });

  it('a resolved ticket stops being overdue; reopening it makes it count again', () => {
    const a = records.find((r) => r.label === 'A');
    const resolved = { ...a, status: 'resolved', resolvedAt: NOW };
    expect(new Query(buildSlaFilter('overdue', NOW)).test(a)).toBe(true);
    expect(new Query(buildSlaFilter('overdue', NOW)).test(resolved)).toBe(false);
    expect(new Query(buildSlaFilter('overdue', NOW)).test({ ...resolved, status: 'open' })).toBe(true);
  });

  it('a public reply (firstRespondedAt set) removes a ticket from response_overdue only', () => {
    const e = records.find((r) => r.label === 'E');
    const replied = { ...e, firstRespondedAt: ago(1) };
    expect(new Query(buildSlaFilter('response_overdue', NOW)).test(replied)).toBe(false);
    expect(new Query(buildSlaFilter('resolution_overdue', NOW)).test(replied)).toBe(false); // E resolve is far off
  });
});

describe('?sla= combined with the other ticket filters (as the list endpoint builds them)', () => {
  const ME = agent1.toString();

  it('sla + status', () => {
    expect(find(buildTicketFilter({ sla: 'overdue', status: 'open' }, ME, NOW))).toEqual(['A', 'B', 'E', 'J', 'L']);
    expect(find(buildTicketFilter({ sla: 'overdue', status: 'in_progress' }, ME, NOW))).toEqual([]);
    expect(find(buildTicketFilter({ sla: 'at_risk', status: 'in_progress' }, ME, NOW))).toEqual(['D']);
  });

  it('sla + priority', () => {
    expect(find(buildTicketFilter({ sla: 'overdue', priority: 'urgent' }, ME, NOW))).toEqual(['A', 'B', 'L']);
    expect(find(buildTicketFilter({ sla: 'overdue', priority: 'high,low' }, ME, NOW))).toEqual(['E', 'J']);
  });

  it('sla + search: both use $or, and neither overwrites the other', () => {
    const filter = buildTicketFilter({ sla: 'overdue', search: 'vpn' }, ME, NOW);
    expect(filter.$or).toBeDefined(); // the search
    expect(filter.$and).toHaveLength(1); // the SLA clause
    expect(find(filter)).toEqual(['A', 'E']);
    expect(find(buildTicketFilter({ sla: 'overdue', search: 'printer' }, ME, NOW))).toEqual(['B', 'J', 'L']);
  });

  it('sla + assignee', () => {
    // assignee values are ObjectIds in stored records; the real driver casts the query string, so cast here too.
    const filter = buildTicketFilter({ sla: 'overdue', assignee: 'unassigned' }, ME, NOW);
    expect(find(filter)).toEqual(['L']); // the only overdue record nobody holds
    const mine = { ...buildTicketFilter({ sla: 'overdue' }, ME, NOW), assignee: agent1 };
    expect(find(mine)).toEqual(['A', 'B', 'J']);
  });
});

describe('summary and workload aggregations run against stored ticket records', () => {
  const run = (pipeline) => new Aggregator(pipeline).run(records);

  it('counts open and overdue tickets per priority, entirely in the database', () => {
    const rows = Object.fromEntries(run(buildSummaryPipeline(NOW)).map((r) => [r._id, r]));
    expect(rows.urgent).toMatchObject({ open: 3, responseOverdue: 2, resolutionOverdue: 1, overdue: 3 }); // A, B, L (F is resolved)
    expect(rows.high).toMatchObject({ open: 2, responseOverdue: 0, resolutionOverdue: 1, overdue: 1 }); // C, J
    expect(rows.medium).toMatchObject({ open: 3, responseOverdue: 0, resolutionOverdue: 0, overdue: 0 }); // D, H, K (G closed)
    expect(rows.low).toMatchObject({ open: 2, responseOverdue: 1, resolutionOverdue: 0, overdue: 1 }); // E, I
  });

  it('does not count a ticket twice when it is late on both deadlines', () => {
    const lateOnBoth = { ...records[0], label: 'X', resolutionDueAt: ago(1) }; // A, plus resolution also late
    const rows = new Aggregator(buildSummaryPipeline(NOW)).run([lateOnBoth]);
    expect(rows[0]).toMatchObject({ open: 1, responseOverdue: 1, resolutionOverdue: 1, overdue: 1 });
  });

  it('matches the JavaScript evaluator for every priority', () => {
    const rows = Object.fromEntries(run(buildSummaryPipeline(NOW)).map((r) => [r._id, r]));
    for (const priority of ['urgent', 'high', 'medium', 'low']) {
      const open = records.filter((r) => r.priority === priority && ['open', 'in_progress'].includes(r.status));
      expect(rows[priority].open).toBe(open.length);
      expect(rows[priority].overdue).toBe(open.filter((r) => evaluateSla(r, NOW).isOverdue).length);
    }
  });

  it('treats legacy tickets (null or missing deadlines) as not overdue in aggregation too', () => {
    const legacy = records.filter((r) => ['H', 'I'].includes(r.label));
    const rows = new Aggregator(buildSummaryPipeline(NOW)).run(legacy);
    for (const row of rows) expect(row).toMatchObject({ responseOverdue: 0, resolutionOverdue: 0, overdue: 0 });
  });

  it('workload: open and overdue tickets per agent, ignoring finished tickets and other agents', () => {
    const rows = Object.fromEntries(run(buildWorkloadPipeline([agent1, agent2, agent3], NOW)).map((r) => [String(r._id), r]));
    expect(rows[agent1.toString()]).toMatchObject({ open: 4, overdue: 3 }); // A, B, C, J (F resolved is excluded)
    expect(rows[agent2.toString()]).toMatchObject({ open: 2, overdue: 1 }); // D, E
    expect(rows[agent3.toString()]).toBeUndefined(); // nothing assigned: no row
  });

  it('workload only reports the agents asked for', () => {
    const rows = run(buildWorkloadPipeline([agent2], NOW));
    expect(rows.map((r) => String(r._id))).toEqual([agent2.toString()]);
  });
});
