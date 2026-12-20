function loadEnvModule() {
  let mod;
  jest.isolateModules(() => {
    // Stop dotenv from reading a real .env file so the test only sees process.env.
    jest.doMock('dotenv', () => ({ config: jest.fn() }));
    mod = require('../src/config/env');
  });
  return mod;
}

describe('environment config', () => {
  const original = { ...process.env };
  afterEach(() => {
    process.env = { ...original };
  });

  it('throws when MONGODB_URI is missing', () => {
    delete process.env.MONGODB_URI;
    expect(() => loadEnvModule()).toThrow(/MONGODB_URI/);
  });

  it('throws when PORT is not a valid number', () => {
    process.env.PORT = 'abc';
    expect(() => loadEnvModule()).toThrow(/PORT/);
  });

  it('applies defaults and exposes parsed values', () => {
    delete process.env.PORT;
    const cfg = loadEnvModule();
    expect(cfg.PORT).toBe(5000);
    expect(cfg.isTest).toBe(true);
    expect(cfg.MONGODB_URI).toBe('mongodb://127.0.0.1:27017/ticketing-test');
  });
});

describe('CORS origin from the environment', () => {
  const original = { ...process.env };
  afterEach(() => {
    process.env = { ...original };
  });

  it('uses CLIENT_URL when CORS_ORIGIN is not set', () => {
    delete process.env.CORS_ORIGIN;
    process.env.CLIENT_URL = 'http://localhost:5173';
    expect(loadEnvModule().CORS_ORIGIN).toBe('http://localhost:5173');
  });

  it('prefers CORS_ORIGIN, and falls back to *', () => {
    process.env.CORS_ORIGIN = 'https://a.example';
    process.env.CLIENT_URL = 'http://localhost:5173';
    expect(loadEnvModule().CORS_ORIGIN).toBe('https://a.example');
    delete process.env.CORS_ORIGIN;
    delete process.env.CLIENT_URL;
    expect(loadEnvModule().CORS_ORIGIN).toBe('*');
  });
});
