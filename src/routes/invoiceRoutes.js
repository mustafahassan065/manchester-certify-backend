const express = require('express');
const router = express.Router();
const {
  listInvoices, getInvoiceByAppointment, getInvoiceById, createInvoice, updateInvoice,
  updateInvoiceStatus, deleteInvoice, downloadInvoicePDF, sendInvoice,
} = require('../controllers/invoiceController');
const { requireAdmin } = require('../middleware/auth');

router.get('/', requireAdmin, listInvoices);
router.get('/by-appointment/:appointmentId', requireAdmin, getInvoiceByAppointment);
router.get('/:id', requireAdmin, getInvoiceById);
router.get('/:id/pdf', requireAdmin, downloadInvoicePDF);
router.post('/', requireAdmin, createInvoice);
router.put('/:id', requireAdmin, updateInvoice);
router.post('/:id/send', requireAdmin, sendInvoice);
router.patch('/:id/status', requireAdmin, updateInvoiceStatus);
router.delete('/:id', requireAdmin, deleteInvoice);

module.exports = router;