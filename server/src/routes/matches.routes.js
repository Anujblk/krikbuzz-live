
import express from 'express';

import {
  getMatches,
  getMatchBalls,
} from '../controllers/matches.controller.js';

const router = express.Router();

// Get all matches
router.get('/', getMatches);

// Get ball-by-ball data for a specific match
router.get('/:id/balls', getMatchBalls);

export default router;
