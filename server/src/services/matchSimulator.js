
import { createHash } from 'node:crypto';
import { pool } from '../config/database.js';
import {
  broadcastBall,
  broadcastCommentary,
} from './websocket.js';
import { generateAIResponse } from './gemini.service.js';

const MATCH_ID = 'demo';
const BALL_INTERVAL = 3000;
const MAX_OVERS = 20;
const MAX_WICKETS = 10;

let simulatorRunning = false;
let simulatorTimer = null;
let simulatorStarting = null;

const isLegalDelivery = (extra) => {
  const value = String(extra || '').toLowerCase().replace(/_/g, '-');
  return value !== 'wide' && value !== 'no-ball';
};

const generateDelivery = () => {
  const outcomes = [
    { runs: 0, wicket: false, extra: null },
    { runs: 1, wicket: false, extra: null },
    { runs: 2, wicket: false, extra: null },
    { runs: 3, wicket: false, extra: null },
    { runs: 4, wicket: false, extra: null },
    { runs: 6, wicket: false, extra: null },
    { runs: 1, wicket: false, extra: 'wide' },
    { runs: 1, wicket: false, extra: 'no-ball' },
  ];

  const wicketTypes = ['bowled', 'caught', 'lbw', 'stumped', 'run_out'];

  if (Math.random() < 1 / 12) {
    return {
      runs: 0,
      wicket: true,
      extra: null,
      wicket_type:
        wicketTypes[Math.floor(Math.random() * wicketTypes.length)],
    };
  }

  return outcomes[Math.floor(Math.random() * outcomes.length)];
};

const getCurrentCycle = async (client) => {
  const result = await client.query(
    `SELECT COALESCE(MAX(cycle), 0) AS current_cycle
     FROM balls
     WHERE match_id = $1`,
    [MATCH_ID]
  );

  return Math.max(1, Number(result.rows[0].current_cycle));
};

const getInningsStats = async (client, cycle, innings) => {
  const result = await client.query(
    `SELECT
       COUNT(*) AS deliveries,
       COUNT(*) FILTER (
         WHERE extra IS NULL
            OR LOWER(REPLACE(extra, '_', '-'))
               NOT IN ('wide', 'no-ball')
       ) AS legal_balls,
       COALESCE(SUM(runs), 0) AS runs,
       COUNT(*) FILTER (WHERE wicket = TRUE) AS wickets
     FROM balls
     WHERE match_id = $1
       AND cycle = $2
       AND innings = $3`,
    [MATCH_ID, cycle, innings]
  );

  const row = result.rows[0];

  return {
    deliveries: Number(row.deliveries),
    legalBalls: Number(row.legal_balls),
    runs: Number(row.runs),
    wickets: Number(row.wickets),
  };
};

const inningsEnded = (stats) =>
  stats.wickets >= MAX_WICKETS ||
  stats.legalBalls >= MAX_OVERS * 6;

export const calculatePredictionPoints = (actualRuns, predictedBucket) => {
  let actualBucket;

  if (actualRuns <= 5) actualBucket = '0-5';
  else if (actualRuns <= 10) actualBucket = '6-10';
  else actualBucket = '11+';

  const buckets = ['0-5', '6-10', '11+'];

  if (predictedBucket === actualBucket) return 10;

  return Math.abs(
    buckets.indexOf(predictedBucket) -
    buckets.indexOf(actualBucket)
  ) === 1 ? 3 : 0;
};

const scoreCompletedOver = async (
  client,
  cycle,
  innings,
  completedOver
) => {
  const databaseOver = completedOver - 1;

  const ballsResult = await client.query(
    `SELECT runs
     FROM balls
     WHERE match_id = $1
       AND cycle = $2
       AND innings = $3
       AND over = $4
     ORDER BY seq`,
    [MATCH_ID, cycle, innings, databaseOver]
  );

  const actualRuns = ballsResult.rows.reduce(
    (total, ball) => total + Number(ball.runs || 0),
    0
  );

  const predictions = await client.query(
    `SELECT id, bucket
     FROM predictions
     WHERE match_id = $1
       AND cycle = $2
       AND innings = $3
       AND over = $4
       AND scored = FALSE
     FOR UPDATE`,
    [MATCH_ID, cycle, innings, completedOver]
  );

  for (const prediction of predictions.rows) {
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
    `Cycle ${cycle}, innings ${innings}, over ${completedOver}: ` +
    `${actualRuns} runs; ${predictions.rowCount} predictions scored.`
  );
};

/*
 * Save one delivery.
 *
 * The match ID remains "demo" and seq continues increasing across
 * the match's cycle history.
 */
const saveDelivery = async (delivery) => {
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    // Prevent multiple simulator workers from creating duplicate sequences.
    await client.query(
      'SELECT pg_advisory_xact_lock(hashtext($1))',
      [`krikbuzz:${MATCH_ID}:simulator`]
    );

    const matchResult = await client.query(
      'SELECT status FROM matches WHERE id = $1 FOR UPDATE',
      [MATCH_ID]
    );

    if (!matchResult.rowCount) {
      await client.query('ROLLBACK');
      throw new Error('Demo match does not exist.');
    }

    if (matchResult.rows[0].status !== 'live') {
      await client.query('COMMIT');
      return { stopped: true };
    }

    let cycle = await getCurrentCycle(client);

    let firstInnings = await getInningsStats(client, cycle, 1);
    let secondInnings = await getInningsStats(client, cycle, 2);

    let innings = 1;

    if (inningsEnded(firstInnings)) {
      innings = 2;

      const target = firstInnings.runs + 1;
      const chaseCompleted = secondInnings.runs >= target;
      const secondInningsEnded = inningsEnded(secondInnings);

      // Continue with a new demo cycle while keeping the match live.
      if (chaseCompleted || secondInningsEnded) {
        console.log(
          `Cycle ${cycle} completed. ` +
          `First innings: ${firstInnings.runs}. ` +
          `Second innings: ${secondInnings.runs}.`
        );

        cycle += 1;
        innings = 1;
        firstInnings = {
          deliveries: 0,
          legalBalls: 0,
          runs: 0,
          wickets: 0,
        };
        secondInnings = {
          deliveries: 0,
          legalBalls: 0,
          runs: 0,
          wickets: 0,
        };

        console.log(`Starting cycle ${cycle}.`);
      }
    }

    const stats = innings === 1 ? firstInnings : secondInnings;

    const over = Math.floor(stats.legalBalls / 6);
    const ball = (stats.legalBalls % 6) + 1;

    // Sequence is global to this match, not reset between cycles.
    const sequenceResult = await client.query(
      `SELECT COALESCE(MAX(seq), 0) + 1 AS next_seq
       FROM balls
       WHERE match_id = $1`,
      [MATCH_ID]
    );

    const seq = Number(sequenceResult.rows[0].next_seq);

    const savedBall = await client.query(
      `INSERT INTO balls
        (match_id, seq, cycle, innings, over, ball,
         runs, extra, wicket, wicket_type, striker, bowler)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       RETURNING *`,
      [
        MATCH_ID,
        seq,
        cycle,
        innings,
        over,
        ball,
        delivery.runs,
        delivery.extra,
        delivery.wicket,
        delivery.wicket_type || null,
        innings === 1 ? 'India Batter' : 'Australia Batter',
        innings === 1 ? 'Australia Bowler' : 'India Bowler',
      ]
    );

    const legal = isLegalDelivery(delivery.extra);

    if (legal && ball === 6) {
      await scoreCompletedOver(client, cycle, innings, over + 1);
    }

    await client.query('COMMIT');

    return {
      stopped: false,
      cycle,
      innings,
      ball: savedBall.rows[0],
    };
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // The transaction may already have been rolled back.
    }

    throw error;
  } finally {
    client.release();
  }
};

const generateBallHash = (ball) => {
  const data = {
    runs: Number(ball.runs),
    extra: ball.extra || null,
    wicket: Boolean(ball.wicket),
  };

  return createHash('sha256')
    .update(JSON.stringify(data))
    .digest('hex');
};

const getFallbackCommentary = (ball) => {
  if (ball.wicket) {
    return 'Wicket! A crucial breakthrough for the bowling side.';
  }

  if (ball.extra === 'wide') {
    return 'Wide delivery. An extra run for the batting side.';
  }

  if (ball.extra === 'no-ball') {
    return 'No-ball! An extra run and another delivery to come.';
  }

  const runs = Number(ball.runs);

  if (runs === 6) return 'SIX! A powerful hit clears the boundary.';
  if (runs === 4) return 'FOUR! Beautifully timed and into the boundary.';
  if (runs === 0) return 'Dot ball! Excellent bowling pressure.';

  return 'The batter rotates the strike with a quick run.';
};

const getCommentary = async (ball) => {
  const ballHash = generateBallHash(ball);

  try {
    const cached = await pool.query(
      'SELECT text FROM commentary_cache WHERE ball_hash = $1',
      [ballHash]
    );

    if (cached.rowCount) {
      return cached.rows[0].text;
    }

    const prompt = `
You are a professional cricket commentator.
Write one short, exciting sentence about this delivery.
Runs: ${ball.runs}
Extra: ${ball.extra || 'None'}
Wicket: ${ball.wicket}
Rules:
- Use only the supplied information.
- Do not invent player names or events.
- Do not include digits or numerical statistics.
- Keep it under 25 words.
- Return only the commentary sentence.
`;

    const response = await generateAIResponse(prompt);

    const commentary =
      typeof response === 'string' &&
      response.trim().length > 0 &&
      response.trim().length <= 250 &&
      !/\d/.test(response)
        ? response.trim()
        : getFallbackCommentary(ball);

    await pool.query(
      `INSERT INTO commentary_cache (ball_hash, text)
       VALUES ($1, $2)
       ON CONFLICT (ball_hash) DO NOTHING`,
      [ballHash, commentary]
    );

    return commentary;
  } catch (error) {
    console.error('Commentary error:', error.message);
    return getFallbackCommentary(ball);
  }
};

const generateBallCommentary = async (ball) => {
  try {
    const commentary = await getCommentary(ball);

    const result = await pool.query(
      `UPDATE balls
       SET commentary = $1
       WHERE match_id = $2 AND seq = $3`,
      [commentary, ball.match_id, ball.seq]
    );

    if (result.rowCount !== 1) {
      throw new Error(`Delivery ${ball.seq} was not found for commentary.`);
    }

    broadcastCommentary(ball.match_id, {
      seq: Number(ball.seq),
      text: commentary,
    });
  } catch (error) {
    console.error('Commentary broadcast error:', error.message);
  }
};

const generateNextBall = async () => {
  if (!simulatorRunning) return;

  try {
    const result = await saveDelivery(generateDelivery());

    if (result.stopped) {
      simulatorRunning = false;
      simulatorTimer = null;
      console.log('Simulator stopped because the match is not live.');
      return;
    }

    const savedBall = result.ball;

    broadcastBall(savedBall);

    await pool.query(
      `INSERT INTO revealed_deliveries (match_id, seq)
       VALUES ($1, $2)
       ON CONFLICT (match_id, seq) DO NOTHING`,
      [savedBall.match_id, savedBall.seq]
    );

    console.log(
      `Cycle ${result.cycle} | Innings ${result.innings} | ` +
      `Seq ${savedBall.seq} | Over ${savedBall.over + 1}.` +
      `${savedBall.ball} | Runs ${savedBall.runs} | ` +
      `Wicket ${savedBall.wicket}`
    );

    // Commentary is generated independently of the delivery schedule.
    generateBallCommentary(savedBall);
  } catch (error) {
    console.error('Simulator error:', error.message);
  }

  if (simulatorRunning) {
    simulatorTimer = setTimeout(generateNextBall, BALL_INTERVAL);
  }
};

export const startMatchSimulator = async () => {
  if (simulatorRunning) {
    console.log('Simulator is already running.');
    return;
  }

  if (simulatorStarting) {
    return simulatorStarting;
  }

  simulatorStarting = (async () => {
    const match = await pool.query(
      `UPDATE matches
       SET status = 'live'
       WHERE id = $1
       RETURNING id`,
      [MATCH_ID]
    );

    if (!match.rowCount) {
      throw new Error('Demo match does not exist.');
    }

    const currentCycle = await pool.query(
      `SELECT COALESCE(MAX(cycle), 0) AS current_cycle
       FROM balls
       WHERE match_id = $1`,
      [MATCH_ID]
    );

    const cycle = Math.max(
      1,
      Number(currentCycle.rows[0].current_cycle)
    );

    simulatorRunning = true;

    console.log(
      `Krikbuzz Live simulator started. Match: ${MATCH_ID}, current cycle: ${cycle}.`
    );

    generateNextBall();
  })();

  try {
    await simulatorStarting;
  } finally {
    simulatorStarting = null;
  }
};

export const stopMatchSimulator = () => {
  simulatorRunning = false;

  if (simulatorTimer) {
    clearTimeout(simulatorTimer);
    simulatorTimer = null;
  }

  console.log('Krikbuzz Live simulator stopped.');
};
