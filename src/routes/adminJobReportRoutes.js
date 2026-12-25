const express = require('express');
const router = express.Router();
const {
  listJobReports, getJobReport, approveJobReport, returnJobReport, viewJobReportFile,
} = require('../controllers/adminJobReportController');
const { requireAdmin } = require('../middleware/auth');

router.get('/', requireAdmin, listJobReports);
router.get('/:id', requireAdmin, getJobReport);
router.get('/:id/file', requireAdmin, viewJobReportFile);
router.patch('/:id/approve', requireAdmin, approveJobReport);
router.patch('/:id/return', requireAdmin, returnJobReport);

module.exports = router;