const express = require('express');
const router = express.Router();
const {
  listAssessors,
  getAssessorById,
  createAssessor,
  updateAssessor,
  resetAssessorPassword,
  toggleAssessorActive,
  deleteAssessor,
} = require('../controllers/assessorController');
const { requireAdmin } = require('../middleware/auth');

router.get('/', requireAdmin, listAssessors);
router.get('/:id', requireAdmin, getAssessorById);
router.post('/', requireAdmin, createAssessor);
router.put('/:id', requireAdmin, updateAssessor);
router.patch('/:id/password', requireAdmin, resetAssessorPassword);
router.patch('/:id/toggle-active', requireAdmin, toggleAssessorActive);
router.delete('/:id', requireAdmin, deleteAssessor);

module.exports = router;