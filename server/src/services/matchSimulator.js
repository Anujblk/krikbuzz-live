
import { pool } from '../config/database.js';
import { broadcastBall } from './websocket.js';

const MATCH_ID = 'demo';
const BALL_INTERVAL = 3000;

// Generate a simulated cricket delivery
const generateDelivery = () => {
  const outcomes = [
    { runs: 0, wicket: false, extra: null },
    { runs: 1, wicket: false, extra: null },
    { runs: 2, wicket: false, extra: null },
    { runs: 3, wicket: false, extra: null },
    { runs: 4, wicket: false, extra: null },
    { runs: 6, wicket: false, extra: null },
    { runs: 0, wicket: true, extra: null },
    { runs: 1, wicket: false, extra: 'wide' },
    { runs: 1, wicket: false, extra: 'no-ball' },
  ];

  return outcomes[Math.floor(Math.random() * outcomes.length)];
};

// Get the next sequence number
const getNextSequence = async () => {
  const result = await pool.query(
    `SELECT COALESCE(MAX(seq), 0) + 1 AS next_seq
     FROM balls
     WHERE match_id = $1`,
    [MATCH_ID]
  );

  return Number(result.rows[0].next_seq);
};

// Calculate points based on actual and predicted buckets
const calculatePredictionPoints = (actualRuns, predictedBucket) => {
  let actualBucket;

  if (actualRuns <= 5) {
    actualBucket = '0-5';
  } else if (actualRuns <= 10) {
    actualBucket = '6-10';
  } else {
    actualBucket = '11+';
  }

  const buckets = ['0-5', '6-10', '11+'];

  if (predictedBucket === actualBucket) {
    return 10;
  }

  const predictedIndex = buckets.indexOf(predictedBucket);
  const actualIndex = buckets.indexOf(actualBucket);

  return Math.abs(predictedIndex - actualIndex) === 1 ? 3 : 0;
};

// Score predictions after an over is completed
const scoreCompletedOver = async (client, innings, completedOver) => {
  const databaseOver = completedOver - 1;

  // Get all deliveries belonging to the completed over
  const ballsResult = await client.query(
    `SELECT runs
     FROM balls
     WHERE match_id = $1
       AND cycle = 1
       AND innings = $2
       AND over = $3
     ORDER BY seq ASC`,
    [MATCH_ID, innings, databaseOver]
  );

  const actualRuns = ballsResult.rows.reduce(
    (total, ball) => total + Number(ball.runs || 0),
    0
  );

  // Get predictions that have not yet been scored
  const predictionsResult = await client.query(
    `SELECT id, bucket
     FROM predictions
     WHERE match_id = $1
       AND cycle = 1
       AND innings = $2
       AND over = $3
       AND scored = FALSE
     FOR UPDATE`,
    [MATCH_ID, innings, completedOver]
  );

  // Update each prediction exactly once
  for (const prediction of predictionsResult.rows) {
    const points = calculatePredictionPoints(
      actualRuns,
      prediction.bucket
    );

    await client.query(
      `UPDATE predictions
       SET points = $1, scored = TRUE
       WHERE id = $2 AND scored = FALSE`,
      [points, prediction.id]
    );
  }

  console.log(
    `Over ${completedOver} completed: ${actualRuns} runs. ${predictionsResult.rowCount} predictions scored.`
  );
};

// Save one delivery and score completed overs transactionally
const saveDelivery = async (seq, delivery) => {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    // Count previously recorded legal deliveries
    const result = await client.query(
      `SELECT COUNT(*) AS legal_balls
       FROM balls
       WHERE match_id = $1
         AND innings = 1
         AND cycle = 1
         AND (extra IS NULL OR LOWER(extra) NOT IN ('wide', 'no-ball'))`,
      [MATCH_ID]
    );

    const legalBalls = Number(result.rows[0].legal_balls);

    // Calculate cricket over and ball number
    const over = Math.floor(legalBalls / 6);
    const ball = (legalBalls % 6) + 1;

    // Save the delivery
    const savedBall = await client.query(
      `INSERT INTO balls
        (match_id, seq, cycle, innings, over, ball,
         runs, extra, wicket, striker, bowler)
       VALUES
        ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING *`,
      [
        MATCH_ID,
        seq,
        1,
        1,
        over,
        ball,
        delivery.runs,
        delivery.extra,
        delivery.wicket,
        'Demo Batter',
        'Demo Bowler',
      ]
    );

    // Score predictions only after the sixth legal ball
    const isLegal =
      delivery.extra !== 'wide' &&
      delivery.extra !== 'no-ball';

    if (isLegal && ball === 6) {
      await scoreCompletedOver(client, 1, over + 1);
    }

    await client.query('COMMIT');

    return savedBall.rows[0];

  } catch (error) {
    await client.query('ROLLBACK');
    throw error;

  } finally {
    client.release();
  }
};

// Start the simulator
let simulatorRunning = false;
let simulatorTimer = null;

export const startMatchSimulator = async () => {
  if (simulatorRunning) {
    console.log('Simulator is already running.');
    return;
  }

  // Verify that the demo match exists
  const match = await pool.query(
    'SELECT id FROM matches WHERE id = $1',
    [MATCH_ID]
  );

  if (match.rowCount === 0) {
    throw new Error('Demo match does not exist.');
  }

  simulatorRunning = true;

  console.log('Krikbuzz Live simulator started.');

  const generateBall = async () => {
    if (!simulatorRunning) return;

    try {
      const seq = await getNextSequence();
      const delivery = generateDelivery();

      // Save delivery and score completed over
      const savedBall = await saveDelivery(seq, delivery);

      // Broadcast the saved delivery
      broadcastBall(savedBall);

      console.log(
        `Ball saved and broadcast: seq=${savedBall.seq}, runs=${savedBall.runs}`
      );

    } catch (error) {
      console.error('Simulator error:', error.message);
    }

    // Generate the next delivery after 3 seconds
    if (simulatorRunning) {
      simulatorTimer = setTimeout(generateBall, BALL_INTERVAL);
    }
  };

  // Generate the first delivery immediately
  generateBall();
};

// Stop the simulator
export const stopMatchSimulator = () => {
  simulatorRunning = false;

  if (simulatorTimer) {
    clearTimeout(simulatorTimer);
    simulatorTimer = null;
  }

  console.log('Krikbuzz Live simulator stopped.');
};
