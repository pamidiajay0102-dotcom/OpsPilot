const mongoose = require('mongoose');
const { connectDB, disconnectDB } = require('../src/config/db');

afterEach(() => jest.restoreAllMocks());

describe('database connection helpers', () => {
  it('enables strictQuery globally', () => {
    expect(mongoose.get('strictQuery')).toBe(true);
  });

  it('connects with the configured URI and a short server-selection timeout', async () => {
    const connect = jest.spyOn(mongoose, 'connect').mockResolvedValue(mongoose);
    jest.spyOn(console, 'log').mockImplementation(() => {});

    const conn = await connectDB();

    expect(connect).toHaveBeenCalledWith(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
    expect(conn).toBe(mongoose.connection);
  });

  it('attaches the connection listeners only once', async () => {
    jest.spyOn(mongoose, 'connect').mockResolvedValue(mongoose);
    jest.spyOn(console, 'log').mockImplementation(() => {});
    const on = jest.spyOn(mongoose.connection, 'on');

    await connectDB();
    await connectDB();

    expect(on).not.toHaveBeenCalled(); // already attached by the first test in this file
  });

  it('logs connection errors without throwing', () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
    mongoose.connection.emit('error', new Error('boom'));
    expect(spy).toHaveBeenCalledWith('[db] MongoDB error:', 'boom');
  });

  it('disconnects through mongoose', async () => {
    const disconnect = jest.spyOn(mongoose, 'disconnect').mockResolvedValue();
    await disconnectDB();
    expect(disconnect).toHaveBeenCalledTimes(1);
  });

  // This one is NOT stubbed: it drives the real MongoDB driver at a closed port and checks that startup
  // fails fast with an error instead of hanging. It needs no database, only the loopback interface.
  it('rejects quickly when the server is unreachable (real driver, no stub)', async () => {
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const started = Date.now();
    await expect(connectDB()).rejects.toThrow();
    expect(Date.now() - started).toBeLessThan(10000);
    await mongoose.disconnect().catch(() => {});
  }, 20000);
});
