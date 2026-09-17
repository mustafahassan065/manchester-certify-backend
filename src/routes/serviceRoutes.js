const express = require('express');
const router = express.Router();
const { getPublicServices } = require('../controllers/serviceController');

router.get('/', getPublicServices);

module.exports = router;