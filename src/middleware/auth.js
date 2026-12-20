const User = require('../models/User');
const AppError = require('../utils/AppError');
const { verifyToken } = require('../utils/token');

// Requires "Authorization: Bearer <token>". On success sets req.user to the full User document.
async function authenticate(req, _res, next) {
  try {
    const header = req.headers.authorization || '';
    const [scheme, token] = header.split(' ');
    if (scheme !== 'Bearer' || !token) {
      throw new AppError('Authentication required', 401);
    }

    let payload;
    try {
      payload = verifyToken(token);
    } catch (err) {
      const message = err.name === 'TokenExpiredError' ? 'Token expired' : 'Invalid token';
      throw new AppError(message, 401);
    }

    const user = await User.findById(payload.sub);
    // A valid token for a deleted or deactivated user must stop working.
    if (!user || !user.isActive) {
      throw new AppError('Invalid token', 401);
    }

    // Tokens issued before the last password change are dead (JWT iat is in whole seconds).
    if (user.passwordChangedAt && Math.floor(user.passwordChangedAt.getTime() / 1000) > payload.iat) {
      throw new AppError('Invalid token', 401);
    }

    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
}

// Use after authenticate: authorize('admin') or authorize('admin', 'agent').
// 401 means "we don't know who you are"; 403 means "we know, and the answer is no".
function authorize(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user) return next(new AppError('Authentication required', 401));
    if (!allowedRoles.includes(req.user.role)) {
      return next(new AppError('You do not have permission to perform this action', 403));
    }
    return next();
  };
}

module.exports = { authenticate, authorize };
