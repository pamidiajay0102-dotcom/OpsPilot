const express = require('express');
const request = require('supertest');
const mongoose = require('mongoose');
const app = require('../src/app');
const AppError = require('../src/utils/AppError');
const { notFound, errorHandler } = require('../src/middleware/errorHandler');

// A tiny app with routes that throw on purpose, wired to the real error handlers.
function buildThrowingApp(makeError) {
  const a = express();
  a.get('/boom', () => {
    throw makeError();
  });
  a.use(notFound);
  a.use(errorHandler);
  return a;
}

describe('error handling', () => {
  it('returns a JSON 404 for unknown routes', async () => {
    const res = await request(app).get('/api/nope');
    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ status: 'error', message: 'Route not found: GET /api/nope' });
  });

  it('returns 400 for malformed JSON bodies', async () => {
    const res = await request(app)
      .post('/api/health')
      .set('Content-Type', 'application/json')
      .send('{"bad":');
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Malformed JSON in request body');
  });

  it('uses the status code and details of an AppError', async () => {
    const res = await request(buildThrowingApp(() => new AppError('Nope', 418, { a: 1 }))).get('/boom');
    expect(res.status).toBe(418);
    expect(res.body).toMatchObject({ status: 'error', message: 'Nope', details: { a: 1 } });
  });

  it('maps a Mongoose ValidationError to 400 with field details', async () => {
    const make = () => {
      const err = new mongoose.Error.ValidationError();
      err.addError('title', new mongoose.Error.ValidatorError({ path: 'title', message: 'title is required' }));
      return err;
    };
    const res = await request(buildThrowingApp(make)).get('/boom');
    expect(res.status).toBe(400);
    expect(res.body.details).toEqual([{ field: 'title', message: 'title is required' }]);
  });

  it('maps a Mongoose CastError to 400', async () => {
    const make = () => new mongoose.Error.CastError('ObjectId', 'abc', '_id');
    const res = await request(buildThrowingApp(make)).get('/boom');
    expect(res.status).toBe(400);
    expect(res.body.message).toBe('Invalid value for "_id"');
  });

  it('maps a duplicate key error (11000) to 409', async () => {
    const make = () => Object.assign(new Error('E11000'), { code: 11000, keyValue: { email: 'x' } });
    const res = await request(buildThrowingApp(make)).get('/boom');
    expect(res.status).toBe(409);
    expect(res.body.message).toBe('Duplicate value for: email');
  });

  it('hides the message of unexpected errors behind a generic 500', async () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const res = await request(buildThrowingApp(() => new Error('secret db password'))).get('/boom');
    expect(res.status).toBe(500);
    expect(res.body.message).toBe('Internal server error');
    // (A stack trace is included outside production by design, so only the message is checked.)
    expect(res.body.message).not.toContain('secret db password');
    spy.mockRestore();
  });
});
