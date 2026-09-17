const express = require('express');
const router = express.Router();
const {
  listAppointments,
  getAppointmentById,
  updateAppointmentStatus,
  assignAssessor,
  cancelAppointment,
  getCalendarSlotsForAdmin,
} = require('../controllers/adminAppointmentController');
const { requireAdmin } = require('../middleware/auth');

router.get('/calendar', requireAdmin, getCalendarSlotsForAdmin);
router.get('/', requireAdmin, listAppointments);
router.get('/:id', requireAdmin, getAppointmentById);
router.patch('/:id/status', requireAdmin, updateAppointmentStatus);
router.patch('/:id/assign', requireAdmin, assignAssessor);
router.delete('/:id', requireAdmin, cancelAppointment);

module.exports = router;