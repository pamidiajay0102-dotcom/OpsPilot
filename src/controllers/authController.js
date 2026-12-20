const bcrypt = require('bcryptjs');
const User = require('../models/User');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { signToken } = require('../utils/token');

// Compared against when the email doesn't exist, so "unknown email" and "wrong password"
// take about the same time and can't be told apart by timing.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 10);

const INVALID_CREDENTIALS = 'Invalid email or password';

// POST /api/auth/login  { email, password }
const login = asyncHandler(async (req, res) => {
  const { email, password } = req.body || {};

  if (typeof email !== 'string' || typeof password !== 'string' || !email || !password) {
    throw new AppError('email and password are required', 400);
  }

  const user = await User.findOne({ email: email.trim().toLowerCase() }).select('+password');

  const passwordOk = await bcrypt.compare(password, user ? user.password : DUMMY_HASH);

  // Same message for every failure so the endpoint can't be used to discover which emails exist.
  if (!user || !passwordOk || !user.isActive) {
    throw new AppError(INVALID_CREDENTIALS, 401);
  }

  res.json({ status: 'success', token: signToken(user.id), user: user.toPublic() });
});

// GET /api/auth/me  (requires a valid token)
const me = (req, res) => {
  res.json({ status: 'success', user: req.user.toPublic() });
};

module.exports = { login, me };
