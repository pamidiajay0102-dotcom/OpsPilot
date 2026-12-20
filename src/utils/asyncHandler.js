// Express 5 already forwards rejected promises to the error handler, but this keeps handlers
// safe if the framework is ever downgraded and makes the intent explicit.
module.exports = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
