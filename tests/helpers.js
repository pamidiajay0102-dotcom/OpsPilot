require('../src/models'); // registers the global schema plugin before any model compiles
const bcrypt = require('bcryptjs');
const User = require('../src/models/User');
const Ticket = require('../src/models/Ticket');
const { signToken } = require('../src/utils/token');

const PASSWORD = 'Correct-Horse-1';

// Builds an in-memory User document (never saved) with a real bcrypt hash.
// Low cost factor keeps tests fast; the algorithm is the same one the app uses.
function makeUser(overrides = {}) {
  return new User({
    name: 'Test User',
    email: 'user@example.com',
    password: bcrypt.hashSync(PASSWORD, 4),
    role: 'agent',
    ...overrides,
  });
}

// Replaces the two User lookups the auth code uses with an in-memory list.
function mockUserStore(users) {
  jest.spyOn(User, 'findOne').mockImplementation((query) => ({
    select: () => Promise.resolve(users.find((u) => u.email === query.email) || null),
  }));
  jest.spyOn(User, 'findById').mockImplementation((id) =>
    Promise.resolve(users.find((u) => u.id === id) || null)
  );
}

const bearer = (user) => `Bearer ${signToken(user.id)}`;

// A stand-in for a Mongoose Query: chainable (sort/skip/limit/populate record their arguments)
// and awaitable, resolving to `result`.
function query(result) {
  const q = { calls: {} };
  for (const method of ['sort', 'skip', 'limit', 'populate', 'select']) {
    q[method] = jest.fn((...args) => {
      q.calls[method] = [...(q.calls[method] || []), args];
      return q;
    });
  }
  q.then = (resolve, reject) => Promise.resolve(result).then(resolve, reject);
  return q;
}

// An in-memory (never saved) ticket document.
function makeTicket(overrides = {}) {
  return new Ticket({
    ticketNumber: 1,
    title: 'Printer is on fire',
    description: 'Smoke is coming out of the office printer.',
    requester: { name: 'Casey Customer', email: 'casey@customer.com' },
    createdBy: overrides.createdBy,
    ...overrides,
  });
}

module.exports = { PASSWORD, makeUser, mockUserStore, bearer, query, makeTicket };
