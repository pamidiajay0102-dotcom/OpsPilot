const AppError = require('./AppError');
const { TICKET_STATUSES, TICKET_PRIORITIES } = require('../models/Ticket');

const ID_PATTERN = /^[a-f0-9]{24}$/i;
const EMAIL_PATTERN = /^\S+@\S+\.\S+$/;

const isValidId = (value) => typeof value === 'string' && ID_PATTERN.test(value);

function assertValidId(value, label = 'id') {
  if (!isValidId(value)) throw new AppError(`Invalid ${label}`, 400);
}

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function fail(errors) {
  throw new AppError('Validation failed', 400, errors);
}

function checkString(errors, field, value, { min = 1, max }) {
  if (typeof value !== 'string') {
    errors.push({ field, message: `${field} must be a string` });
    return undefined;
  }
  const trimmed = value.trim();
  if (trimmed.length < min) {
    errors.push({ field, message: min === 1 ? `${field} must not be empty` : `${field} must be at least ${min} characters` });
  } else if (trimmed.length > max) {
    errors.push({ field, message: `${field} must be at most ${max} characters` });
  }
  return trimmed;
}

function checkEnum(errors, field, value, allowed) {
  if (!allowed.includes(value)) {
    errors.push({ field, message: `${field} must be one of: ${allowed.join(', ')}` });
  }
  return value;
}

/**
 * Validates and cleans the body of POST /tickets (partial = false) or PATCH /tickets/:id (partial = true).
 * Only whitelisted fields are copied out, so clients cannot set ticketNumber, assignee, createdBy, etc.
 */
function validateTicketInput(body, { partial }) {
  if (!isPlainObject(body)) fail([{ field: 'body', message: 'Request body must be a JSON object' }]);

  const errors = [];
  const clean = {};
  const has = (key) => body[key] !== undefined;

  if (!partial || has('title')) {
    if (!has('title')) errors.push({ field: 'title', message: 'title is required' });
    else clean.title = checkString(errors, 'title', body.title, { min: 3, max: 200 });
  }

  if (!partial || has('description')) {
    if (!has('description')) errors.push({ field: 'description', message: 'description is required' });
    else clean.description = checkString(errors, 'description', body.description, { min: 1, max: 5000 });
  }

  if (has('status')) clean.status = checkEnum(errors, 'status', body.status, TICKET_STATUSES);
  if (has('priority')) clean.priority = checkEnum(errors, 'priority', body.priority, TICKET_PRIORITIES);

  // Creating a ticket for a managed customer: the requester is copied from the customer record, so a
  // client-supplied requester is ignored in that case.
  if (!partial && has('customerId')) {
    if (!isValidId(body.customerId)) errors.push({ field: 'customerId', message: 'customerId must be a valid id' });
    else clean.customerId = body.customerId;
  }

  if (partial ? has('requester') : !has('customerId')) {
    if (!isPlainObject(body.requester)) {
      errors.push({ field: 'requester', message: 'requester must be an object with name and email' });
    } else {
      const { name, email } = body.requester;
      const requester = {};
      if (!partial || name !== undefined) requester.name = checkString(errors, 'requester.name', name ?? '', { min: 1, max: 100 });
      if (!partial || email !== undefined) {
        requester.email = checkString(errors, 'requester.email', email ?? '', { min: 1, max: 254 });
        if (typeof requester.email === 'string' && requester.email && !EMAIL_PATTERN.test(requester.email)) {
          errors.push({ field: 'requester.email', message: 'requester.email is not a valid email' });
        }
        if (typeof requester.email === 'string') requester.email = requester.email.toLowerCase();
      }
      clean.requester = requester;
    }
  }

  if (errors.length > 0) fail(errors);
  if (partial && Object.keys(clean).length === 0) {
    fail([{ field: 'body', message: 'Provide at least one of: title, description, status, priority, requester' }]);
  }
  return clean;
}

function validateMessageInput(body) {
  if (!isPlainObject(body)) fail([{ field: 'body', message: 'Request body must be a JSON object' }]);
  const errors = [];
  const clean = {};

  if (body.body === undefined) errors.push({ field: 'body', message: 'body is required' });
  else clean.body = checkString(errors, 'body', body.body, { min: 1, max: 5000 });

  if (body.isInternal !== undefined) {
    if (typeof body.isInternal !== 'boolean') errors.push({ field: 'isInternal', message: 'isInternal must be a boolean' });
    else clean.isInternal = body.isInternal;
  }

  if (errors.length > 0) fail(errors);
  return clean;
}

function checkEmail(errors, field, value) {
  const email = checkString(errors, field, value ?? '', { min: 1, max: 254 });
  if (typeof email === 'string' && email && !EMAIL_PATTERN.test(email)) {
    errors.push({ field, message: `${field} is not a valid email` });
  }
  return typeof email === 'string' ? email.toLowerCase() : email;
}

/**
 * Body of POST /customers (partial = false) or PATCH /customers/:id (partial = true).
 * Only whitelisted fields are copied out.
 */
function validateCustomerInput(body, { partial }) {
  if (!isPlainObject(body)) fail([{ field: 'body', message: 'Request body must be a JSON object' }]);
  const errors = [];
  const clean = {};
  const has = (key) => body[key] !== undefined;

  if (!partial || has('name')) {
    if (!has('name')) errors.push({ field: 'name', message: 'name is required' });
    else clean.name = checkString(errors, 'name', body.name, { min: 1, max: 100 });
  }
  if (!partial || has('email')) {
    if (!has('email')) errors.push({ field: 'email', message: 'email is required' });
    else clean.email = checkEmail(errors, 'email', body.email);
  }
  // Optional text fields may be cleared with an empty string.
  for (const [field, max] of [['phone', 30], ['company', 100], ['notes', 2000]]) {
    if (has(field)) clean[field] = checkString(errors, field, body[field], { min: 0, max });
  }
  if (has('isActive')) {
    if (typeof body.isActive !== 'boolean') errors.push({ field: 'isActive', message: 'isActive must be a boolean' });
    else clean.isActive = body.isActive;
  }

  if (errors.length > 0) fail(errors);
  if (partial && Object.keys(clean).length === 0) {
    fail([{ field: 'body', message: 'Provide at least one of: name, email, phone, company, notes, isActive' }]);
  }
  return clean;
}

// bcrypt only uses the first 72 bytes of a password, so longer ones would silently weaken.
const PASSWORD_MAX = 72;

/**
 * Body of POST /agents (partial = false) or PATCH /agents/:id (partial = true).
 * The role is never accepted from the client: everything created here is an agent.
 */
function validateAgentInput(body, { partial }) {
  if (!isPlainObject(body)) fail([{ field: 'body', message: 'Request body must be a JSON object' }]);
  const errors = [];
  const clean = {};
  const has = (key) => body[key] !== undefined;

  if (!partial || has('name')) {
    if (!has('name')) errors.push({ field: 'name', message: 'name is required' });
    else clean.name = checkString(errors, 'name', body.name, { min: 1, max: 100 });
  }
  if (!partial || has('email')) {
    if (!has('email')) errors.push({ field: 'email', message: 'email is required' });
    else clean.email = checkEmail(errors, 'email', body.email);
  }
  if (!partial || has('password')) {
    if (!has('password')) errors.push({ field: 'password', message: 'password is required' });
    else if (typeof body.password !== 'string') errors.push({ field: 'password', message: 'password must be a string' });
    else if (body.password.length < 8) errors.push({ field: 'password', message: 'password must be at least 8 characters' });
    else if (body.password.length > PASSWORD_MAX) errors.push({ field: 'password', message: `password must be at most ${PASSWORD_MAX} characters` });
    else clean.password = body.password; // never trimmed: spaces may be intentional
  }
  if (has('isActive')) {
    if (typeof body.isActive !== 'boolean') errors.push({ field: 'isActive', message: 'isActive must be a boolean' });
    else clean.isActive = body.isActive;
  }

  if (errors.length > 0) fail(errors);
  if (partial && Object.keys(clean).length === 0) {
    fail([{ field: 'body', message: 'Provide at least one of: name, email, password, isActive' }]);
  }
  return clean;
}

/** Body of POST /templates (partial = false) or PATCH /templates/:id (partial = true). */
function validateTemplateInput(body, { partial }) {
  if (!isPlainObject(body)) fail([{ field: 'body', message: 'Request body must be a JSON object' }]);
  const errors = [];
  const clean = {};
  const has = (key) => body[key] !== undefined;

  if (!partial || has('name')) {
    if (!has('name')) errors.push({ field: 'name', message: 'name is required' });
    else clean.name = checkString(errors, 'name', body.name, { min: 1, max: 100 });
  }
  if (!partial || has('body')) {
    if (!has('body')) errors.push({ field: 'body', message: 'body is required' });
    else clean.body = checkString(errors, 'body', body.body, { min: 1, max: 5000 });
  }
  if (has('category')) clean.category = checkString(errors, 'category', body.category, { min: 0, max: 50 });
  if (has('isActive')) {
    if (typeof body.isActive !== 'boolean') errors.push({ field: 'isActive', message: 'isActive must be a boolean' });
    else clean.isActive = body.isActive;
  }

  if (errors.length > 0) fail(errors);
  if (partial && Object.keys(clean).length === 0) {
    fail([{ field: 'body', message: 'Provide at least one of: name, body, category, isActive' }]);
  }
  return clean;
}

module.exports = {
  isValidId,
  assertValidId,
  validateTicketInput,
  validateMessageInput,
  validateCustomerInput,
  validateAgentInput,
  validateTemplateInput,
};
