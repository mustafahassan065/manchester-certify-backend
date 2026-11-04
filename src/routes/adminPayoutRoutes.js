const express = require('express');
const router = express.Router();
const { listPayouts, markPaid, markUnpaid } = require('../controllers/adminPayoutController');
const { requireAdmin } = require('../middleware/auth');

router.get('/', requireAdmin, listPayouts);
router.patch('/:id/mark-paid', requireAdmin, markPaid);
router.patch('/:id/mark-unpaid', requireAdmin, markUnpaid);

module.exports = router;