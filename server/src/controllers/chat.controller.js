
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { pool } from '../config/database.js';
import { broadcastChat } from '../services/websocket.js';

// Validate incoming chat messages
const chatSchema = z.object({
  text: z.string().trim().min(1).max(500),
});

// Store recent message timestamps for rate limiting
const messageAttempts = new Map();

const MAX_MESSAGES = 5;
const WINDOW_MS = 10_000;

// Basic moderation blocklist
const blockedWords = [
  'fuck',
  'shit',
  'bitch',
  'asshole',
];

function isAbusive(text) {
  const normalizedText = text.toLowerCase();

  return blockedWords.some((word) => {
    const pattern = new RegExp(`\\b${word}\\b`, 'i');
    return pattern.test(normalizedText);
  });
}

function isRateLimited(userId) {
  const now = Date.now();

  const recentMessages = (
    messageAttempts.get(userId) || []
  ).filter((timestamp) => now - timestamp < WINDOW_MS);

  if (recentMessages.length >= MAX_MESSAGES) {
    messageAttempts.set(userId, recentMessages);
    return true;
  }

  recentMessages.push(now);
  messageAttempts.set(userId, recentMessages);

  return false;
}

export async function sendChatMessage(req, res) {
  try {
    const matchId = req.params.id;
    const userId = req.user.id;

    // 1. Validate message
    const validation = chatSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(422).json({
        error: 'Message must contain 1 to 500 characters.',
      });
    }

    const text = validation.data.text;

    // 2. Check rate limit
    if (isRateLimited(userId)) {
      return res.status(429).json({
        error: 'Too many messages. Please wait before sending again.',
      });
    }

    // 3. Moderate message
    if (isAbusive(text)) {
      return res.status(422).json({
        error: 'Your message contains inappropriate language.',
      });
    }

    // 4. Verify match exists
    const matchResult = await pool.query(
      'SELECT id FROM matches WHERE id = $1',
      [matchId]
    );

    if (matchResult.rowCount === 0) {
      return res.status(404).json({
        error: 'Match not found.',
      });
    }

    // 5. Save message
    const messageId = randomUUID();

    const result = await pool.query(
      `INSERT INTO chat_messages
       (id, match_id, user_id, text)
       VALUES ($1, $2, $3, $4)
       RETURNING id, match_id, user_id, text, created_at`,
      [messageId, matchId, userId, text]
    );

    const userResult = await pool.query(
      'SELECT name FROM users WHERE id = $1',
      [userId]
    );

    const message = {
      ...result.rows[0],
      user_name: userResult.rows[0]?.name || 'Fan',
    };

    // 6. Broadcast message to connected fans
    broadcastChat(matchId, message);

    return res.status(201).json({
      message: 'Chat message sent successfully.',
      chat: message,
    });
  } catch (error) {
    console.error('Chat error:', error.message);

    return res.status(500).json({
      error: 'Unable to send chat message.',
    });
  }
}
