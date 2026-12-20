const mongoose = require('mongoose');
const baseSchemaPlugin = require('./baseSchema');

// Registered globally, so it must run BEFORE any model is compiled.
mongoose.plugin(baseSchemaPlugin);

/**
 * Central model registry.
 */
module.exports = {
  User: require('./User'),
  Customer: require('./Customer'),
  Ticket: require('./Ticket'),
  Message: require('./Message'),
  Activity: require('./Activity'),
  Counter: require('./Counter'),
  ResponseTemplate: require('./ResponseTemplate'),
};
