const User = require('../src/models/User');
const { seedUsers, DEMO_USERS } = require('../scripts/seed');
const { makeUser } = require('./helpers');

afterEach(() => jest.restoreAllMocks());

describe('seedUsers', () => {
  it('creates one admin and two agents on an empty database', async () => {
    jest.spyOn(User, 'findOne').mockResolvedValue(null);
    const save = jest.spyOn(User.prototype, 'save').mockResolvedValue();

    const results = await seedUsers();

    expect(save).toHaveBeenCalledTimes(DEMO_USERS.length);
    expect(results.every((r) => r.created)).toBe(true);
    expect(results.map((r) => r.role).sort()).toEqual(['admin', 'agent', 'agent']);
  });

  it('is idempotent: existing users are updated, not duplicated', async () => {
    const existing = makeUser({ email: 'admin@example.com', role: 'agent', isActive: false });
    jest.spyOn(User, 'findOne').mockImplementation((q) => Promise.resolve(q.email === existing.email ? existing : null));
    jest.spyOn(User.prototype, 'save').mockResolvedValue();

    const results = await seedUsers();

    expect(results.find((r) => r.email === 'admin@example.com').created).toBe(false);
    // The existing account is restored to the demo role and re-activated.
    expect(existing.role).toBe('admin');
    expect(existing.isActive).toBe(true);
  });
});

describe('User model password handling', () => {
  it('hashes the password in the pre-save hook, and comparePassword verifies it', async () => {
    const user = new User({ name: 'Hash Me', email: 'hash@example.com', password: 'Plain-Text-1' });
    // Runs the schema's pre-save hooks directly, so no database connection is needed.
    await User.schema.s.hooks.execPre('save', user, []);

    expect(user.password).not.toBe('Plain-Text-1');
    expect(user.password).toMatch(/^\$2[aby]\$10\$/);
    expect(await user.comparePassword('Plain-Text-1')).toBe(true);
    expect(await user.comparePassword('Other-Text-1')).toBe(false);
  });

  it('rejects short passwords and bad roles at validation', async () => {
    const user = new User({ name: 'X', email: 'x@example.com', password: 'short', role: 'superuser' });
    const err = await user.validate().then(() => null, (e) => e);
    expect(err.errors.password).toBeDefined();
    expect(err.errors.role).toBeDefined();
  });
});

describe('buildSeedUsers (.env overrides)', () => {
  const { buildSeedUsers } = require('../scripts/seed');

  it('returns the demo users when nothing is set', () => {
    expect(buildSeedUsers({})).toEqual(DEMO_USERS);
  });

  it('replaces the admin and first agent credentials, lowercasing emails', () => {
    const users = buildSeedUsers({
      SEED_ADMIN_EMAIL: ' Boss@Corp.com ', SEED_ADMIN_PASSWORD: 'Strong-Admin-1',
      SEED_AGENT_EMAIL: 'agent@corp.com', SEED_AGENT_PASSWORD: 'Strong-Agent-1',
    });
    expect(users[0]).toMatchObject({ email: 'boss@corp.com', password: 'Strong-Admin-1', role: 'admin' });
    expect(users[1]).toMatchObject({ email: 'agent@corp.com', password: 'Strong-Agent-1', role: 'agent' });
    expect(users[2]).toEqual(DEMO_USERS[2]);
    expect(DEMO_USERS[0].email).toBe('admin@example.com'); // defaults are not mutated
  });

  it('refuses an email without a password and vice versa', () => {
    expect(() => buildSeedUsers({ SEED_ADMIN_EMAIL: 'a@b.co' })).toThrow(/together/);
    expect(() => buildSeedUsers({ SEED_AGENT_PASSWORD: 'Strong-Agent-1' })).toThrow(/together/);
  });
});
