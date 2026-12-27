import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  query: vi.fn(),
  generateAIResponse: vi.fn(),
}));

vi.mock('../config/database.js', () => ({
  pool: { query: mocks.query },
}));

vi.mock('../services/gemini.service.js', () => ({
  generateAIResponse: mocks.generateAIResponse,
}));

const { askMatch } = await import('./ask.controller.js');

function createResponse() {
  const response = {
    status: vi.fn(),
    json: vi.fn(),
  };
  response.status.mockReturnValue(response);
  response.json.mockReturnValue(response);
  return response;
}

function setupVisibleMatch({ hasRevealedBalls = true } = {}) {
  mocks.query.mockImplementation(async (sql) => {
    if (sql.includes('SELECT id FROM matches')) {
      return { rowCount: 1, rows: [{ id: 'demo' }] };
    }

    if (sql.includes('SELECT cycle, innings, "over"')) {
      return hasRevealedBalls
        ? {
            rowCount: 1,
            rows: [{ cycle: 1, innings: 1, over: 4 }],
          }
        : { rowCount: 0, rows: [] };
    }

    throw new Error(`Unexpected pool query: ${sql}`);
  });
}

function createRequest(question, { userId = 'fan-1', matchId = 'demo' } = {}) {
  return {
    params: { id: matchId },
    body: { question },
    user: { id: userId },
  };
}

describe('Ask the Match revealed-delivery boundary', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('uses the 105 revealed rows, not 195 unrevealed rows in a 300-row history', async () => {
    const storedDeliveries = Array.from({ length: 300 }, (_, index) => {
      const revealed = index < 105;
      const isLegal = index < 90;
      const runs = index < 24 ? 4 : index < 30 ? 1 : index < 90 ? 0 : 1;
      return {
        seq: index + 1,
        revealed,
        runs: revealed ? runs : 6,
        legal: revealed && isLegal,
        wicket: index < 3 || !revealed,
      };
    });
    const revealedDeliveries = storedDeliveries.filter(
      (delivery) => delivery.revealed
    );
    const visibleStats = {
      total_runs: revealedDeliveries.reduce(
        (total, delivery) => total + delivery.runs,
        0
      ),
      wickets: revealedDeliveries.filter((delivery) => delivery.wicket).length,
      legal_balls: revealedDeliveries.filter((delivery) => delivery.legal).length,
    };
    expect(storedDeliveries).toHaveLength(300);
    expect(revealedDeliveries).toHaveLength(105);

    setupVisibleMatch();
    mocks.query.mockImplementation(async (sql) => {
      if (sql.includes('SELECT id FROM matches')) {
        return { rowCount: 1, rows: [{ id: 'demo' }] };
      }
      if (sql.includes('SELECT cycle, innings, "over"')) {
        return {
          rowCount: 1,
          rows: [{ cycle: 1, innings: 1, over: 4 }],
        };
      }
      if (sql.includes('AS total_runs')) {
        return { rowCount: 1, rows: [visibleStats] };
      }
      throw new Error(`Unexpected pool query: ${sql}`);
    });

    const response = createResponse();
    await askMatch(createRequest('What is the current score?'), response);

    const statsQuery = mocks.query.mock.calls
      .map(([sql]) => sql)
      .find((sql) => sql.includes('AS total_runs'));

    expect(statsQuery).toContain('INNER JOIN revealed_deliveries');
    expect(statsQuery).toContain('r.seq = b.seq');
    expect(response.json).toHaveBeenCalledWith({
      answer: 'Current score in innings 1: 117/3 (15.0 overs).',
    });
    expect(mocks.generateAIResponse).not.toHaveBeenCalled();
  });

  it('does not expose a stored but unrevealed future over', async () => {
    setupVisibleMatch();
    const response = createResponse();

    await askMatch(
      createRequest('What happened in over 6?'),
      response
    );

    expect(response.json).toHaveBeenCalledWith({
      answer: 'Over 6 has not been reached in the revealed deliveries yet.',
    });
    expect(mocks.query.mock.calls.some(([sql]) =>
      sql.includes('SELECT seq, "over", ball, runs, extra, wicket')
    )).toBe(false);
  });

  it('returns an empty-state answer when no delivery has been revealed', async () => {
    setupVisibleMatch({ hasRevealedBalls: false });
    const response = createResponse();

    await askMatch(createRequest('Who is the top scorer?'), response);

    expect(response.json).toHaveBeenCalledWith({
      answer: 'No deliveries have been revealed for this match yet.',
    });
    expect(mocks.query).toHaveBeenCalledTimes(2);
  });

  it('only counts bowler wickets in the revealed delivery query', async () => {
    setupVisibleMatch();
    mocks.query.mockImplementation(async (sql) => {
      if (sql.includes('SELECT id FROM matches')) {
        return { rowCount: 1, rows: [{ id: 'demo' }] };
      }
      if (sql.includes('SELECT cycle, innings, "over"')) {
        return {
          rowCount: 1,
          rows: [{ cycle: 1, innings: 1, over: 4 }],
        };
      }
      if (sql.includes('COUNT(*)::int AS wickets')) {
        return { rowCount: 0, rows: [] };
      }
      throw new Error(`Unexpected pool query: ${sql}`);
    });

    const response = createResponse();

    await askMatch(
      createRequest('Which bowler has taken the most wickets?'),
      response
    );

    const wicketsQuery = mocks.query.mock.calls
      .map(([sql]) => sql)
      .find((sql) => sql.includes('COUNT(*)::int AS wickets'));
    expect(wicketsQuery).toContain('INNER JOIN revealed_deliveries');
    expect(response.json).toHaveBeenCalledWith({
      answer:
        'No bowler-credited wickets have been recorded in the revealed deliveries yet.',
    });
  });

  it('does not report batter statistics from stored but unrevealed deliveries', async () => {
    setupVisibleMatch();
    mocks.query.mockImplementation(async (sql) => {
      if (sql.includes('SELECT id FROM matches')) {
        return { rowCount: 1, rows: [{ id: 'demo' }] };
      }
      if (sql.includes('SELECT cycle, innings, "over"')) {
        return {
          rowCount: 1,
          rows: [{ cycle: 1, innings: 1, over: 4 }],
        };
      }
      if (sql.includes('striker AS player')) {
        return { rowCount: 0, rows: [] };
      }
      throw new Error(`Unexpected pool query: ${sql}`);
    });
    const response = createResponse();

    await askMatch(
      createRequest('Runs scored by Future Batter?'),
      response
    );

    const playerQuery = mocks.query.mock.calls
      .map(([sql]) => sql)
      .find((sql) => sql.includes('striker AS player'));
    expect(playerQuery).toContain('INNER JOIN revealed_deliveries');
    expect(response.json).toHaveBeenCalledWith({
      answer:
        'Batter "Future Batter" has not appeared in the revealed deliveries for this innings.',
    });
  });

  it('keeps follow-up batter context scoped to the same user and match', async () => {
    setupVisibleMatch();
    mocks.query.mockImplementation(async (sql) => {
      if (sql.includes('SELECT id FROM matches')) {
        return { rowCount: 1, rows: [{ id: 'demo' }] };
      }
      if (sql.includes('SELECT cycle, innings, "over"')) {
        return {
          rowCount: 1,
          rows: [{ cycle: 1, innings: 1, over: 4 }],
        };
      }
      if (sql.includes('striker AS player')) {
        return {
          rowCount: 1,
          rows: [{ player: 'Kohli', runs: 42 }],
        };
      }
      throw new Error(`Unexpected pool query: ${sql}`);
    });

    const firstResponse = createResponse();
    await askMatch(
      createRequest('Runs scored by Kohli?'),
      firstResponse
    );

    const followUpResponse = createResponse();
    await askMatch(createRequest('And?'), followUpResponse);

    const playerQueries = mocks.query.mock.calls
      .filter(([sql]) => sql.includes('striker AS player'))
      .map(([, params]) => params);
    expect(playerQueries).toEqual([
      ['demo', 1, 1, 'Kohli'],
      ['demo', 1, 1, 'Kohli'],
    ]);

    const otherUserResponse = createResponse();
    await askMatch(
      createRequest('And?', { userId: 'fan-2' }),
      otherUserResponse
    );
    expect(otherUserResponse.json).toHaveBeenCalledWith({
      answer:
        'I can answer questions about the current score, run rate, top scorer, a batter\'s runs, bowler wickets, extras, an over, or recent deliveries.',
    });
  });
});
