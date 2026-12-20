/**
 * Test harness: makes the models' query methods run against in-memory RECORDS instead of a database.
 *
 * The controllers are the real ones and the queries are the exact filter / pipeline objects they build; only
 * the final "send to MongoDB" step is replaced by `mingo`, a MongoDB query-language engine. So what comes back
 * is computed from the records, and changes when the records change.
 */
const { Query, Aggregator } = require('mingo');
const Ticket = require('../src/models/Ticket');
const User = require('../src/models/User');
const Customer = require('../src/models/Customer');

// A chainable, awaitable stand-in for a Mongoose query that really sorts, skips and limits.
function cursorQuery(records, filter, Model) {
  const cursor = new Query(filter || {}).find(records);
  const q = {
    sort: (spec) => { cursor.sort(spec); return q; },
    skip: (n) => { cursor.skip(n); return q; },
    limit: (n) => { cursor.limit(n); return q; },
    populate: () => q,
    select: () => q,
    then: (resolve, reject) => Promise.resolve(cursor.all().map((r) => Model.hydrate(r))).then(resolve, reject),
  };
  return q;
}

const count = (records, filter) => new Query(filter || {}).find(records).all().length;

function installFakeDb(jest, { tickets = [], users = [], customers = [] }) {
  jest.spyOn(Ticket, 'aggregate').mockImplementation((pipeline) => Promise.resolve(new Aggregator(pipeline).run(tickets)));
  jest.spyOn(Ticket, 'countDocuments').mockImplementation((f) => Promise.resolve(count(tickets, f)));
  jest.spyOn(Ticket, 'find').mockImplementation((f) => cursorQuery(tickets, f, Ticket));
  jest.spyOn(User, 'countDocuments').mockImplementation((f) => Promise.resolve(count(users, f)));
  jest.spyOn(User, 'find').mockImplementation((f) => cursorQuery(users, f, User));
  jest.spyOn(Customer, 'countDocuments').mockImplementation((f) => Promise.resolve(count(customers, f)));
}

/**
 * Checks a value against a contract, EXACTLY: no missing keys and no extra keys, at every level.
 *   'string' | 'number' | 'boolean' | 'null' | 'date' (an ISO string) | 'a|b' (either)
 *   { key: contract }  an object with exactly these keys
 *   [contract]         an array whose every element matches
 * Returns a list of problems (empty = conforms).
 */
function conforms(value, contract, path = '$') {
  const problems = [];
  if (typeof contract === 'string') {
    const ok = contract.split('|').some((type) => {
      if (type === 'null') return value === null;
      if (type === 'date') return typeof value === 'string' && !Number.isNaN(Date.parse(value)) && /^\d{4}-\d\d-\d\dT/.test(value);
      return typeof value === type; // eslint-disable-line valid-typeof
    });
    if (!ok) problems.push(`${path}: expected ${contract}, got ${value === null ? 'null' : typeof value} (${JSON.stringify(value)})`);
  } else if (Array.isArray(contract)) {
    if (!Array.isArray(value)) problems.push(`${path}: expected an array`);
    else value.forEach((item, i) => problems.push(...conforms(item, contract[0], `${path}[${i}]`)));
  } else {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return [`${path}: expected an object`];
    const want = Object.keys(contract).sort();
    const have = Object.keys(value).sort();
    for (const k of want) if (!have.includes(k)) problems.push(`${path}.${k}: missing`);
    for (const k of have) if (!want.includes(k)) problems.push(`${path}.${k}: unexpected extra key`);
    for (const k of want) if (k in value) problems.push(...conforms(value[k], contract[k], `${path}.${k}`));
  }
  return problems;
}

module.exports = { installFakeDb, conforms };
