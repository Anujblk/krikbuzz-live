import express from 'express';
import cors from 'cors';
import { pool } from './config/database.js';
import { generateAIResponse } from './services/gemini.service.js';

import authRoutes from './routes/auth.routes.js';
import matchesRoutes from './routes/matches.routes.js';
import predictionsRoutes from './routes/predictions.routes.js';
import chatRoutes from './routes/chat.routes.js';
import askRoutes from './routes/ask.routes.js';

import {
  authenticateToken,
  authorizeAdmin,
} from './middleware/auth.middleware.js';

const app = express();

const allowedOrigins = [
  // Local development
  'http://localhost:5173',
  'http://localhost:5174',
  'http://localhost:4173',

  // Vercel production domains
  'https://krikbuzz-live-hobby-52.vercel.app',
  'https://krikbuzz-live-nine-hazel.vercel.app',
];

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }

      return callback(
        new Error(`Origin ${origin} is not allowed by CORS`)
      );
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  })
);

app.use(express.json());

app.use('/api/auth', authRoutes);
app.use('/api/matches', matchesRoutes);
app.use('/api/matches/:id', predictionsRoutes);
app.use('/api/matches/:id', chatRoutes);
app.use('/api/matches/:id', askRoutes);

app.get('/api/health', (req, res) => {
  res.status(200).json({ status: 'ok' });
});

app.get('/api/health/db', async (req, res) => {
  try {
    const result = await pool.query(
      'SELECT NOW() AS current_time'
    );

    res.status(200).json({
      status: 'ok',
      message: 'Supabase PostgreSQL connected successfully!',
      databaseTime: result.rows[0].current_time,
    });
  } catch (error) {
    console.error('Database connection failed:', error.message);

    res.status(500).json({
      status: 'error',
      message: 'Database connection failed',
    });
  }
});

app.get(
  '/api/test/protected',
  authenticateToken,
  (req, res) => {
    res.json({
      message: 'Authentication successful',
      user: req.user,
    });
  }
);

app.get(
  '/api/test/admin',
  authenticateToken,
  authorizeAdmin,
  (req, res) => {
    res.json({
      message: 'Admin access successful',
    });
  }
);

app.get(
  '/api/test/gemini',
  authenticateToken,
  authorizeAdmin,
  async (req, res) => {
    try {
      const answer = await generateAIResponse(
        'You are a cricket commentator. Describe a batsman hitting a beautiful four in one short sentence.'
      );

      if (!answer) {
        return res.status(503).json({
          error: 'Gemini is unavailable. Check your API key and server logs.',
        });
      }

      return res.json({
        status: 'success',
        answer,
      });
    } catch (error) {
      console.error('Gemini test error:', error.message);

      return res.status(500).json({
        error: 'Gemini test failed.',
      });
    }
  }
);

export default app;
