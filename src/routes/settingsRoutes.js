const express = require('express');
const router = express.Router();
const { getSettings, updateSettings, addBlockedDate, removeBlockedDate } = require('../controllers/settingsController');
const { requireAdmin } = require('../middleware/auth');

router.get('/', requireAdmin, getSettings);
router.put('/', requireAdmin, updateSettings);
router.post('/blocked-dates', requireAdmin, addBlockedDate);
router.delete('/blocked-dates/:id', requireAdmin, removeBlockedDate);

module.exports = router;