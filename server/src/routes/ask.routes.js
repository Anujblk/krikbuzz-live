
import express from 'express';
import { askMatch } from '../controllers/ask.controller.js';
import { authenticateToken } from '../middleware/auth.middleware.js';

const router = express.Router({ mergeParams: true });

router.post('/ask', authenticateToken, askMatch);

export default router;
