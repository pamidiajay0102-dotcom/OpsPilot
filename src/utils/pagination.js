const AppError = require('./AppError');

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

function parsePositiveInt(raw, name, fallback, max) {
  if (raw === undefined || raw === '') return fallback;
  if (typeof raw !== 'string' || !/^\d+$/.test(raw) || Number(raw) < 1) {
    throw new AppError(`${name} must be a positive integer`, 400);
  }
  const value = Number(raw);
  if (max && value > max) throw new AppError(`${name} must be at most ${max}`, 400);
  return value;
}

// Reads ?page and ?limit. Bad values are a 400 rather than silently "fixed", so clients notice mistakes.
function parsePagination(query) {
  const page = parsePositiveInt(query.page, 'page', 1);
  const limit = parsePositiveInt(query.limit, 'limit', DEFAULT_LIMIT, MAX_LIMIT);
  const skip = (page - 1) * limit;
  // Beyond 2^53 the arithmetic silently loses precision, so such a page can never be addressed correctly.
  if (!Number.isSafeInteger(skip)) throw new AppError('page is too large', 400);
  return { page, limit, skip };
}

function buildPagination({ page, limit }, total) {
  const totalPages = Math.max(1, Math.ceil(total / limit));
  return { page, limit, total, totalPages, hasNext: page < totalPages, hasPrev: page > 1 };
}

module.exports = { parsePagination, buildPagination, DEFAULT_LIMIT, MAX_LIMIT };
