import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  query: vi.fn(),
  generateAIResponse: vi.fn(),
}));

vi.mock('../config/database.js', () => ({
  pool: { query: mocks.query },
}));

vi.mock('./gemini.service.js', () => ({
  generateAIResponse: mocks.generateAIResponse,
}));

const { answerMatchQuestion, AskMatchError } = await import('./askMatch.service.js');

const latestBall = {
  seq: 105,
  cycle: 1,
  innings: 1,
  over: 4,
  ball: 3,
  runs: 1,
  extra: null,
  wicket: false,
  striker: 'Kohli',
  bowler: 'Starc',
};

const currentStats = {
  runs: 117,
  wickets: 3,
  legal_balls: 90,
  wides: 10,
  no_balls: 5,
  unsupported_extras: 0,
};

const baseResults = () => ({
  currentStats,
  topBatter: {
    player: 'Kohli',
    runs: 42,
    unsupported_extras: 0,
  },
  batterStats: {
    player: 'Kohli',
    runs: 42,
    balls_faced: 30,
    fours: 4,
    sixes: 2,
    dot_balls: 8,
    unsupported_extras: 0,
  },
  bowlerStats: {
    bowler: 'Starc',
    runs_conceded: 22,
    legal_balls: 18,
    wickets: 2,
    wides: 1,
    no_balls: 0,
    unsupported_extras: 0,
  },
  extras: { wides: 10, no_balls: 5, other_extras: 0 },
  overRows: [],
  overDeliveries: [],
  history: [],
  innings: [],
  analysisOvers: [],
  analysisWickets: [],
  comparisonRows: [],
});

function setupDatabase({
  latest = latestBall,
  context = null,
  requestCount = 1,
  results = baseResults(),
  matchExists = true,
} = {}) {
  mocks.query.mockImplementation(async (sql, params = []) => {
    if (sql.includes('SELECT id, teams, status FROM matches')) {
      return matchExists
        ? {
            rowCount: 1,
            rows: [{
              id: 'demo',
              teams: {
                team1: { name: 'India' },
                team2: { name: 'Australia' },
              },
              status: 'live',
            }],
          }
        : { rowCount: 0, rows: [] };
    }

    if (sql.includes('INSERT INTO ask_request_limits')) {
      return { rowCount: 1, rows: [{ request_count: requestCount }] };
    }

    if (
      sql.includes('SELECT seq, cycle, innings, "over", ball, runs, extra, wicket') &&
      sql.includes('ORDER BY seq DESC') &&
      sql.includes('LIMIT 1')
    ) {
      return latest
        ? { rowCount: 1, rows: [latest] }
        : { rowCount: 0, rows: [] };
    }

    if (sql.includes('SELECT intent, entities, cycle, innings')) {
      return context
        ? { rowCount: 1, rows: [context] }
        : { rowCount: 0, rows: [] };
    }

    if (sql.includes('INSERT INTO ask_match_context')) {
      return { rowCount: 1, rows: [] };
    }

    if (sql.includes('AS balls_faced')) {
      return { rowCount: results.batterStats ? 1 : 0, rows: results.batterStats ? [results.batterStats] : [] };
    }
    if (sql.includes(' AS name,')) {
      return {
        rowCount: results.comparisonRows.length,
        rows: results.comparisonRows,
      };
    }
    if (sql.includes('striker AS player')) {
      return { rowCount: results.topBatter ? 1 : 0, rows: results.topBatter ? [results.topBatter] : [] };
    }
    if (sql.includes('AS runs_conceded')) {
      return {
        rowCount: results.bowlerStats ? 1 : 0,
        rows: results.bowlerStats ? [results.bowlerStats] : [],
      };
    }
    if (sql.includes('AS other_extras')) {
      return { rowCount: 1, rows: [results.extras] };
    }
    if (sql.includes('GROUP BY "over"')) {
      return { rowCount: results.overRows.length, rows: results.overRows };
    }
    if (
      sql.includes('SELECT seq, cycle, innings, "over", ball, runs, extra, wicket') &&
      sql.includes('AND "over" = $4')
    ) {
      return {
        rowCount: results.overDeliveries.length,
        rows: results.overDeliveries,
      };
    }
    if (sql.includes('WHERE TRUE')) {
      return { rowCount: results.history.length, rows: results.history };
    }
    if (sql.includes('GROUP BY innings')) {
      return { rowCount: results.innings.length, rows: results.innings };
    }
    if (sql.includes('WHERE cycle = $2 AND wicket = TRUE')) {
      return {
        rowCount: results.analysisWickets.length,
        rows: results.analysisWickets,
      };
    }
    if (sql.includes('SELECT innings, "over"')) {
      return { rowCount: results.analysisOvers.length, rows: results.analysisOvers };
    }
    if (sql.includes('AS legal_balls') && sql.includes('AS unsupported_extras')) {
      return { rowCount: 1, rows: [results.currentStats] };
    }

    throw new Error(`Unexpected query: ${sql}\nParams: ${JSON.stringify(params)}`);
  });
}

const ask = (question, overrides = {}) =>
  answerMatchQuestion({
    userId: '4d6c6d55-4861-4ce1-9700-5e337e4d75ac',
    matchId: 'demo',
    question,
    ...overrides,
  });

describe('Ask Match service revealed-data safety', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('calculates the 105 revealed rows and excludes 195 stored future rows', async () => {
    const stored = Array.from({ length: 300 }, (_, index) => {
      const revealed = index < 105;
      const runs = index < 24 ? 4 : index < 30 ? 1 : index < 90 ? 0 : 1;
      return {
        seq: index + 1,
        revealed,
        runs: revealed ? runs : 6,
        legal: revealed && index < 90,
        wicket: index < 3 || !revealed,
      };
    });
    const visible = stored.filter((ball) => ball.revealed);
    const visibleStats = {
      runs: visible.reduce((total, ball) => total + ball.runs, 0),
      wickets: visible.filter((ball) => ball.wicket).length,
      legal_balls: visible.filter((ball) => ball.legal).length,
      wides: 10,
      no_balls: 5,
      unsupported_extras: 0,
    };
    expect(stored).toHaveLength(300);
    expect(visible).toHaveLength(105);
    setupDatabase({ results: { ...baseResults(), currentStats: visibleStats } });

    const result = await ask('What is the current score?');

    expect(result.answer).toBe('Current score in innings 1: 117/3 (15.0 overs).');
    const dataQueries = mocks.query.mock.calls
      .map(([sql]) => sql)
      .filter((sql) => sql.includes('WITH revealed_balls'));
    expect(dataQueries.length).toBeGreaterThan(0);
    for (const sql of dataQueries) {
      expect(sql).toContain('INNER JOIN revealed_deliveries');
      expect(sql).toContain('r.seq = b.seq');
      expect(sql).toContain('WHERE b.match_id = $1');
    }
    expect(mocks.generateAIResponse).not.toHaveBeenCalled();
  });

  it('excludes future wickets and player data in bowler and batter queries', async () => {
    setupDatabase({
      results: {
        ...baseResults(),
        topBatter: null,
        batterStats: null,
        bowlerStats: null,
      },
    });

    const topScorer = await ask('Who is the top scorer?');
    expect(topScorer.answer).toContain('No batter statistics');

    const batter = await ask('Runs scored by Future Batter?');
    expect(batter.answer).toContain('has not appeared in the revealed deliveries');

    const bowler = await ask('Which bowler has taken the most wickets?');
    expect(bowler.answer).toContain('No bowler statistics are available');

    const protectedQueries = mocks.query.mock.calls
      .map(([sql]) => sql)
      .filter((sql) => sql.includes('WITH revealed_balls'));
    expect(protectedQueries.length).toBeGreaterThanOrEqual(5);
    for (const sql of protectedQueries) {
      expect(sql).toContain('INNER JOIN revealed_deliveries');
      expect(sql).toContain('r.seq = b.seq');
    }
  });

  it('answers top-scorer and individual batter questions from revealed rows', async () => {
    setupDatabase();

    const top = await ask('Who is the top scorer?');
    const batter = await ask('Runs scored by Kohli?');

    expect(top.answer).toBe('Kohli is the top scorer in innings 1 with 42 runs.');
    expect(batter.answer).toBe('Kohli has scored 42 runs from 30 balls.');
    const batterQuery = mocks.query.mock.calls.find(([sql]) =>
      sql.includes('AS balls_faced')
    );
    expect(batterQuery[0]).toContain('INNER JOIN revealed_deliveries');
    expect(batterQuery[1]).toEqual(['demo', 1, 1, 'Kohli']);
  });

  it('answers bowler economy and player comparisons only from the active innings', async () => {
    const results = {
      ...baseResults(),
      comparisonRows: [
        { name: 'Kohli', runs: 42, fours: 4, sixes: 2, no_balls: 0, unsupported_extras: 0 },
        { name: 'Smith', runs: 31, fours: 3, sixes: 1, no_balls: 0, unsupported_extras: 0 },
      ],
    };
    setupDatabase({ results });

    const bowler = await ask('Economy by bowler Starc?');
    const comparison = await ask('Compare Kohli and Smith');

    expect(bowler.answer).toContain('Starc: 2 wickets');
    expect(comparison.answer).toContain('Kohli: 42 runs');
    expect(comparison.answer).toContain('Smith: 31 runs');
    const comparisonQuery = mocks.query.mock.calls.find(([sql]) =>
      sql.includes(' AS name,')
    );
    expect(comparisonQuery[0]).toContain('INNER JOIN revealed_deliveries');
    expect(comparisonQuery[1]).toEqual(['demo', 1, 1, ['kohli', 'smith']]);
  });

  it('returns counts of revealed wides/no-balls without claiming unsupported extra runs', async () => {
    setupDatabase();

    const counts = await ask('How many wides and no-balls?');
    expect(counts.answer).toContain('10 wides, 5 no-balls');

    const extraRuns = await ask('How many runs came from extras?');
    expect(extraRuns.answer).toContain('does not separate extra runs');
  });

  it('does not query an unrevealed future over', async () => {
    setupDatabase();

    const result = await ask('What happened in over 18?');

    expect(result.answer).toContain('Over 18 has not been played yet');
    expect(
      mocks.query.mock.calls.some(([sql]) => sql.includes('GROUP BY "over"'))
    ).toBe(false);
  });

  it('labels the live over incomplete instead of treating it as completed', async () => {
    const results = {
      ...baseResults(),
      overRows: [{
        over: 4,
        runs: 8,
        wickets: 0,
        legal_balls: 2,
        unsupported_extras: 0,
        wides: 0,
        no_balls: 0,
        boundaries: 1,
      }],
      overDeliveries: [{
        seq: 105,
        cycle: 1,
        innings: 1,
        over: 4,
        ball: 3,
        runs: 4,
        extra: null,
        wicket: false,
        striker: 'Kohli',
        bowler: 'Starc',
        commentary: 'A crisp boundary.',
      }],
    };
    setupDatabase({ results });

    const answer = await ask('What happened in over 5?');

    expect(answer.answer).toContain('Over 5 (incomplete so far)');
    expect(answer.answer).toContain('8 runs');
  });

  it('keeps extras scoped to the requested revealed innings and over', async () => {
    setupDatabase();

    await ask('How many wides were bowled in over 3 in the first innings?');

    const extrasQuery = mocks.query.mock.calls.find(([sql]) =>
      sql.includes('AS other_extras') &&
      sql.includes('AND ($4::int IS NULL OR "over" = $4)')
    );
    expect(extrasQuery[0]).toContain('INNER JOIN revealed_deliveries');
    expect(extrasQuery[0]).toContain('cycle = $2 AND innings = $3');
    expect(extrasQuery[1]).toEqual(['demo', 1, 1, 2, null]);
  });

  it('does not treat a future innings as played', async () => {
    setupDatabase();

    const answer = await ask('How many extras were in the second innings?');

    expect(answer.answer).toBe(
      'Innings 2 has not started in the revealed deliveries yet.'
    );
  });

  it('answers an after-sequence request with revealed rows only and uses bound parameters', async () => {
    const results = {
      ...baseResults(),
      history: [{
        seq: 105,
        cycle: 1,
        innings: 1,
        over: 4,
        ball: 3,
        runs: 1,
        extra: null,
        wicket: false,
      }],
    };
    setupDatabase({ results });

    const result = await ask('Show deliveries after sequence 104');

    expect(result.answer).toContain('#105 5.3: 1 run');
    const historyCall = mocks.query.mock.calls.find(([sql]) =>
      sql.includes('WHERE TRUE AND seq > $2')
    );
    expect(historyCall).toBeDefined();
    expect(historyCall[0]).toContain('INNER JOIN revealed_deliveries');
    expect(historyCall[1]).toEqual(['demo', 104, 51]);
  });

  it('supports before-sequence history while retaining the revealed-row join', async () => {
    const results = {
      ...baseResults(),
      history: [{
        seq: 104,
        cycle: 1,
        innings: 1,
        over: 4,
        ball: 2,
        runs: 4,
        extra: null,
        wicket: false,
      }],
    };
    setupDatabase({ results });

    const answer = await ask('Show deliveries before sequence 105');

    expect(answer.answer).toContain('#104 5.2: 4 runs');
    const historyCall = mocks.query.mock.calls.find(([sql]) =>
      sql.includes('WHERE TRUE AND seq < $2')
    );
    expect(historyCall[0]).toContain('INNER JOIN revealed_deliveries');
    expect(historyCall[1]).toEqual(['demo', 105, 51]);
  });

  it('does not return stored sequence numbers beyond the latest revealed sequence', async () => {
    setupDatabase();

    const result = await ask('Show deliveries after sequence 105');

    expect(result.answer).toContain('No additional deliveries have been revealed after sequence 105');
    expect(
      mocks.query.mock.calls.some(([sql]) => sql.includes('WHERE TRUE'))
    ).toBe(false);
  });

  it('handles an empty visibility set without calling Gemini', async () => {
    setupDatabase({ latest: null });

    const result = await ask('Summarize the match so far');

    expect(result.answer).toBe('No deliveries have been revealed for this match yet.');
    expect(mocks.generateAIResponse).not.toHaveBeenCalled();
  });

  it('keeps follow-up player references in the authenticated user and match context', async () => {
    const context = {
      intent: 'top_scorer',
      entities: { player: 'Kohli', stat: 'runs' },
      cycle: 1,
      innings: 1,
      over: 4,
    };
    setupDatabase({ context });

    const result = await ask('What is his strike rate?');

    expect(result.answer).toContain("Kohli's strike rate is");
    const batterQuery = mocks.query.mock.calls.find(([sql]) =>
      sql.includes('AS balls_faced')
    );
    expect(batterQuery[0]).toContain('INNER JOIN revealed_deliveries');
    expect(batterQuery[1]).toEqual(['demo', 1, 1, 'Kohli']);
  });

  it('classifies a recent-wickets query and counts only the requested revealed deliveries', async () => {
    const results = {
      ...baseResults(),
      history: [
        { seq: 105, over: 4, ball: 3, runs: 0, extra: null, wicket: true },
        { seq: 104, over: 4, ball: 2, runs: 0, extra: null, wicket: false },
        { seq: 103, over: 4, ball: 1, runs: 4, extra: null, wicket: false },
      ],
    };
    setupDatabase({ results });

    const answer = await ask('How many wickets in the last 3 deliveries?');

    expect(answer.answer).toBe('1 wicket in the latest 3 revealed deliveries.');
    const historyQuery = mocks.query.mock.calls.find(([sql]) =>
      sql.includes('WHERE TRUE')
    );
    expect(historyQuery[0]).toContain('INNER JOIN revealed_deliveries');
    expect(historyQuery[1]).toEqual(['demo', 1, 1, 3]);
  });

  it('sends only verified aggregates to Gemini for analytical answers', async () => {
    const results = {
      ...baseResults(),
      innings: [{ innings: 1, runs: 117, wickets: 3, legal_balls: 90 }],
      analysisOvers: [{
        innings: 1,
        over: 4,
        runs: 8,
        wickets: 0,
        legal_balls: 2,
      }],
      analysisWickets: [{
        seq: 93,
        innings: 1,
        over: 4,
        ball: 1,
        runs: 0,
        wicket_type: 'caught',
        striker: 'Batter',
        bowler: 'Bowler',
      }],
    };
    setupDatabase({ results });
    mocks.generateAIResponse.mockResolvedValue(
      'The revealed overs show an increase in runs per over.'
    );

    const answer = await ask('Why did the run rate increase?');

    expect(answer.answer).toContain('revealed overs');
    expect(mocks.generateAIResponse).toHaveBeenCalledOnce();
    const [prompt, options] = mocks.generateAIResponse.mock.calls[0];
    expect(prompt).toContain('"runs":117');
    expect(prompt).toContain('"seq":93');
    expect(options).toEqual({
      maxRetries: 1,
      maxOutputTokens: 180,
      temperature: 0.2,
    });
    for (const [sql] of mocks.query.mock.calls.filter(([sql]) =>
      sql.includes('WITH revealed_balls')
    )) {
      expect(sql).toContain('INNER JOIN revealed_deliveries');
    }
  });

  it('persists short-lived context without storing the conversation text', async () => {
    setupDatabase();

    await ask('Runs scored by Kohli?');

    const saveCall = mocks.query.mock.calls.find(([sql]) =>
      sql.includes('INSERT INTO ask_match_context')
    );
    expect(saveCall).toBeDefined();
    expect(saveCall[0]).toContain('expires_at');
    expect(saveCall[1][3]).toContain('"player":"Kohli"');
    expect(saveCall[1]).not.toContain('Runs scored by Kohli?');
  });

  it('applies the persistent per-user limit before reading ball data', async () => {
    setupDatabase({ requestCount: 6 });

    await expect(ask('What is the current score?')).rejects.toMatchObject({
      status: 429,
      message: 'Too many questions. Please wait before asking again.',
    });
    expect(mocks.query.mock.calls.some(([sql]) =>
      sql.includes('FROM revealed_balls')
    )).toBe(false);
    expect(mocks.generateAIResponse).not.toHaveBeenCalled();
  });

  it('returns 404 for an unknown match', async () => {
    setupDatabase({ matchExists: false });

    await expect(ask('What is the current score?')).rejects.toBeInstanceOf(
      AskMatchError
    );
  });
});
