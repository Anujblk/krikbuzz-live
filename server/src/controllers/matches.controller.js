
import { pool } from '../config/database.js';
import { startMatchSimulator } from '../services/matchSimulator.js';

// GET /api/matches
// Retrieve all available matches
export const getMatches = async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT id, teams, status, created_at
       FROM matches
       ORDER BY created_at DESC`
    );

    return res.status(200).json({
      matches: result.rows,
    });

  } catch (error) {
    console.error('Get matches error:', error.message);

    return res.status(500).json({
      message: 'Unable to retrieve matches',
    });
  }
};

// GET /api/matches/:id/balls?since=N
// Retrieve balls with sequence numbers greater than N
export const getMatchBalls = async (req, res) => {
  try {
    const { id } = req.params;
    const since = req.query.since ?? '0';

    if (!/^\d+$/.test(since) || !Number.isSafeInteger(Number(since))) {
      return res.status(400).json({
        message: 'since must be a valid non-negative integer',
      });
    }

    const matchResult = await pool.query(
      'SELECT id FROM matches WHERE id = $1',
      [id]
    );

    if (matchResult.rowCount === 0) {
      return res.status(404).json({
        message: 'Match not found',
      });
    }

    const result = await pool.query(
      `SELECT match_id, seq, cycle, innings, over, ball,
              runs, extra, wicket, wicket_type, striker, bowler,
              commentary, created_at
       FROM balls
       WHERE match_id = $1 AND seq > $2
       ORDER BY seq ASC`,
      [id, since]
    );

    return res.status(200).json({
      balls: result.rows,
    });

  } catch (error) {
    console.error('Get match balls error:', error.message);

    return res.status(500).json({
      message: 'Unable to retrieve match balls',
    });
  }
};

// POST /api/matches/:id/simulate
// Start the simulator
export const simulateMatch = async (req, res) => {
  try {
    const { id } = req.params;

    if (id !== 'demo') {
      return res.status(404).json({
        message: 'Match not found',
      });
    }

    await startMatchSimulator();

    return res.status(200).json({
      message: 'Match simulator started',
      matchId: id,
    });

  } catch (error) {
    console.error('Simulator start error:', error.message);

    return res.status(500).json({
      message: 'Unable to start match simulator',
    });
  }
};
