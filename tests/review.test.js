// Regression tests for bugs confirmed during the backend code review.
// Each one was first reproduced with a probe against the unfixed code (see docs/REVIEW.md).
const request = require('supertest');
const jwt = require('jsonwebtoken');
const app = require('../src/app');
const User = require('../src/models/User');
const { makeUser, mockUserStore, bearer } = require('./helpers');

afterEach(() => jest.restoreAllMocks());

function loadEnvModule() {
  let mod;
  jest.isolateModules(() => {
    jest.doMock('dotenv', () => ({ config: jest.fn() }));
    mod = require('../src/config/env');
  });
  return mod;
}

function loadHandlerWithNodeEnv(value) {
  let handler;
  jest.isolateModules(() => {
    jest.doMock('dotenv', () => ({ config: jest.fn() }));
    if (value === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = value;
    handler = require('../src/middleware/errorHandler');
  });
  return handler;
}

describe('malformed URL escape sequences', () => {
  it('returns 400 (not 500) and does not leak the decoder internals', async () => {
    const admin = makeUser({ role: 'admin', email: 'admin@example.com' });
    mockUserStore([admin]);
    const res = await request(app).get('/api/tickets/%E0%A4%A').set('Authorization', bearer(admin));
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ status: 'error', message: 'Malformed URL' });
  });
});

describe('JWT_EXPIRES_IN validation', () => {
  const original = { ...process.env };
  afterEach(() => {
    process.env = { ...original };
  });

  it('refuses to start with a value jsonwebtoken cannot use', () => {
    process.env.JWT_EXPIRES_IN = 'abc';
    expect(() => loadEnvModule()).toThrow(/JWT_EXPIRES_IN/);
  });

  it.each(['1d', '12h', '3600'])('accepts %s', (value) => {
    process.env.JWT_EXPIRES_IN = value;
    expect(loadEnvModule().JWT_EXPIRES_IN).toBe(value);
  });

  it('defaults to 1d', () => {
    delete process.env.JWT_EXPIRES_IN;
    expect(loadEnvModule().JWT_EXPIRES_IN).toBe('1d');
  });
});

describe('stack traces in error responses', () => {
  const original = { ...process.env };
  afterEach(() => {
    process.env = { ...original };
  });

  function runHandler(value) {
    const { errorHandler } = loadHandlerWithNodeEnv(value);
    const res = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    jest.spyOn(console, 'error').mockImplementation(() => {});
    errorHandler(new Error('secret internals'), {}, res, () => {});
    return res.json.mock.calls[0][0];
  }

  it('omits the stack when NODE_ENV is unset (a forgotten variable must not leak)', () => {
    expect(runHandler(undefined).stack).toBeUndefined();
  });

  it('omits the stack in production', () => {
    expect(runHandler('production').stack).toBeUndefined();
  });

  it('includes the stack when NODE_ENV is explicitly development', () => {
    expect(runHandler('development').stack).toContain('secret internals');
  });
});

describe('page number bounds', () => {
  it.each(['99999999999999999999', '9007199254740993'])('rejects page=%s with 400', async (page) => {
    const admin = makeUser({ role: 'admin', email: 'admin@example.com' });
    mockUserStore([admin]);
    const res = await request(app).get(`/api/agents?page=${page}`).set('Authorization', bearer(admin));
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('page is too large');
  });
});

describe('tokens issued before a password change', () => {
  // Saves an existing (non-new) user with the database write stubbed out, so the real pre-save hook runs.
  async function changePassword(user, newPassword) {
    jest.spyOn(User.collection, 'updateOne').mockResolvedValue({ matchedCount: 1, modifiedCount: 1 });
    user.set({ password: newPassword });
    await user.save();
  }

  function existingUser() {
    const doc = User.hydrate({ _id: makeUser()._id, name: 'Agent', email: 'agent@example.com', role: 'agent', isActive: true, password: 'x'.repeat(60) });
    return doc;
  }

  it('records passwordChangedAt when an existing account password changes', async () => {
    const user = existingUser();
    expect(user.passwordChangedAt).toBeUndefined();
    await changePassword(user, 'Brand-New-Pass-9');
    expect(user.passwordChangedAt).toBeInstanceOf(Date);
    expect(user.password).not.toBe('Brand-New-Pass-9'); // still hashed
  });

  it('does not set passwordChangedAt for a brand-new account', async () => {
    const user = makeUser();
    jest.spyOn(User.collection, 'insertOne').mockResolvedValue({ acknowledged: true });
    await user.save();
    expect(user.passwordChangedAt).toBeUndefined();
  });

  it('does not set it when other fields change', async () => {
    const user = existingUser();
    jest.spyOn(User.collection, 'updateOne').mockResolvedValue({ matchedCount: 1, modifiedCount: 1 });
    user.set({ name: 'Renamed' });
    await user.save();
    expect(user.passwordChangedAt).toBeUndefined();
  });

  it('rejects an older token with 401 and accepts one issued after the change', async () => {
    const user = makeUser({ email: 'agent@example.com' });
    mockUserStore([user]);
    const changedAt = new Date();
    user.passwordChangedAt = changedAt;
    const sec = Math.floor(changedAt.getTime() / 1000);
    const sign = (iat) => jwt.sign({ sub: user.id, iat }, process.env.JWT_SECRET, { algorithm: 'HS256', expiresIn: '1h' });

    const old = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${sign(sec - 60)}`);
    expect(old.status).toBe(401);
    expect(old.body.message).toBe('Invalid token');

    const fresh = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${sign(sec + 1)}`);
    expect(fresh.status).toBe(200);
  });

  it('still accepts tokens for users who never changed their password', async () => {
    const user = makeUser({ email: 'agent@example.com' });
    mockUserStore([user]);
    const res = await request(app).get('/api/auth/me').set('Authorization', bearer(user));
    expect(res.status).toBe(200);
  });
});
