const express = require('express');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const app = require('../src/app');
const { authenticate, authorize } = require('../src/middleware/auth');
const { notFound, errorHandler } = require('../src/middleware/errorHandler');
const { verifyToken } = require('../src/utils/token');
const { PASSWORD, makeUser, mockUserStore, bearer } = require('./helpers');

const SECRET = process.env.JWT_SECRET;

let admin;
let agent;
let inactive;

beforeEach(() => {
  admin = makeUser({ name: 'Admin', email: 'admin@example.com', role: 'admin' });
  agent = makeUser({ name: 'Agent', email: 'agent@example.com', role: 'agent' });
  inactive = makeUser({ name: 'Gone', email: 'gone@example.com', isActive: false });
  mockUserStore([admin, agent, inactive]);
});

afterEach(() => jest.restoreAllMocks());

describe('POST /api/auth/login', () => {
  it('logs in with valid credentials and returns a token and the public user', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: 'admin@example.com', password: PASSWORD });

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('success');
    expect(res.body.user).toEqual({
      id: admin.id,
      name: 'Admin',
      email: 'admin@example.com',
      role: 'admin',
      isActive: true,
    });
    expect(verifyToken(res.body.token).sub).toBe(admin.id);
  });

  it('never exposes the password hash', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: 'admin@example.com', password: PASSWORD });
    expect(JSON.stringify(res.body)).not.toMatch(/password|\$2[aby]\$/);
  });

  it('ignores email case and surrounding whitespace', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: '  AGENT@Example.com ', password: PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body.user.role).toBe('agent');
  });

  it('rejects a wrong password with 401', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: 'admin@example.com', password: 'wrong-password' });
    expect(res.status).toBe(401);
    expect(res.body.message).toBe('Invalid email or password');
    expect(res.body.token).toBeUndefined();
  });

  it('gives the same 401 for an unknown email, so emails cannot be enumerated', async () => {
    const wrongPw = await request(app).post('/api/auth/login').send({ email: 'admin@example.com', password: 'nope-nope-nope' });
    const unknown = await request(app).post('/api/auth/login').send({ email: 'nobody@example.com', password: PASSWORD });
    expect(unknown.status).toBe(401);
    expect(unknown.body.message).toBe(wrongPw.body.message);
  });

  it('rejects a deactivated user even with the correct password', async () => {
    const res = await request(app).post('/api/auth/login').send({ email: 'gone@example.com', password: PASSWORD });
    expect(res.status).toBe(401);
    expect(res.body.message).toBe('Invalid email or password');
  });

  it.each([
    ['no body', undefined],
    ['missing password', { email: 'admin@example.com' }],
    ['missing email', { password: PASSWORD }],
    ['empty strings', { email: '', password: '' }],
  ])('returns 400 for %s', async (_name, body) => {
    const req = request(app).post('/api/auth/login');
    const res = await (body ? req.send(body) : req);
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('email and password are required');
  });

  it('returns 400 for non-string values (blocks NoSQL operator injection)', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ email: { $ne: null }, password: { $ne: null } });
    expect(res.status).toBe(400);
  });
});

describe('GET /api/auth/me', () => {
  it('returns the current user for a valid token', async () => {
    const res = await request(app).get('/api/auth/me').set('Authorization', bearer(agent));
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ id: agent.id, email: 'agent@example.com', role: 'agent' });
    expect(res.body.user.password).toBeUndefined();
  });

  it('returns 401 when no Authorization header is sent', async () => {
    const res = await request(app).get('/api/auth/me');
    expect(res.status).toBe(401);
    expect(res.body.message).toBe('Authentication required');
  });

  it('returns 401 for a non-Bearer scheme', async () => {
    const token = bearer(agent).split(' ')[1];
    const res = await request(app).get('/api/auth/me').set('Authorization', `Basic ${token}`);
    expect(res.status).toBe(401);
  });

  it('returns 401 for a garbage token', async () => {
    const res = await request(app).get('/api/auth/me').set('Authorization', 'Bearer not.a.token');
    expect(res.status).toBe(401);
    expect(res.body.message).toBe('Invalid token');
  });

  it('returns 401 for a token signed with a different secret', async () => {
    const forged = jwt.sign({ sub: admin.id }, 'some-other-secret-some-other-secret-12', { algorithm: 'HS256' });
    const res = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${forged}`);
    expect(res.status).toBe(401);
  });

  it('returns 401 for an unsigned "alg: none" token', async () => {
    const enc = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const unsigned = `${enc({ alg: 'none', typ: 'JWT' })}.${enc({ sub: admin.id })}.`;
    const res = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${unsigned}`);
    expect(res.status).toBe(401);
  });

  it('returns 401 with "Token expired" for an expired token', async () => {
    const expired = jwt.sign({ sub: agent.id }, SECRET, { algorithm: 'HS256', expiresIn: -10 });
    const res = await request(app).get('/api/auth/me').set('Authorization', `Bearer ${expired}`);
    expect(res.status).toBe(401);
    expect(res.body.message).toBe('Token expired');
  });

  it('returns 401 when the token belongs to a user that no longer exists', async () => {
    const header = bearer(agent);
    mockUserStore([admin]); // agent removed from the "database"
    const res = await request(app).get('/api/auth/me').set('Authorization', header);
    expect(res.status).toBe(401);
  });

  it('returns 401 when the user was deactivated after the token was issued', async () => {
    const header = bearer(agent);
    agent.isActive = false;
    const res = await request(app).get('/api/auth/me').set('Authorization', header);
    expect(res.status).toBe(401);
  });
});

describe('role-based authorization', () => {
  // A small app wired to the REAL middleware, with one admin-only and one shared route.
  function buildRoleApp() {
    const a = express();
    a.get('/admin-only', authenticate, authorize('admin'), (_req, res) => res.json({ ok: 'admin area' }));
    a.get('/staff', authenticate, authorize('admin', 'agent'), (req, res) => res.json({ ok: req.user.role }));
    a.use(notFound);
    a.use(errorHandler);
    return a;
  }

  it('lets an admin into the admin-only route', async () => {
    const res = await request(buildRoleApp()).get('/admin-only').set('Authorization', bearer(admin));
    expect(res.status).toBe(200);
  });

  it('forbids an agent from the admin-only route with 403', async () => {
    const res = await request(buildRoleApp()).get('/admin-only').set('Authorization', bearer(agent));
    expect(res.status).toBe(403);
    expect(res.body.message).toBe('You do not have permission to perform this action');
  });

  it('lets an agent into a route that allows agents', async () => {
    const res = await request(buildRoleApp()).get('/staff').set('Authorization', bearer(agent));
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe('agent');
  });

  it('returns 401 (not 403) when there is no token at all', async () => {
    const res = await request(buildRoleApp()).get('/admin-only');
    expect(res.status).toBe(401);
  });

  it('applies a role change immediately, even to tokens already issued', async () => {
    const header = bearer(admin);
    admin.role = 'agent'; // demoted after the token was issued
    const res = await request(buildRoleApp()).get('/admin-only').set('Authorization', header);
    expect(res.status).toBe(403);
  });
});
