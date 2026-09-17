const express = require('express');
const router = express.Router();
const { adminLogin, assessorLogin, getMe } = require('../controllers/authController');
const { authenticate } = require('../middleware/auth');

router.post('/admin/login', adminLogin);
router.post('/assessor/login', assessorLogin);
router.get('/me', authenticate, getMe);

module.exports = router;