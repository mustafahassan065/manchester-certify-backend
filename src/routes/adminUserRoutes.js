const express = require('express');
const router = express.Router();
const {
  listAdminUsers, createAdminUser, toggleAdminActive, resetAdminPassword, deleteAdminUser,
} = require('../controllers/adminUserController');
const { requireAdmin } = require('../middleware/auth');

router.get('/', requireAdmin, listAdminUsers);
router.post('/', requireAdmin, createAdminUser);
router.patch('/:id/toggle-active', requireAdmin, toggleAdminActive);
router.patch('/:id/password', requireAdmin, resetAdminPassword);
router.delete('/:id', requireAdmin, deleteAdminUser);

module.exports = router;