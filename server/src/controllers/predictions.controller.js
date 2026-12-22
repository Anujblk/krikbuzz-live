
import { pool } from '../config/database.js';

const VALID_BUCKETS = ['0-5', '6-10', '11+'];

// Submit a prediction
export const submitPrediction = async (req, res) => {
  try {
    const { id: matchId } = req.params;
    const { innings, over, bucket } = req.body;
    const userId = req.user.id;

    // Validate innings and over
    if (
      !Number.isSafeInteger(innings) ||
      innings < 1 ||
      innings > 2 ||
      !Number.isSafeInteger(over) ||
      over < 1
    ) {
      return res.status(400).json({
        error: 'Invalid innings or over.',
      });
    }

    // Validate prediction bucket
    if (!VALID_BUCKETS.includes(bucket)) {
      return res.status(400).json({
        error: 'Bucket must be 0-5, 6-10, or 11+.',
      });
    }

    // Verify that the match exists
    const match = await pool.query(
      'SELECT id FROM matches WHERE id = $1',
      [matchId]
    );

    if (match.rowCount === 0) {
      return res.status(404).json({
        error: 'Match not found.',
      });
    }

    // Get the current cycle and count legal deliveries
    const matchProgress = await pool.query(
      `SELECT
         COALESCE(MAX(cycle), 1) AS cycle,
         COUNT(*) FILTER (
           WHERE extra IS NULL
              OR LOWER(extra) NOT IN ('wide', 'no-ball')
         ) AS legal_balls
       FROM balls
       WHERE match_id = $1
         AND innings = $2`,
      [matchId, innings]
    );

    const cycle = Number(matchProgress.rows[0].cycle);
    const legalBalls = Number(matchProgress.rows[0].legal_balls);

    // Determine which over is currently open for prediction.
    // The API uses 1-based over numbering.
    const completedOvers = Math.floor(legalBalls / 6);
    const remainingBalls = legalBalls % 6;

    const nextOpenOver =
      remainingBalls === 0
        ? completedOvers + 1
        : completedOvers + 2;

    // Only the next over can receive predictions
    if (over !== nextOpenOver) {
      return res.status(409).json({
        error: `Predictions are currently open only for over ${nextOpenOver}.`,
      });
    }

    // Save the prediction
    const result = await pool.query(
      `INSERT INTO predictions
        (user_id, match_id, cycle, innings, over, bucket, points)
       VALUES ($1, $2, $3, $4, $5, $6, 0)
       RETURNING id, user_id, match_id, cycle,
                 innings, over, bucket, points, created_at`,
      [userId, matchId, cycle, innings, over, bucket]
    );

    return res.status(201).json({
      message: 'Prediction submitted successfully.',
      prediction: result.rows[0],
    });

  } catch (error) {
    // Prevent duplicate predictions
    if (error.code === '23505') {
      return res.status(409).json({
        error: 'You have already submitted a prediction for this over.',
      });
    }

    console.error('Prediction error:', error.message);

    return res.status(500).json({
      error: 'Unable to submit prediction.',
    });
  }
};

// Get leaderboard
export const getLeaderboard = async (req, res) => {
  try {
    const { id: matchId } = req.params;

    const match = await pool.query(
      'SELECT id FROM matches WHERE id = $1',
      [matchId]
    );

    if (match.rowCount === 0) {
      return res.status(404).json({
        error: 'Match not found.',
      });
    }

    const result = await pool.query(
      `SELECT
         u.id AS user_id,
         u.name,
         COALESCE(SUM(p.points), 0)::int AS points,
         COUNT(p.id)::int AS predictions_count
       FROM users u
       INNER JOIN predictions p ON p.user_id = u.id
       WHERE p.match_id = $1
       GROUP BY u.id, u.name
       ORDER BY points DESC, u.name ASC, u.id ASC`,
      [matchId]
    );

    return res.status(200).json({
      leaderboard: result.rows,
    });

  } catch (error) {
    console.error('Leaderboard error:', error.message);

    return res.status(500).json({
      error: 'Unable to fetch leaderboard.',
    });
  }
};
