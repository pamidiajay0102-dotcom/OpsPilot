const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const morgan = require('morgan');

const env = require('./config/env');
require('./models'); // registers global schema plugins before any model is compiled
const healthRoutes = require('./routes/health');
const authRoutes = require('./routes/auth');
const ticketRoutes = require('./routes/tickets');
const slaRoutes = require('./routes/sla');
const customerRoutes = require('./routes/customers');
const agentRoutes = require('./routes/agents');
const templateRoutes = require('./routes/templates');
const { dashboardRouter, analyticsRouter, reportsRouter } = require('./routes/insights');
const { notFound, errorHandler } = require('./middleware/errorHandler');

// The app is built separately from server.js so tests can import it without opening a port.
const app = express();

app.use(helmet());
app.use(cors({ origin: env.CORS_ORIGIN }));
app.use(express.json({ limit: '1mb' }));
if (!env.isTest) app.use(morgan(env.isProduction ? 'combined' : 'dev'));

app.use('/api/health', healthRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/tickets', ticketRoutes);
app.use('/api/sla', slaRoutes);
app.use('/api/customers', customerRoutes);
app.use('/api/agents', agentRoutes);
app.use('/api/templates', templateRoutes);
app.use('/api/dashboard', dashboardRouter);
app.use('/api/analytics', analyticsRouter);
app.use('/api/reports', reportsRouter);

// Must stay last: 404 for unmatched routes, then the central error handler.
app.use(notFound);
app.use(errorHandler);

module.exports = app;
