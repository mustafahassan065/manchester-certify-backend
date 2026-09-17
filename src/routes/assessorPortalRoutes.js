const express = require('express');
const router = express.Router();
const {
  getMyJobs, getMyJobById, updateMyJobStatus, getMyDashboard,
} = require('../controllers/assessorPortalController');
const { requireAssessor } = require('../middleware/auth');

router.get('/dashboard', requireAssessor, getMyDashboard);
router.get('/appointments', requireAssessor, getMyJobs);
router.get('/appointments/:id', requireAssessor, getMyJobById);
router.patch('/appointments/:id/status', requireAssessor, updateMyJobStatus);

module.exports = router;