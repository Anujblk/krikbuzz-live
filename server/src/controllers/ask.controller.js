import { z } from 'zod';
import { pool } from '../config/database.js';
import { generateAIResponse } from '../services/gemini.service.js';

const questionSchema = z.object({
  question: z.string().trim().min(3).max(300),
});

const CONTEXT_TTL_MS = 15 * 60 * 1000;
const MAX_CONTEXTS = 1000;
const askContexts = new Map();
const ALLOWED_INTENTS = new Set([
  'current_score',
  'run_rate',
  'top_scorer',
  'player_runs',
  'wickets_by_bowler',
  'extras',
  'over_summary',
  'recent_deliveries',
  'unknown',
]);

const VISIBLE_BALLS_CTE = `
  WITH revealed_balls AS (
    SELECT b.*
    FROM balls b
    INNER JOIN revealed_deliveries r
      ON r.match_id = b.match_id
     AND r.seq = b.seq
    WHERE b.match_id = $1
  )
`;

const LEGAL_BALL_FILTER = `
  extra IS NULL
  OR LOWER(REPLACE(extra, '_', '-'))
     NOT IN ('wide', 'no-ball')
`;

const BATTER_RUNS_EXPRESSION = `
  CASE
    WHEN LOWER(REPLACE(COALESCE(extra, ''), '_', '-')) = 'wide'
      THEN 0
    WHEN LOWER(REPLACE(COALESCE(extra, ''), '_', '-')) = 'no-ball'
      THEN GREATEST(runs - 1, 0)
    ELSE runs
  END
`;

const classifyWithFallback = (question) => {
  const q = question.toLowerCase();

  if (/last\s+\d*\s*balls?|recent deliveries|delivery history/.test(q)) {
    const count = q.match(/last\s+(\d+)\s+balls?/);
    return {
      intent: 'recent_deliveries',
      count: count ? Math.min(Math.max(Number(count[1]), 1), 10) : 5,
    };
  }

  const overMatch = q.match(/\bover\s+(\d+)\b/);
  if (overMatch && /over|runs|score|wicket|happened|summary/.test(q)) {
    return {
      intent: 'over_summary',
      over: Number(overMatch[1]),
    };
  }

  if (/extras|wides|wide balls|no[- ]balls/.test(q)) {
    return { intent: 'extras' };
  }

  if (/top scorer|highest scorer|most runs|who scored the most/.test(q)) {
    return { intent: 'top_scorer' };
  }

  if (/current score|score now|team score|how many runs.*team/.test(q)) {
    return { intent: 'current_score' };
  }

  if (/run rate|run rate now|current run rate/.test(q)) {
    return { intent: 'run_rate' };
  }

  if (/wickets.*bowler|bowler.*wickets|most wickets/.test(q)) {
    return { intent: 'wickets_by_bowler' };
  }

  const playerMatch = question.match(
    /(?:how many runs has|runs scored by|runs of|what about|how about)\s+(.+?)(?:\?|$)/i
  );
  if (playerMatch) {
    return {
      intent: 'player_runs',
      player: playerMatch[1].trim(),
    };
  }

  return { intent: 'unknown' };
};

const classifyQuestion = async (question) => {
  const fallback = classifyWithFallback(question);

  if (fallback.intent !== 'unknown') {
    return fallback;
  }

  const prompt = `
Classify this cricket question into exactly one intent:
current_score, run_rate, top_scorer, player_runs,
wickets_by_bowler, extras, over_summary, recent_deliveries, unknown.

Return ONLY valid JSON:
{"intent":"intent_name","player":"player name or null","over":null,"count":null}

Question: "${question}"

Rules:
- player_runs requires a specific batter name.
- over_summary requires a one-based over number.
- recent_deliveries may include a count from 1 through 10.
- Do not answer the question or invent statistics.
`;

  try {
    const aiResponse = await generateAIResponse(prompt);
    if (!aiResponse) return fallback;

    const parsed = JSON.parse(
      aiResponse.replace(/```json/gi, '').replace(/```/g, '').trim()
    );

    if (!ALLOWED_INTENTS.has(parsed.intent)) return fallback;

    return {
      intent: parsed.intent,
      player:
        typeof parsed.player === 'string' &&
        parsed.player.trim().length <= 100
          ? parsed.player.trim()
          : null,
      over: Number.isSafeInteger(parsed.over) ? parsed.over : null,
      count:
        Number.isSafeInteger(parsed.count)
          ? Math.min(Math.max(parsed.count, 1), 10)
          : 5,
    };
  } catch (error) {
    console.error('Question classification fallback:', error.message);
    return fallback;
  }
};

const removeExpiredContexts = (now) => {
  for (const [key, context] of askContexts) {
    if (context.expiresAt <= now) askContexts.delete(key);
  }
};

const getContextKey = (userId, matchId) => `${userId}:${matchId}`;

const applyFollowUpContext = (question, classification, context) => {
  if (
    context?.intent === 'player_runs' &&
    /^(and|what about|how about)\b/i.test(question.trim())
  ) {
    const playerMatch = question.match(
      /^(?:and|what about|how about)\s+(.+?)(?:\?|$)/i
    );

    if (playerMatch) {
      const player = playerMatch[1].trim();
      if (/^(him|her|them|he|she|that batter|the batter)$/i.test(player)) {
        return {
          ...classification,
          intent: 'player_runs',
          player: context.player,
        };
      }

      if (classification.intent === 'unknown') {
        return { intent: 'player_runs', player };
      }

      return classification;
    }

    if (classification.intent === 'unknown') {
      return { intent: 'player_runs', player: context.player };
    }
    return {
      ...classification,
      intent: 'player_runs',
      player: context.player,
    };
  }

  return classification;
};

const formatDelivery = (delivery) => {
  const outcome = delivery.wicket
    ? 'wicket'
    : delivery.extra
      ? `${delivery.runs} runs (${delivery.extra})`
      : `${delivery.runs} runs`;
  return `${delivery.over + 1}.${delivery.ball}: ${outcome}`;
};

export const askMatch = async (req, res) => {
  try {
    const validation = questionSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        error: 'Please provide a valid question between 3 and 300 characters.',
      });
    }

    const question = validation.data.question;
    const matchId = req.params.id;
    const userId = req.user.id;

    const matchResult = await pool.query(
      'SELECT id FROM matches WHERE id = $1',
      [matchId]
    );

    if (!matchResult.rowCount) {
      return res.status(404).json({ error: 'Match not found.' });
    }

    const latestResult = await pool.query(
      `${VISIBLE_BALLS_CTE}
       SELECT cycle, innings, "over"
       FROM revealed_balls
       ORDER BY seq DESC
       LIMIT 1`,
      [matchId]
    );

    if (!latestResult.rowCount) {
      return res.json({
        answer: 'No deliveries have been revealed for this match yet.',
      });
    }

    const { cycle, innings, over: latestOver } = latestResult.rows[0];
    const now = Date.now();
    removeExpiredContexts(now);

    const contextKey = getContextKey(userId, matchId);
    const previousContext = askContexts.get(contextKey);
    const classification = applyFollowUpContext(
      question,
      await classifyQuestion(question),
      previousContext
    );

    let answer;

    switch (classification.intent) {
      case 'current_score':
      case 'run_rate': {
        const result = await pool.query(
          `${VISIBLE_BALLS_CTE}
           SELECT
             COALESCE(SUM(runs), 0)::int AS total_runs,
             COUNT(*) FILTER (WHERE wicket = TRUE)::int AS wickets,
             COUNT(*) FILTER (
               WHERE ${LEGAL_BALL_FILTER}
             )::int AS legal_balls
           FROM revealed_balls
           WHERE cycle = $2 AND innings = $3`,
          [matchId, cycle, innings]
        );

        const stats = result.rows[0];
        const overs = Math.floor(stats.legal_balls / 6);
        const balls = stats.legal_balls % 6;

        if (classification.intent === 'run_rate') {
          const runRate =
            stats.legal_balls > 0
              ? Number(stats.total_runs) / (stats.legal_balls / 6)
              : 0;
          answer = `Current run rate in innings ${innings}: ${runRate.toFixed(2)}.`;
        } else {
          answer =
            `Current score in innings ${innings}: ` +
            `${stats.total_runs}/${stats.wickets} (${overs}.${balls} overs).`;
        }
        break;
      }

      case 'top_scorer': {
        const result = await pool.query(
          `${VISIBLE_BALLS_CTE}
           SELECT
             striker AS player,
             SUM(${BATTER_RUNS_EXPRESSION})::int AS runs
           FROM revealed_balls
           WHERE cycle = $2 AND innings = $3 AND striker IS NOT NULL
           GROUP BY striker
           ORDER BY runs DESC, striker ASC
           LIMIT 1`,
          [matchId, cycle, innings]
        );

        answer = result.rowCount
          ? `${result.rows[0].player} is the top scorer in innings ${innings} with ${result.rows[0].runs} runs.`
          : 'No batter statistics are available in the revealed deliveries yet.';
        break;
      }

      case 'player_runs': {
        if (!classification.player) {
          answer = 'Please mention the batter name you want to check.';
          break;
        }

        const result = await pool.query(
          `${VISIBLE_BALLS_CTE}
           SELECT
             striker AS player,
             SUM(${BATTER_RUNS_EXPRESSION})::int AS runs
           FROM revealed_balls
           WHERE cycle = $2
             AND innings = $3
             AND striker ILIKE $4
           GROUP BY striker`,
          [matchId, cycle, innings, classification.player]
        );

        answer = result.rowCount
          ? `${result.rows[0].player} has scored ${result.rows[0].runs} runs in innings ${innings}.`
          : `Batter "${classification.player}" has not appeared in the revealed deliveries for this innings.`;
        break;
      }

      case 'wickets_by_bowler': {
        const result = await pool.query(
          `${VISIBLE_BALLS_CTE}
           SELECT bowler, COUNT(*)::int AS wickets
           FROM revealed_balls
           WHERE cycle = $2
             AND innings = $3
             AND wicket = TRUE
             AND LOWER(wicket_type) IN (
               'bowled', 'caught', 'lbw', 'stumped'
             )
           GROUP BY bowler
           ORDER BY wickets DESC, bowler ASC
           LIMIT 1`,
          [matchId, cycle, innings]
        );

        answer = result.rowCount
          ? `${result.rows[0].bowler} has taken ${result.rows[0].wickets} wickets in innings ${innings}.`
          : 'No bowler-credited wickets have been recorded in the revealed deliveries yet.';
        break;
      }

      case 'extras': {
        const result = await pool.query(
          `${VISIBLE_BALLS_CTE}
           SELECT
             COUNT(*) FILTER (
               WHERE LOWER(REPLACE(COALESCE(extra, ''), '_', '-')) = 'wide'
             )::int AS wides,
             COUNT(*) FILTER (
               WHERE LOWER(REPLACE(COALESCE(extra, ''), '_', '-')) = 'no-ball'
             )::int AS no_balls,
             COUNT(*) FILTER (
               WHERE extra IS NOT NULL
                 AND LOWER(REPLACE(extra, '_', '-'))
                     NOT IN ('wide', 'no-ball')
             )::int AS other_extras
           FROM revealed_balls
           WHERE cycle = $2 AND innings = $3`,
          [matchId, cycle, innings]
        );

        const { wides, no_balls: noBalls, other_extras: otherExtras } =
          result.rows[0];
        answer =
          `Revealed extras in innings ${innings}: ${wides} wides, ` +
          `${noBalls} no-balls, and ${otherExtras} other extras.`;
        break;
      }

      case 'over_summary': {
        const requestedOver = classification.over;

        if (!Number.isSafeInteger(requestedOver) || requestedOver < 1) {
          answer = 'Please provide a valid over number.';
          break;
        }

        if (requestedOver > 20 || requestedOver - 1 > latestOver) {
          answer = `Over ${requestedOver} has not been reached in the revealed deliveries yet.`;
          break;
        }

        const result = await pool.query(
          `${VISIBLE_BALLS_CTE}
           SELECT seq, "over", ball, runs, extra, wicket
           FROM revealed_balls
           WHERE cycle = $2 AND innings = $3 AND "over" = $4
           ORDER BY seq`,
          [matchId, cycle, innings, requestedOver - 1]
        );

        if (!result.rowCount) {
          answer = `No deliveries from over ${requestedOver} have been revealed yet.`;
          break;
        }

        const runs = result.rows.reduce(
          (sum, delivery) => sum + Number(delivery.runs),
          0
        );
        const wickets = result.rows.filter((delivery) => delivery.wicket).length;
        const details = result.rows.map(formatDelivery).join(', ');
        answer =
          `Revealed deliveries in over ${requestedOver}: ${runs} runs, ` +
          `${wickets} wickets (${details}).`;
        break;
      }

      case 'recent_deliveries': {
        const count =
          Number.isSafeInteger(classification.count)
            ? Math.min(Math.max(classification.count, 1), 10)
            : 5;
        const result = await pool.query(
          `${VISIBLE_BALLS_CTE}
           SELECT seq, "over", ball, runs, extra, wicket
           FROM revealed_balls
           WHERE cycle = $2 AND innings = $3
           ORDER BY seq DESC
           LIMIT $4`,
          [matchId, cycle, innings, count]
        );

        answer = result.rowCount
          ? `Latest revealed deliveries: ${result.rows
              .reverse()
              .map(formatDelivery)
              .join('; ')}.`
          : 'No deliveries have been revealed in this innings yet.';
        break;
      }

      default:
        answer =
          'I can answer questions about the current score, run rate, top scorer, ' +
          "a batter's runs, bowler wickets, extras, an over, or recent deliveries.";
    }

    if (classification.intent !== 'unknown') {
      askContexts.delete(contextKey);
      askContexts.set(contextKey, {
        intent: classification.intent,
        player: classification.player || null,
        expiresAt: now + CONTEXT_TTL_MS,
      });

      if (askContexts.size > MAX_CONTEXTS) {
        const oldestKey = askContexts.keys().next().value;
        askContexts.delete(oldestKey);
      }
    }

    return res.json({ answer });
  } catch (error) {
    console.error('Ask the Match error:', error.message);

    return res.status(500).json({
      error: 'Unable to answer the question right now.',
    });
  }
};
