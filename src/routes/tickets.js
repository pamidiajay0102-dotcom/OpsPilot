const express = require('express');
const { authenticate, authorize } = require('../middleware/auth');
const tickets = require('../controllers/ticketController');
const thread = require('../controllers/ticketThreadController');

const router = express.Router();

// Every ticket route requires a logged-in admin or agent.
router.use(authenticate);

router.route('/').get(tickets.listTickets).post(tickets.createTicket);

router
  .route('/:id')
  .get(tickets.getTicket)
  .patch(tickets.updateTicket)
  .delete(authorize('admin'), tickets.deleteTicket);

router.put('/:id/assignee', tickets.assignTicket); // admin: anyone, agent: self only (checked in the controller)

router.route('/:id/messages').get(thread.listMessages).post(thread.addMessage);
router.get('/:id/activity', thread.listActivity);

module.exports = router;
