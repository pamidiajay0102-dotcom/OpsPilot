const express = require('express');
const { authenticate, authorize } = require('../middleware/auth');
const dashboard = require('../controllers/dashboardController');
const analytics = require('../controllers/analyticsController');
const reports = require('../controllers/reportController');

// Read-only views over the ticket data. They are mounted under three prefixes in app.js
// (/dashboard, /analytics, /reports); this file holds the routes and who may use them.
const dashboardRouter = express.Router();
dashboardRouter.use(authenticate);
dashboardRouter.get('/stats', dashboard.getStats);

const analyticsRouter = express.Router();
analyticsRouter.use(authenticate);
analyticsRouter.get('/tickets', analytics.getTicketAnalytics);

const reportsRouter = express.Router();
reportsRouter.use(authenticate);
reportsRouter.get('/sla', reports.getSlaReport);
reportsRouter.get('/sla/breaches', reports.listSlaBreaches);
// Per-agent performance is for managers: admins only.
reportsRouter.get('/agents', authorize('admin'), reports.getAgentReport);

module.exports = { dashboardRouter, analyticsRouter, reportsRouter };
