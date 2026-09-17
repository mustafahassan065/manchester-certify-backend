const express = require('express');
const router = express.Router();
const { getRevenueReport, getAppointmentReport, getInvoiceReport, exportReport } = require('../controllers/reportController');
const { requireAdmin } = require('../middleware/auth');

router.get('/revenue', requireAdmin, getRevenueReport);
router.get('/appointments', requireAdmin, getAppointmentReport);
router.get('/invoices', requireAdmin, getInvoiceReport);
router.get('/export', requireAdmin, exportReport);

module.exports = router;