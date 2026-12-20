const path = require('path');
const dotenv = require('dotenv');
const jwt = require('jsonwebtoken');

// Load .env from the project root. Real environment variables always win over the file.
dotenv.config({ path: path.resolve(__dirname, '../../.env'), quiet: true });

const NODE_ENV = process.env.NODE_ENV || 'development';

const required = ['MONGODB_URI', 'JWT_SECRET'];
const missing = required.filter((key) => !process.env[key]);
if (missing.length > 0) {
  // Fail fast: a server that boots with a half-configured environment fails in confusing ways later.
  throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
}

const port = Number.parseInt(process.env.PORT || '5000', 10);
if (Number.isNaN(port) || port < 0 || port > 65535) {
  throw new Error(`PORT must be a number between 0 and 65535, got "${process.env.PORT}"`);
}

// A short secret makes tokens guessable offline, so refuse to start with one.
if (process.env.JWT_SECRET.length < 32) {
  throw new Error('JWT_SECRET must be at least 32 characters long');
}

// A bad JWT_EXPIRES_IN would otherwise boot fine and then make every login fail with a 500.
const jwtExpiresIn = process.env.JWT_EXPIRES_IN || '1d';
try {
  jwt.sign({}, 'x'.repeat(32), { expiresIn: jwtExpiresIn });
} catch (err) {
  throw new Error(`JWT_EXPIRES_IN is not valid ("${jwtExpiresIn}"): use seconds or a span like "1d", "12h"`);
}

module.exports = Object.freeze({
  NODE_ENV,
  isProduction: NODE_ENV === 'production',
  isTest: NODE_ENV === 'test',
  // Stack traces go to clients only when NODE_ENV was set on purpose to something other than production.
  // If it is simply missing, a forgotten variable must not leak internals.
  exposeStack: Boolean(process.env.NODE_ENV) && NODE_ENV !== 'production',
  PORT: port,
  MONGODB_URI: process.env.MONGODB_URI,
  // CLIENT_URL is accepted as the friendlier name for the single frontend origin.
  CORS_ORIGIN: process.env.CORS_ORIGIN || process.env.CLIENT_URL || '*',
  JWT_SECRET: process.env.JWT_SECRET,
  JWT_EXPIRES_IN: jwtExpiresIn,
});
