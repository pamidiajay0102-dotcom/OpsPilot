/**
 * The response shapes the frontend can rely on (documented in docs/API.md). Tests check live responses
 * against these EXACTLY, so adding, renaming or dropping a field fails a test instead of breaking a screen.
 */
const range = { days: 'number', from: 'date' };
const priorities = (shape) => ({ urgent: shape, high: shape, medium: shape, low: shape });
const statuses = { open: 'number', in_progress: 'number', resolved: 'number', closed: 'number' };
const user = { id: 'string', name: 'string', email: 'string', role: 'string' };

const slaPart = { met: 'number', breached: 'number', pending: 'number', complianceRate: 'number|null' };
const slaRow = { total: 'number', tracked: 'number', firstResponse: slaPart, resolution: slaPart };

const pagination = { page: 'number', limit: 'number', total: 'number', totalPages: 'number', hasNext: 'boolean', hasPrev: 'boolean' };

module.exports = {
  pagination,
  dashboardStats: {
    generatedAt: 'date',
    range,
    tickets: { total: 'number', byStatus: statuses, unassignedOpen: 'number', createdInRange: 'number', resolvedInRange: 'number' },
    sla: { overdue: 'number', responseOverdue: 'number', resolutionOverdue: 'number', atRisk: 'number' },
    averages: { firstResponseHours: 'number|null', resolutionHours: 'number|null' },
    people: { activeAgents: 'number', activeCustomers: 'number' },
    mine: { open: 'number', overdue: 'number', resolvedInRange: 'number' },
  },
  ticketAnalytics: {
    generatedAt: 'date',
    range: { ...range, to: 'date' },
    totals: { created: 'number', resolved: 'number' },
    byStatus: statuses,
    byPriority: priorities({ total: 'number', open: 'number', resolved: 'number', avgFirstResponseHours: 'number|null', avgResolutionHours: 'number|null' }),
    volume: [{ date: 'string', created: 'number', resolved: 'number' }],
    topRequesters: [{ email: 'string', name: 'string', customerId: 'string|null', tickets: 'number' }],
  },
  slaReport: { generatedAt: 'date', range, overall: slaRow, byPriority: priorities(slaRow) },
  agentReport: {
    generatedAt: 'date',
    range,
    unassigned: { open: 'number', overdue: 'number' },
    agents: [
      {
        id: 'string', name: 'string', email: 'string', isActive: 'boolean',
        open: 'number', inProgress: 'number', overdue: 'number',
        resolved: 'number', resolvedOnTime: 'number', resolvedLate: 'number',
        slaComplianceRate: 'number|null', avgResolutionHours: 'number|null',
      },
    ],
  },
  template: { id: 'string', name: 'string', body: 'string', category: 'string', isActive: 'boolean', createdBy: user, createdAt: 'date', updatedAt: 'date' },
  renderedTemplate: { templateId: 'string', ticketId: 'string', body: 'string', unknownPlaceholders: ['string'] },
};
