const express = require('express');
const { authenticate, authorize } = require('../middleware/auth');
const a = require('../controllers/agentController');

const router = express.Router();

router.use(authenticate);

// Everyone on the team can see the agent list (needed to pick an assignee); only admins change it.
router.route('/').get(a.listAgents).post(authorize('admin'), a.createAgent);
router.route('/:id').get(a.getAgent).patch(authorize('admin'), a.updateAgent);

module.exports = router;
