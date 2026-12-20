const AppError = require('./AppError');

const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_DAYS = 30;
const MAX_DAYS = 365;

/**
 * Reads ?days=N and turns it into a reporting window of N whole UTC days that ends today.
 * `?days=7` means today and the six days before it, starting at 00:00 UTC, so a daily chart always has
 * exactly N points and the first day is never a partial one.
 */
function parseRange(query, now = new Date()) {
  let days = DEFAULT_DAYS;
  if (query.days !== undefined) {
    const raw = query.days;
    if (typeof raw !== 'string' || !/^\d+$/.test(raw) || Number(raw) < 1 || Number(raw) > MAX_DAYS) {
      throw new AppError(`days must be a whole number between 1 and ${MAX_DAYS}`, 400);
    }
    days = Number(raw);
  }
  const startOfTodayUtc = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return { days, from: new Date(startOfTodayUtc - (days - 1) * DAY_MS), to: now };
}

// ['2026-03-01', '2026-03-02', ...] for every day in the range, so charts have no gaps.
function listDays(from, days) {
  return Array.from({ length: days }, (_, i) => new Date(from.getTime() + i * DAY_MS).toISOString().slice(0, 10));
}

const round = (value, places = 2) => {
  if (value === null || value === undefined || Number.isNaN(value)) return null;
  const f = 10 ** places;
  return Math.round(value * f) / f;
};

// met / (met + breached) as a percentage with one decimal; null when there is nothing to measure.
function rate(met, breached) {
  const total = met + breached;
  return total === 0 ? null : round((met / total) * 100, 1);
}

module.exports = { parseRange, listDays, round, rate, DAY_MS, DEFAULT_DAYS, MAX_DAYS };
