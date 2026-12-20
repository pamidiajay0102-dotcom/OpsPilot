const jwt = require('jsonwebtoken');
const env = require('../config/env');

const ALGORITHM = 'HS256';

// The token carries only the user id. Role and active status are re-read from the database on
// every request, so demoting or deactivating a user takes effect immediately.
function signToken(userId) {
  return jwt.sign({ sub: String(userId) }, env.JWT_SECRET, {
    algorithm: ALGORITHM,
    expiresIn: env.JWT_EXPIRES_IN,
  });
}

function verifyToken(token) {
  // Pinning the algorithm blocks "alg: none" and algorithm-confusion attacks.
  return jwt.verify(token, env.JWT_SECRET, { algorithms: [ALGORITHM] });
}

module.exports = { signToken, verifyToken };
