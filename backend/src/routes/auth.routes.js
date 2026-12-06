'use strict';

const express = require('express');
const authController = require('../controllers/authController');
const authenticate = require('../middleware/authenticate');
const { loginLimiter } = require('../middleware/rateLimit');
const { validateRequest } = require('../middleware/validate');

const router = express.Router();

router.post(
  '/login',
  loginLimiter,
  validateRequest({
    body: {
      username: { type: 'string', required: true, min: 1, max: 100 },
      // Passwords are compared exactly as typed: no trimming.
      password: { type: 'string', required: true, min: 1, max: 200, trim: false },
    },
  }),
  authController.login
);
router.get('/me', authenticate, authController.me);

module.exports = router;
