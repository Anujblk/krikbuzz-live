
import { z } from 'zod';
import { pool } from '../config/database.js';
import { generateAIResponse } from '../services/gemini.service.js';

const questionSchema = z.object({
  question: z.string().trim().min(3).max(300),
});

const classifyWithFallback = (question) => {
  const q = question.toLowerCase();

  if (/top scorer|highest scorer|most runs|who scored the most/.test(q)) {
    return { intent: 'top_scorer', player: null };
  }

  if (/current score|score now|team score|how many runs.*team/.test(q)) {
    return { intent: 'current_score', player: null };
  }

  if (/run rate|run rate now|current run rate/.test(q)) {
    return { intent: 'run_rate', player: null };
  }

  if (/wickets.*bowler|bowler.*wickets|most wickets/.test(q)) {
    return { intent: 'wickets_by_bowler', player: null };
  }

  const playerMatch = question.match(
    /(?:how many runs has|runs scored by|runs of)\s+(.+?)(?:\?|$)/i
  );

  if (playerMatch) {
    return {
      intent: 'player_runs',
      player: playerMatch[1].trim(),
    };
  }

  return { intent: 'unknown', player: null };
};

const classifyQuestion = async (question) => {
  const fallback = classifyWithFallback(question);

  const prompt = `
Classify this cricket question into exactly one intent:
top_scorer, current_score, player_runs, run_rate,
wickets_by_bowler, unknown.

Return ONLY valid JSON:
{"intent":"intent_name","player":"player name or null"}

Question: "${question}"

Rules:
- player_runs requires a specific batter name.
- wickets_by_bowler asks about wickets taken by a bowler.
- Do not answer the question or invent statistics.
`;

  try {
    const aiResponse = await generateAIResponse(prompt);

    if (aiResponse) {
      const cleaned = aiResponse
        .replace(/```json/gi, '')
        .replace(/```/g, '')
        .trim();

      const parsed = JSON.parse(cleaned);

      const allowedIntents = [
        'top_scorer',
        'current_score',
        'player_runs',
        'run_rate',
        'wickets_by_bowler',
        'unknown',
      ];

      if (allowedIntents.includes(parsed.intent)) {
        return {
          intent: parsed.intent,
          player:
            typeof parsed.player === 'string'
              ? parsed.player.trim()
              : null,
        };
      }
    }
  } catch (error) {
    console.error('Question classification fallback:', error.message);
  }

  return fallback;
};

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

export const askMatch = async (req, res) => {
  try {
    const validation = questionSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        error: 'Please provide a valid question between 3 and 300 characters.',
      });
    }

    const { question } = validation.data;
    const matchId = req.params.id;

    const matchResult = await pool.query(
      'SELECT id FROM matches WHERE id = $1',
      [matchId]
    );

    if (!matchResult.rowCount) {
      return res.status(404).json({
        error: 'Match not found.',
      });
    }

    const latestResult = await pool.query(
      `SELECT cycle, innings
       FROM balls
       WHERE match_id = $1
       ORDER BY seq DESC
       LIMIT 1`,
      [matchId]
    );

    if (!latestResult.rowCount) {
      return res.json({
        answer: 'There is no ball data available for this match yet.',
      });
    }

    const { cycle, innings } = latestResult.rows[0];
    const classification = await classifyQuestion(question);

    let answer;

    switch (classification.intent) {
      case 'current_score': {
        const result = await pool.query(
          `SELECT
             COALESCE(SUM(runs), 0)::int AS total_runs,
             COUNT(*) FILTER (WHERE wicket = TRUE)::int AS wickets,
             COUNT(*) FILTER (
               WHERE ${LEGAL_BALL_FILTER}
             )::int AS legal_balls
           FROM balls
           WHERE match_id = $1 AND cycle = $2 AND innings = $3`,
          [matchId, cycle, innings]
        );

        const stats = result.rows[0];
        const overs = Math.floor(stats.legal_balls / 6);
        const balls = stats.legal_balls % 6;

        answer =
          `Current score in innings ${innings}: ` +
          `${stats.total_runs}/${stats.wickets} (${overs}.${balls} overs).`;
        break;
      }

      case 'run_rate': {
        const result = await pool.query(
          `SELECT
             COALESCE(SUM(runs), 0)::numeric AS total_runs,
             COUNT(*) FILTER (
               WHERE ${LEGAL_BALL_FILTER}
             )::int AS legal_balls
           FROM balls
           WHERE match_id = $1 AND cycle = $2 AND innings = $3`,
          [matchId, cycle, innings]
        );

        const stats = result.rows[0];

        const runRate =
          stats.legal_balls > 0
            ? Number(stats.total_runs) / (stats.legal_balls / 6)
            : 0;

        answer = `Current run rate in innings ${innings}: ${runRate.toFixed(2)}.`;
        break;
      }

      case 'top_scorer': {
        const result = await pool.query(
          `SELECT
             striker AS player,
             SUM(${BATTER_RUNS_EXPRESSION})::int AS runs
           FROM balls
           WHERE match_id = $1 AND cycle = $2 AND innings = $3
           GROUP BY striker
           ORDER BY runs DESC, striker ASC
           LIMIT 1`,
          [matchId, cycle, innings]
        );

        answer = result.rowCount
          ? `${result.rows[0].player} is the top scorer in innings ${innings} with ${result.rows[0].runs} runs.`
          : 'No batter statistics are available yet.';
        break;
      }

      case 'player_runs': {
        if (!classification.player) {
          answer = 'Please mention the batter name you want to check.';
          break;
        }

        const result = await pool.query(
          `SELECT
             striker AS player,
             SUM(${BATTER_RUNS_EXPRESSION})::int AS runs
           FROM balls
           WHERE match_id = $1
             AND cycle = $2
             AND innings = $3
             AND striker ILIKE $4
           GROUP BY striker`,
          [matchId, cycle, innings, classification.player]
        );

        answer = result.rowCount
          ? `${result.rows[0].player} has scored ${result.rows[0].runs} runs in innings ${innings}.`
          : `I couldn't find batter "${classification.player}" in this innings.`;
        break;
      }

      case 'wickets_by_bowler': {
        const result = await pool.query(
          `SELECT
             bowler,
             COUNT(*)::int AS wickets
           FROM balls
           WHERE match_id = $1
             AND cycle = $2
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
          : 'No bowler-credited wickets have been recorded in this innings yet.';
        break;
      }

      default:
        answer =
          'I can answer questions about the current score, top scorer, ' +
          "a batter's runs, run rate, and wickets by bowler. Please try one of these.";
    }

    return res.json({ answer });

  } catch (error) {
    console.error('Ask the Match error:', error.message);

    return res.status(500).json({
      error: 'Unable to answer the question right now.',
    });
  }
};
