const express = require('express');
const router = express.Router();
const upload = require('../config/upload');
const {
  submitApplication, listRequests, getRequestById, rejectRequest, approveRequest,
} = require('../controllers/assessorRequestController');
const { requireAdmin } = require('../middleware/auth');

// Public — anyone can apply
router.post('/', upload.single('cv'), submitApplication);

// Admin — manage requests
router.get('/admin/all', requireAdmin, listRequests);
router.get('/admin/:id', requireAdmin, getRequestById);
router.patch('/admin/:id/reject', requireAdmin, rejectRequest);
router.post('/admin/:id/approve', requireAdmin, approveRequest);

module.exports = router;