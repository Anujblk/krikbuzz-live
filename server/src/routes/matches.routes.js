
import express from 'express';

import {
  getMatches,
  getMatchBalls,
  simulateMatch,
} from '../controllers/matches.controller.js';

import {
  authenticateToken,
  authorizeAdmin,
} from '../middleware/auth.middleware.js';

const router = express.Router();

// GET: Retrieve all available matches
router.get('/', getMatches);

// GET: Retrieve ball-by-ball data
router.get('/:id/balls', getMatchBalls);

// POST: Start match simulator (admin only)
router.post(
  '/:id/simulate',
  authenticateToken,
  authorizeAdmin,
  simulateMatch
);

export default router;
