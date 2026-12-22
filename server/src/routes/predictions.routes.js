
import express from 'express';

import {
  submitPrediction,
  getLeaderboard,
} from '../controllers/predictions.controller.js';

import { authenticateToken } from '../middleware/auth.middleware.js';

const router = express.Router({ mergeParams: true });

// Submit a prediction (login required)
router.post(
  '/predictions',
  authenticateToken,
  submitPrediction
);

// Get match leaderboard
router.get(
  '/leaderboard',
  getLeaderboard
);

export default router;
