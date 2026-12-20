const express = require('express');
const { authenticate } = require('../middleware/auth');
const t = require('../controllers/templateController');

const router = express.Router();

router.use(authenticate);

// Anyone on the team may read, create and use templates. Changing or deleting one is limited to its author
// or an admin; that check needs the template itself, so it lives in the controller.
router.route('/').get(t.listTemplates).post(t.createTemplate);
router.route('/:id').get(t.getTemplate).patch(t.updateTemplate).delete(t.deleteTemplate);
router.post('/:id/render', t.renderForTicket);

module.exports = router;
