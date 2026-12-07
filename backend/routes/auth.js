const express = require('express');
const { login, logout, me } = require('../controllers/authController');
const { requireSession, requireAuth } = require('../middleware/auth');

const router = express.Router();

router.post('/login', login);
router.get('/me', requireAuth, me);
router.post('/logout', requireSession, logout);

module.exports = router;
