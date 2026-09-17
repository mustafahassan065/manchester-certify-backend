const express = require('express');
const router = express.Router();
const {
  listServicesAdmin, createService, updateService, toggleServiceActive, deleteService,
  addPricingTier, updatePricingTier, togglePricingActive, deletePricingTier,
} = require('../controllers/adminServiceController');
const { requireAdmin } = require('../middleware/auth');

router.get('/', requireAdmin, listServicesAdmin);
router.post('/', requireAdmin, createService);
router.put('/:id', requireAdmin, updateService);
router.patch('/:id/toggle-active', requireAdmin, toggleServiceActive);
router.delete('/:id', requireAdmin, deleteService);

router.post('/:id/pricing', requireAdmin, addPricingTier);
router.put('/pricing/:pricingId', requireAdmin, updatePricingTier);
router.patch('/pricing/:pricingId/toggle-active', requireAdmin, togglePricingActive);
router.delete('/pricing/:pricingId', requireAdmin, deletePricingTier);

module.exports = router;