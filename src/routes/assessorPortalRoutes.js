const express = require('express');
const router = express.Router();
const {
  getMyJobs, getMyJobById, updateMyJobStatus, getMyDashboard,
} = require('../controllers/assessorPortalController');
const { listMyOffers, acceptOffer, declineOffer } = require('../controllers/jobOfferController');
const { getOfferDetail } = require('../controllers/jobBoardController');
const { getCalendar, getEarnings } = require('../controllers/assessorWorkController');
const {
  listMyReports, getMyReport, saveMyReport, submitMyJob, viewMyReportFile,
} = require('../controllers/assessorReportController');
const {
  getProfile, updateProfile, changePassword, addDocument, deleteDocument,
} = require('../controllers/assessorProfileController');
const reportUpload = require('../config/reportUpload');
const documentUpload = require('../config/documentUpload');
const { requireAssessor } = require('../middleware/auth');

router.get('/dashboard', requireAssessor, getMyDashboard);
router.get('/appointments', requireAssessor, getMyJobs);
router.get('/appointments/:id', requireAssessor, getMyJobById);
router.patch('/appointments/:id/status', requireAssessor, updateMyJobStatus);

router.get('/calendar', requireAssessor, getCalendar);
router.get('/earnings', requireAssessor, getEarnings);

router.get('/job-offers', requireAssessor, listMyOffers);
router.get('/job-offers/:offerId', requireAssessor, getOfferDetail);
router.post('/job-offers/:offerId/accept', requireAssessor, acceptOffer);
router.post('/job-offers/:offerId/decline', requireAssessor, declineOffer);

router.get('/reports', requireAssessor, listMyReports);
router.get('/reports/:appointmentId', requireAssessor, getMyReport);
router.put('/reports/:appointmentId', requireAssessor, reportUpload, saveMyReport);
router.post('/reports/:appointmentId/submit', requireAssessor, submitMyJob);
router.get('/reports/:appointmentId/file', requireAssessor, viewMyReportFile);

router.get('/profile', requireAssessor, getProfile);
router.put('/profile', requireAssessor, updateProfile);
router.patch('/profile/password', requireAssessor, changePassword);
router.post('/documents', requireAssessor, documentUpload, addDocument);
router.delete('/documents/:id', requireAssessor, deleteDocument);

module.exports = router;