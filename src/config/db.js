const mongoose = require('mongoose');
const env = require('./env');

mongoose.set('strictQuery', true);

let listenersAttached = false;

function attachListeners() {
  if (listenersAttached) return;
  listenersAttached = true;

  mongoose.connection.on('disconnected', () => console.warn('[db] MongoDB disconnected'));
  mongoose.connection.on('reconnected', () => console.log('[db] MongoDB reconnected'));
  mongoose.connection.on('error', (err) => console.error('[db] MongoDB error:', err.message));
}

async function connectDB() {
  attachListeners();
  await mongoose.connect(env.MONGODB_URI, {
    // Give up quickly on a bad URI/unreachable host instead of hanging for 30s.
    serverSelectionTimeoutMS: 5000,
  });
  console.log(`[db] MongoDB connected (${mongoose.connection.name})`);
  return mongoose.connection;
}

async function disconnectDB() {
  await mongoose.disconnect();
}

module.exports = { connectDB, disconnectDB };
