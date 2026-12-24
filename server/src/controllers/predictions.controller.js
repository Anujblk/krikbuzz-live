
import { pool } from '../config/database.js';

const VALID_BUCKETS = ['0-5', '6-10', '11+'];
const MAX_OVERS = 20;

export const submitPrediction = async (req, res) => {
  let client;

  try {
    const { id: matchId } = req.params;
    const { innings, over, bucket } = req.body;
    const userId = req.user.id;

    if (
      !Number.isSafeInteger(innings) ||
      innings < 1 ||
      innings > 2 ||
      !Number.isSafeInteger(over) ||
      over < 1 ||
      over > MAX_OVERS
    ) {
      return res.status(400).json({
        error: 'Invalid innings or over. T20 matches have two innings and 20 overs per innings.',
      });
    }

    if (!VALID_BUCKETS.includes(bucket)) {
      return res.status(400).json({
        error: 'Bucket must be 0-5, 6-10, or 11+.',
      });
    }

    client = await pool.connect();
    await client.query('BEGIN');

    const matchResult = await client.query(
      'SELECT id, status FROM matches WHERE id = $1 FOR UPDATE',
      [matchId]
    );

    if (!matchResult.rowCount) {
      await client.query('ROLLBACK');
      return res.status(404).json({
        error: 'Match not found.',
      });
    }

    if (matchResult.rows[0].status !== 'live') {
      await client.query('ROLLBACK');
      return res.status(409).json({
        error: 'Predictions are closed because this match is not live.',
      });
    }

    // Determine the latest cycle dynamically.
    const cycleResult = await client.query(
      `SELECT COALESCE(MAX(cycle), 0) AS current_cycle
       FROM balls
       WHERE match_id = $1`,
      [matchId]
    );

    const activeCycle = Math.max(
      1,
      Number(cycleResult.rows[0].current_cycle)
    );

    // Find the active innings in the current cycle.
    const latestBallResult = await client.query(
      `SELECT innings, "over"
       FROM balls
       WHERE match_id = $1 AND cycle = $2
       ORDER BY seq DESC
       LIMIT 1`,
      [matchId, activeCycle]
    );

    const activeInnings = latestBallResult.rowCount
      ? Number(latestBallResult.rows[0].innings)
      : 1;

    if (innings !== activeInnings) {
      await client.query('ROLLBACK');
      return res.status(409).json({
        error: `Predictions are currently available for innings ${activeInnings} only.`,
      });
    }

    // Calculate legal-ball progress for the active innings.
    const progressResult = await client.query(
      `SELECT COUNT(*) FILTER (
         WHERE extra IS NULL
            OR LOWER(REPLACE(extra, '_', '-'))
               NOT IN ('wide', 'no-ball')
       ) AS legal_balls
       FROM balls
       WHERE match_id = $1
         AND cycle = $2
         AND innings = $3`,
      [matchId, activeCycle, innings]
    );

    const legalBalls = Number(progressResult.rows[0].legal_balls);
    const completedOvers = Math.floor(legalBalls / 6);
    const remainingBalls = legalBalls % 6;
    const latestBallStartedCurrentOver =
      latestBallResult.rowCount > 0 &&
      Number(latestBallResult.rows[0].over) >= completedOvers;

    const nextOpenOver =
      remainingBalls === 0 && !latestBallStartedCurrentOver
        ? completedOvers + 1
        : completedOvers + 2;

    if (nextOpenOver > MAX_OVERS || over !== nextOpenOver) {
      await client.query('ROLLBACK');
      return res.status(409).json({
        error:
          nextOpenOver > MAX_OVERS
            ? 'No further over predictions are available.'
            : `Predictions are currently open only for over ${nextOpenOver}.`,
      });
    }

    const result = await client.query(
      `INSERT INTO predictions
        (user_id, match_id, cycle, innings, over, bucket, points)
       VALUES ($1, $2, $3, $4, $5, $6, 0)
       RETURNING id, user_id, match_id, cycle,
                 innings, over, bucket, points, created_at`,
      [userId, matchId, activeCycle, innings, over, bucket]
    );

    await client.query('COMMIT');

    return res.status(201).json({
      message: 'Prediction submitted successfully.',
      prediction: result.rows[0],
    });

  } catch (error) {
    if (client) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // The transaction may already have been rolled back.
      }
    }

    if (error.code === '23505') {
      return res.status(409).json({
        error: 'You have already submitted a prediction for this over.',
      });
    }

    console.error('Prediction error:', error.message);

    return res.status(500).json({
      error: 'Unable to submit prediction.',
    });
  } finally {
    client?.release();
  }
};

export const getLeaderboard = async (req, res) => {
  try {
    const { id: matchId } = req.params;

    const match = await pool.query(
      'SELECT id FROM matches WHERE id = $1',
      [matchId]
    );

    if (!match.rowCount) {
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
