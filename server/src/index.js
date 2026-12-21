import authRoutes from './routes/auth.routes.js';
import { pool } from './config/database.js';
import express from 'express';
import dotenv from 'dotenv';
import matchesRoutes from './routes/matches.routes.js';

import {
  authenticateToken,
  authorizeAdmin,
} from './middleware/auth.middleware.js';

dotenv.config();

const app = express();

const PORT = process.env.PORT || 5000;

// Middleware
app.use(express.json());
app.use('/api/auth', authRoutes);

app.use('/api/matches', matchesRoutes);


// Health check endpoint
app.get('/api/health', (req, res) => {
  res.status(200).json({
    status: 'ok',
    message: 'Krikbuzz Live API is running!',
    timestamp: new Date().toISOString(),
  });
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

// Temporary authentication test
app.get('/api/test/protected', authenticateToken, (req, res) => {
  res.json({
    message: 'Authentication successful',
    user: req.user,
  });
});

// Temporary admin test
app.get(
  '/api/test/admin',
  authenticateToken,
  authorizeAdmin,
  (req, res) => {
    res.json({ message: 'Admin access successful' });
  }
);



// Start the server
app.listen(PORT, () => {
  console.log(`Krikbuzz Live server running on port ${PORT}`);
});
