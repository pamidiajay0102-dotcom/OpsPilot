const express = require('express');
const { authenticate, authorize } = require('../middleware/auth');
const c = require('../controllers/customerController');

const router = express.Router();

router.use(authenticate);

// Admins and agents both manage customers day to day; only deleting is admin-only.
router.route('/').get(c.listCustomers).post(c.createCustomer);
router.route('/:id').get(c.getCustomer).patch(c.updateCustomer).delete(authorize('admin'), c.deleteCustomer);
router.get('/:id/tickets', c.listCustomerTickets);

module.exports = router;
