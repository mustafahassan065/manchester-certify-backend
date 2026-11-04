const express = require('express');
const router = express.Router();
const { createOffers, listOffersForAppointment, cancelOffers } = require('../controllers/jobOfferController');
const { requireAdmin } = require('../middleware/auth');

router.post('/', requireAdmin, createOffers);
router.get('/appointment/:appointmentId', requireAdmin, listOffersForAppointment);
router.delete('/appointment/:appointmentId', requireAdmin, cancelOffers);

module.exports = router;