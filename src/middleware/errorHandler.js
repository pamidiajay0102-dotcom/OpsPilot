const http = require('http');
const mongoose = require('mongoose');
const env = require('../config/env');
const AppError = require('../utils/AppError');

// Runs when no route matched.
function notFound(req, _res, next) {
  next(new AppError(`Route not found: ${req.method} ${req.originalUrl}`, 404));
}

// Translate known library errors into AppErrors with a sensible status code.
function normalizeError(err) {
  if (err instanceof AppError) return err;

  if (err instanceof mongoose.Error.ValidationError) {
    const details = Object.values(err.errors).map((e) => ({ field: e.path, message: e.message }));
    return new AppError('Validation failed', 400, details);
  }

  if (err instanceof mongoose.Error.CastError) {
    return new AppError(`Invalid value for "${err.path}"`, 400);
  }

  if (err && err.code === 11000) {
    const fields = Object.keys(err.keyValue || {});
    return new AppError(`Duplicate value for: ${fields.join(', ') || 'unique field'}`, 409);
  }

  // express.json() throws this on malformed request bodies.
  if (err && err.type === 'entity.parse.failed') {
    return new AppError('Malformed JSON in request body', 400);
  }

  if (err && err.type === 'entity.too.large') {
    return new AppError('Request body too large', 413);
  }

  // Other client errors raised by Express itself (e.g. a malformed %-escape in the URL is a URIError with
  // status 400, an unsupported charset is 415). Only the standard status text is returned, never internals.
  if (err && Number.isInteger(err.status) && err.status >= 400 && err.status < 500) {
    return new AppError(err instanceof URIError ? 'Malformed URL' : http.STATUS_CODES[err.status] || 'Bad request', err.status);
  }

  return null;
}

// Express recognises error handlers by their 4-argument signature, so `next` must stay.
// eslint-disable-next-line no-unused-vars
function errorHandler(err, _req, res, _next) {
  const known = normalizeError(err);

  if (!known) {
    console.error('[error] Unhandled error:', err);
  }

  const statusCode = known ? known.statusCode : 500;
  const body = {
    status: 'error',
    // Never leak internals of unexpected errors to clients.
    message: known ? known.message : 'Internal server error',
  };

  if (known && known.details) body.details = known.details;
  if (env.exposeStack && err && err.stack) body.stack = err.stack;

  res.status(statusCode).json(body);
}

module.exports = { notFound, errorHandler };
