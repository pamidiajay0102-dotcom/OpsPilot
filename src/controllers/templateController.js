const ResponseTemplate = require('../models/ResponseTemplate');
const Ticket = require('../models/Ticket');
const AppError = require('../utils/AppError');
const asyncHandler = require('../utils/asyncHandler');
const { assertValidId, validateTemplateInput } = require('../utils/validate');
const { parsePagination, buildPagination } = require('../utils/pagination');
const { escapeRegex } = require('../utils/ticketQuery');
const { buildContext, renderTemplate } = require('../services/templateService');
const { USER_FIELDS } = require('./ticketController');

const withAuthor = (query) => query.populate('createdBy', USER_FIELDS);
const idOf = (ref) => (ref ? String(ref._id ?? ref) : null);

async function loadTemplate(rawId) {
  assertValidId(rawId, 'template id');
  const template = await withAuthor(ResponseTemplate.findById(rawId));
  if (!template) throw new AppError('Template not found', 404);
  return template;
}

// Everyone on the team can use any template, but only its author or an admin may change or remove it.
function assertCanModify(template, user) {
  if (user.role !== 'admin' && idOf(template.createdBy) !== user.id) {
    throw new AppError('You can only modify templates you created', 403);
  }
}

// POST /api/templates
const createTemplate = asyncHandler(async (req, res) => {
  const clean = validateTemplateInput(req.body, { partial: false });
  const template = new ResponseTemplate({ ...clean, createdBy: req.user._id });
  await template.save(); // a duplicate name is rejected by the unique index and becomes a 409
  // Same author fields as a populated read (GET), so the frontend sees one shape everywhere.
  const createdBy = { id: req.user.id, name: req.user.name, email: req.user.email, role: req.user.role };
  res.status(201).json({ status: 'success', data: { ...template.toJSON(), createdBy } });
});

// GET /api/templates?search=&category=&isActive=&page=&limit=
const listTemplates = asyncHandler(async (req, res) => {
  const paging = parsePagination(req.query);
  const filter = {};
  const { search, category, isActive } = req.query;

  if (isActive !== undefined) {
    if (!['true', 'false'].includes(isActive)) throw new AppError('isActive must be "true" or "false"', 400);
    filter.isActive = isActive === 'true';
  }
  if (category !== undefined) {
    if (typeof category !== 'string') throw new AppError('category must be a string', 400);
    filter.category = category.trim();
  }
  if (search !== undefined) {
    if (typeof search !== 'string') throw new AppError('search must be a string', 400);
    const term = search.trim();
    if (term.length > 100) throw new AppError('search must be at most 100 characters', 400);
    if (term) {
      const rx = new RegExp(escapeRegex(term), 'i');
      filter.$or = [{ name: rx }, { body: rx }, { category: rx }];
    }
  }

  const [templates, total] = await Promise.all([
    withAuthor(ResponseTemplate.find(filter).sort({ name: 1, _id: 1 }).skip(paging.skip).limit(paging.limit)),
    ResponseTemplate.countDocuments(filter),
  ]);

  res.json({ status: 'success', data: templates, pagination: buildPagination(paging, total) });
});

// GET /api/templates/:id
const getTemplate = asyncHandler(async (req, res) => {
  res.json({ status: 'success', data: await loadTemplate(req.params.id) });
});

// PATCH /api/templates/:id
const updateTemplate = asyncHandler(async (req, res) => {
  const clean = validateTemplateInput(req.body, { partial: true });
  const template = await loadTemplate(req.params.id);
  assertCanModify(template, req.user);
  template.set(clean);
  await template.save();
  res.json({ status: 'success', data: template });
});

// DELETE /api/templates/:id
const deleteTemplate = asyncHandler(async (req, res) => {
  const template = await loadTemplate(req.params.id);
  assertCanModify(template, req.user);
  await template.deleteOne();
  res.status(204).end();
});

// POST /api/templates/:id/render   { "ticketId": "..." }
// Returns the template body with the ticket's details and the current user's name filled in.
const renderForTicket = asyncHandler(async (req, res) => {
  const { ticketId } = req.body || {};
  if (typeof ticketId !== 'string') throw new AppError('ticketId is required', 400);
  assertValidId(ticketId, 'ticketId');

  const template = await loadTemplate(req.params.id);
  if (!template.isActive) throw new AppError('This template is inactive', 409);

  const ticket = await Ticket.findById(ticketId);
  if (!ticket) throw new AppError('Ticket not found', 404);

  const { body, unknownPlaceholders } = renderTemplate(template.body, buildContext(ticket, req.user));
  res.json({ status: 'success', data: { templateId: template.id, ticketId: ticket.id, body, unknownPlaceholders } });
});

module.exports = { createTemplate, listTemplates, getTemplate, updateTemplate, deleteTemplate, renderForTicket };
