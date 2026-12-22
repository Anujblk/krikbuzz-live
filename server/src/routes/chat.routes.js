
import express from 'express';
import { sendChatMessage } from '../controllers/chat.controller.js';
import { authenticateToken } from '../middleware/auth.middleware.js';

const router = express.Router({ mergeParams: true });

router.post('/chat', authenticateToken, sendChatMessage);

export default router;
