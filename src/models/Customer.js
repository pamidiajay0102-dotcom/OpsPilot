const mongoose = require('mongoose');

// The people (or companies) who raise tickets. They are NOT users of this system and cannot log in.
const customerSchema = new mongoose.Schema({
  name: { type: String, required: [true, 'name is required'], trim: true, maxlength: 100 },
  email: {
    type: String,
    required: [true, 'email is required'],
    unique: true,
    lowercase: true,
    trim: true,
    match: [/^\S+@\S+\.\S+$/, 'email is not valid'],
  },
  phone: { type: String, trim: true, maxlength: 30, default: '' },
  company: { type: String, trim: true, maxlength: 100, default: '' },
  notes: { type: String, trim: true, maxlength: 2000, default: '' },
  // Deactivated customers keep their history but cannot be linked to new tickets.
  isActive: { type: Boolean, default: true },
});

module.exports = mongoose.model('Customer', customerSchema);
