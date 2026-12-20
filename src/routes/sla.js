const express = require('express');
const { authenticate } = require('../middleware/auth');
const { getPolicy, getSummary } = require('../controllers/slaController');

const router = express.Router();

// Read-only, and open to both roles: agents need to see what is late.
router.use(authenticate);
router.get('/policy', getPolicy);
router.get('/summary', getSummary);

module.exports = router;
