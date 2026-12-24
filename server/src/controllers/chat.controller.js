
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { pool } from '../config/database.js';
import { broadcastChat } from '../services/websocket.js';
import { moderateChatMessage } from '../services/gemini.service.js';

// Validate incoming chat messages
const chatSchema = z.object({
  text: z.string().trim().min(1).max(500),
});

const MAX_MESSAGES = 5;
const WINDOW_MS = 10_000;
const messageAttempts = new Map();

function isRateLimited(userId) {
  const now = Date.now();
  const recentMessages = (messageAttempts.get(userId) || []).filter(
    (timestamp) => now - timestamp < WINDOW_MS
  );

  if (recentMessages.length >= MAX_MESSAGES) {
    messageAttempts.set(userId, recentMessages);
    return true;
  }

  recentMessages.push(now);
  messageAttempts.set(userId, recentMessages);
  return false;
}

export async function sendChatMessage(req, res) {
  let client;
  let transactionStarted = false;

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

    // 2. Verify match exists
    const matchResult = await pool.query(
      'SELECT id FROM matches WHERE id = $1',
      [matchId]
    );

    if (matchResult.rowCount === 0) {
      return res.status(404).json({
        error: 'Match not found.',
      });
    }

    if (isRateLimited(userId)) {
      return res.status(429).json({
        error: 'Too many messages. Please wait before sending again.',
      });
    }

    const currentCountResult = await pool.query(
      `SELECT COUNT(*)::int AS recent_messages
       FROM chat_messages
       WHERE user_id = $1
         AND created_at > NOW() - INTERVAL '10 seconds'`,
      [userId]
    );

    if (currentCountResult.rows[0].recent_messages >= MAX_MESSAGES) {
      return res.status(429).json({
        error: 'Too many messages. Please wait before sending again.',
      });
    }

    // 3. AI moderation fails closed if Gemini is unavailable.
    const abusive = await moderateChatMessage(text);

    if (abusive === null) {
      return res.status(503).json({
        error: 'Chat moderation is temporarily unavailable. Please try again.',
      });
    }

    if (abusive) {
      return res.status(422).json({
        error: 'Your message contains inappropriate language.',
      });
    }

    // 4. Serialize per-user rate checks with inserts across server instances.
    client = await pool.connect();
    await client.query('BEGIN');
    transactionStarted = true;

    const userResult = await client.query(
      'SELECT name FROM users WHERE id = $1 FOR UPDATE',
      [userId]
    );

    if (!userResult.rowCount) {
      await client.query('ROLLBACK');
      transactionStarted = false;
      return res.status(401).json({
        error: 'Authenticated user no longer exists.',
      });
    }

    const rateLimitResult = await client.query(
      `SELECT COUNT(*)::int AS recent_messages
       FROM chat_messages
       WHERE user_id = $1
         AND created_at > NOW() - INTERVAL '10 seconds'`,
      [userId]
    );

    if (rateLimitResult.rows[0].recent_messages >= MAX_MESSAGES) {
      await client.query('ROLLBACK');
      transactionStarted = false;
      return res.status(429).json({
        error: 'Too many messages. Please wait before sending again.',
      });
    }

    const result = await client.query(
      `INSERT INTO chat_messages (id, match_id, user_id, text)
       VALUES ($1, $2, $3, $4)
       RETURNING id, match_id, user_id, text, created_at`,
      [randomUUID(), matchId, userId, text]
    );

    await client.query('COMMIT');
    transactionStarted = false;

    const message = {
      ...result.rows[0],
      user_name: userResult.rows[0].name,
    };

    // 5. Broadcast message to connected fans
    broadcastChat(matchId, message);

    return res.status(201).json({
      message: 'Chat message sent successfully.',
      chat: message,
    });
  } catch (error) {
    if (transactionStarted) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // The transaction may already have been rolled back.
      }
    }

    console.error('Chat error:', error.message);

    return res.status(500).json({
      error: 'Unable to send chat message.',
    });
  } finally {
    client?.release();
  }
}
