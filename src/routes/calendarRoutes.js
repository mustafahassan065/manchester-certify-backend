const express = require('express');
const router = express.Router();
const { getMonthOverview, getDayDetail } = require('../controllers/calendarController');
const { requireAdmin } = require('../middleware/auth');

router.get('/month', requireAdmin, getMonthOverview);
router.get('/day', requireAdmin, getDayDetail);

module.exports = router;