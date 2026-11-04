const express = require('express');
const router = express.Router();
const applicationUpload = require('../config/upload');
const {
  submitApplication, listRequests, getRequestById, rejectRequest, approveRequest,
} = require('../controllers/assessorRequestController');
const { requireAdmin } = require('../middleware/auth');

// Public — anyone can apply
router.post('/', applicationUpload, submitApplication);

// Admin — manage requests
router.get('/admin/all', requireAdmin, listRequests);
router.get('/admin/:id', requireAdmin, getRequestById);
router.patch('/admin/:id/reject', requireAdmin, rejectRequest);
router.post('/admin/:id/approve', requireAdmin, approveRequest);

module.exports = router;