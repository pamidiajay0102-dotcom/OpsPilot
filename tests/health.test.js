const request = require('supertest');
const mongoose = require('mongoose');
const app = require('../src/app');

// readyState is a non-configurable getter on the connection, so jest.spyOn can't wrap it.
// Shadow it with an own property for the test, then remove the shadow afterwards.
function mockDbState(state) {
  Object.defineProperty(mongoose.connection, 'readyState', { value: state, configurable: true });
}

afterEach(() => {
  delete mongoose.connection.readyState;
});

describe('GET /api/health', () => {
  it('returns 200 and "ok" when the database is connected', async () => {
    mockDbState(1);
    const res = await request(app).get('/api/health');

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ status: 'ok', database: 'connected' });
    expect(typeof res.body.uptime).toBe('number');
    expect(new Date(res.body.timestamp).toString()).not.toBe('Invalid Date');
  });

  it('returns 503 and "degraded" when the database is disconnected', async () => {
    mockDbState(0);
    const res = await request(app).get('/api/health');

    expect(res.status).toBe(503);
    expect(res.body).toMatchObject({ status: 'degraded', database: 'disconnected' });
  });
});
