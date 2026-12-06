'use strict';

/** Student routes. A student only ever sees their own projects and results. */
const express = require('express');
const resultsController = require('../controllers/resultsController');
const authenticate = require('../middleware/authenticate');
const { requireRole } = require('../middleware/authorize');

const router = express.Router();

router.use(authenticate, requireRole('Student'));

router.get('/results', resultsController.studentResults);

module.exports = router;
