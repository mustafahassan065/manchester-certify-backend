const express = require('express');
const router = express.Router();
const {
  listInvoices, getInvoiceById, createInvoice, updateInvoiceStatus, deleteInvoice, downloadInvoicePDF,
} = require('../controllers/invoiceController');
const { requireAdmin } = require('../middleware/auth');

router.get('/', requireAdmin, listInvoices);
router.get('/:id', requireAdmin, getInvoiceById);
router.get('/:id/pdf', requireAdmin, downloadInvoicePDF);
router.post('/', requireAdmin, createInvoice);
router.patch('/:id/status', requireAdmin, updateInvoiceStatus);
router.delete('/:id', requireAdmin, deleteInvoice);

module.exports = router;