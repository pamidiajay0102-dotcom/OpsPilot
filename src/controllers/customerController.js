const mongoose = require('mongoose');
const Customer = require('../models/Customer');
const Ticket = require('../models/Ticket');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { assertValidId, validateCustomerInput } = require('../utils/validate');
const { parsePagination, buildPagination } = require('../utils/pagination');
const { buildTicketFilter, buildTicketSort, escapeRegex } = require('../utils/ticketQuery');
const { buildSlaFilter } = require('../services/slaService');
const { withUsers } = require('./ticketController');

const SORTABLE = ['name', 'email', 'company', 'createdAt'];

async function loadCustomer(rawId) {
  assertValidId(rawId, 'customer id');
  const customer = await Customer.findById(rawId);
  if (!customer) throw new AppError('Customer not found', 404);
  return customer;
}

// POST /api/customers
const createCustomer = asyncHandler(async (req, res) => {
  const clean = validateCustomerInput(req.body, { partial: false });
  const customer = new Customer(clean);
  await customer.save(); // a duplicate email is rejected by the unique index and becomes a 409
  res.status(201).json({ status: 'success', data: customer });
});

// GET /api/customers?search=&isActive=&sort=&page=&limit=
const listCustomers = asyncHandler(async (req, res) => {
  const paging = parsePagination(req.query);
  const filter = {};

  if (req.query.isActive !== undefined) {
    if (!['true', 'false'].includes(req.query.isActive)) throw new AppError('isActive must be "true" or "false"', 400);
    filter.isActive = req.query.isActive === 'true';
  }

  if (req.query.search !== undefined) {
    if (typeof req.query.search !== 'string') throw new AppError('search must be a string', 400);
    const term = req.query.search.trim();
    if (term.length > 100) throw new AppError('search must be at most 100 characters', 400);
    if (term) {
      const rx = new RegExp(escapeRegex(term), 'i');
      filter.$or = [{ name: rx }, { email: rx }, { company: rx }];
    }
  }

  let sort = { name: 1, _id: 1 };
  if (req.query.sort !== undefined) {
    if (typeof req.query.sort !== 'string') throw new AppError('sort must be a string', 400);
    const direction = req.query.sort.startsWith('-') ? -1 : 1;
    const field = req.query.sort.replace(/^[-+]/, '');
    if (!SORTABLE.includes(field)) throw new AppError(`sort must be one of: ${SORTABLE.join(', ')}`, 400);
    sort = { [field]: direction, _id: direction };
  }

  const [customers, total] = await Promise.all([
    Customer.find(filter).sort(sort).skip(paging.skip).limit(paging.limit),
    Customer.countDocuments(filter),
  ]);

  res.json({ status: 'success', data: customers, pagination: buildPagination(paging, total) });
});

// GET /api/customers/:id   the customer plus a summary of their tickets, computed by the database
const getCustomer = asyncHandler(async (req, res) => {
  const customer = await loadCustomer(req.params.id);
  const customerId = new mongoose.Types.ObjectId(customer.id); // aggregate() does not cast strings for us

  const [statusRows, overdue] = await Promise.all([
    Ticket.aggregate([{ $match: { customer: customerId } }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
    Ticket.countDocuments({ customer: customerId, ...buildSlaFilter('overdue') }),
  ]);

  const byStatus = { open: 0, in_progress: 0, resolved: 0, closed: 0 };
  for (const row of statusRows) byStatus[row._id] = row.count;
  const total = Object.values(byStatus).reduce((a, b) => a + b, 0);

  res.json({ status: 'success', data: { ...customer.toJSON(), tickets: { total, byStatus, overdue } } });
});

// PATCH /api/customers/:id
const updateCustomer = asyncHandler(async (req, res) => {
  const clean = validateCustomerInput(req.body, { partial: true });
  const customer = await loadCustomer(req.params.id);
  customer.set(clean);
  await customer.save();
  res.json({ status: 'success', data: customer });
});

// DELETE /api/customers/:id   (admin only). A customer with tickets is deactivated instead, to keep history.
const deleteCustomer = asyncHandler(async (req, res) => {
  const customer = await loadCustomer(req.params.id);
  if (await Ticket.exists({ customer: customer._id })) {
    throw new AppError('This customer has tickets and cannot be deleted. Deactivate them instead (PATCH isActive: false).', 409);
  }
  await customer.deleteOne();
  res.status(204).end();
});

// GET /api/customers/:id/tickets   same filters, sorting and paging as GET /api/tickets
const listCustomerTickets = asyncHandler(async (req, res) => {
  const customer = await loadCustomer(req.params.id);
  const paging = parsePagination(req.query);
  // The customer condition is added last so no query-string value can override it.
  const filter = { ...buildTicketFilter(req.query, req.user.id), customer: customer._id };
  const sort = buildTicketSort(req.query.sort);

  const [tickets, total] = await Promise.all([
    withUsers(Ticket.find(filter).sort(sort).skip(paging.skip).limit(paging.limit)),
    Ticket.countDocuments(filter),
  ]);

  res.json({ status: 'success', data: tickets, pagination: buildPagination(paging, total) });
});

module.exports = { createCustomer, listCustomers, getCustomer, updateCustomer, deleteCustomer, listCustomerTickets };
