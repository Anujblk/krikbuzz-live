
import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { createServer } from 'node:http';

import { pool } from './config/database.js';
import { generateAIResponse } from './services/gemini.service.js';
import { attachWebSocketServer } from './services/websocket.js';
import { startMatchSimulator } from './services/matchSimulator.js';

import authRoutes from './routes/auth.routes.js';
import matchesRoutes from './routes/matches.routes.js';
import predictionsRoutes from './routes/predictions.routes.js';
import chatRoutes from './routes/chat.routes.js';
import askRoutes from './routes/ask.routes.js';

import {
  authenticateToken,
  authorizeAdmin,
} from './middleware/auth.middleware.js';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;

// CORS configuration
const allowedOrigins = [
  'http://localhost:5173',
  'http://localhost:5174',
  'http://localhost:4173',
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

// API routes
app.use('/api/auth', authRoutes);
app.use('/api/matches', matchesRoutes);
app.use('/api/matches/:id', predictionsRoutes);
app.use('/api/matches/:id', chatRoutes);
app.use('/api/matches/:id', askRoutes);

// Health check
app.get('/api/health', (req, res) => {
  res.status(200).json({
    status: 'ok',
    message: 'Krikbuzz Live API is running!',
    timestamp: new Date().toISOString(),
  });
});

// Database health check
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

// Authentication test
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

// Admin test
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

// Gemini AI test
app.get('/api/test/gemini', async (req, res) => {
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
});

// Create HTTP server
const httpServer = createServer(app);

// Attach WebSocket server
attachWebSocketServer(httpServer);

// Start server and automatically resume simulator
httpServer.listen(PORT, async () => {
  console.log(`Krikbuzz Live server running on port ${PORT}`);
  console.log(`WebSocket endpoint: ws://localhost:${PORT}/ws`);

  try {
    await startMatchSimulator();
    console.log('Match simulator startup completed.');
  } catch (error) {
    console.error(
      'Unable to start match simulator:',
      error.message
    );
  }
});
