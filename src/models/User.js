const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');

const ROLES = Object.freeze({ ADMIN: 'admin', AGENT: 'agent' });
const BCRYPT_ROUNDS = 10;

const userSchema = new mongoose.Schema({
  name: { type: String, required: [true, 'name is required'], trim: true, maxlength: 100 },
  email: {
    type: String,
    required: [true, 'email is required'],
    unique: true,
    lowercase: true,
    trim: true,
    match: [/^\S+@\S+\.\S+$/, 'email is not valid'],
  },
  // select:false keeps the hash out of every query unless explicitly requested with .select('+password').
  password: {
    type: String,
    required: [true, 'password is required'],
    minlength: [8, 'password must be at least 8 characters'],
    select: false,
  },
  role: { type: String, enum: Object.values(ROLES), default: ROLES.AGENT },
  isActive: { type: Boolean, default: true },
  // Set when an existing account's password changes, so tokens issued earlier stop working.
  passwordChangedAt: { type: Date },
});

// Hash on save, but only when the password actually changed (otherwise we'd re-hash a hash).
userSchema.pre('save', async function hashPassword() {
  if (!this.isModified('password')) return;
  this.password = await bcrypt.hash(this.password, BCRYPT_ROUNDS);
  if (!this.isNew) this.passwordChangedAt = new Date();
});

userSchema.methods.comparePassword = function comparePassword(candidate) {
  return bcrypt.compare(candidate, this.password);
};

// Explicit allow-list of fields that may leave the server. Use this instead of res.json(user).
userSchema.methods.toPublic = function toPublic() {
  return { id: this.id, name: this.name, email: this.email, role: this.role, isActive: this.isActive };
};

const User = mongoose.model('User', userSchema);

module.exports = User;
module.exports.ROLES = ROLES;
