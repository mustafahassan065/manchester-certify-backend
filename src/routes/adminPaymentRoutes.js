const express = require('express');
const router = express.Router();
const { listPayments, recordPayment, updatePaymentStatus } = require('../controllers/adminPaymentController');
const { requireAdmin } = require('../middleware/auth');

router.get('/', requireAdmin, listPayments);
router.post('/', requireAdmin, recordPayment);
router.patch('/:id/status', requireAdmin, updatePaymentStatus);

module.exports = router;