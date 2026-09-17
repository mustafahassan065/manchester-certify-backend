const express = require('express');
const router = express.Router();
const {
  listCustomers, getCustomerById, createCustomer, updateCustomer, deleteCustomer,
} = require('../controllers/customerController');
const { requireAdmin } = require('../middleware/auth');

router.get('/', requireAdmin, listCustomers);
router.get('/:id', requireAdmin, getCustomerById);
router.post('/', requireAdmin, createCustomer);
router.put('/:id', requireAdmin, updateCustomer);
router.delete('/:id', requireAdmin, deleteCustomer);

module.exports = router;