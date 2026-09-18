const express = require('express');
const router = express.Router();
const {
  listServicesAdmin, toggleServiceActive,
  createSubService, updateSubService, toggleSubServiceActive, deleteSubService,
  addPricingTier, updatePricingTier, togglePricingActive, deletePricingTier,
} = require('../controllers/adminServiceController');
const { requireAdmin } = require('../middleware/auth');

router.get('/', requireAdmin, listServicesAdmin);
router.patch('/:id/toggle-active', requireAdmin, toggleServiceActive);

router.post('/:serviceId/sub-services', requireAdmin, createSubService);
router.put('/sub-services/:id', requireAdmin, updateSubService);
router.patch('/sub-services/:id/toggle-active', requireAdmin, toggleSubServiceActive);
router.delete('/sub-services/:id', requireAdmin, deleteSubService);

router.post('/sub-services/:subServiceId/pricing', requireAdmin, addPricingTier);
router.put('/pricing/:pricingId', requireAdmin, updatePricingTier);
router.patch('/pricing/:pricingId/toggle-active', requireAdmin, togglePricingActive);
router.delete('/pricing/:pricingId', requireAdmin, deletePricingTier);

module.exports = router;