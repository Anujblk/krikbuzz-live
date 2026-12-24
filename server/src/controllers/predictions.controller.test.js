import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  connect: vi.fn(),
  query: vi.fn(),
  release: vi.fn(),
}));

vi.mock('../config/database.js', () => ({
  pool: {
    connect: mocks.connect,
  },
}));

const { submitPrediction } = await import('./predictions.controller.js');

function createResponse() {
  const response = {
    status: vi.fn(),
    json: vi.fn(),
  };
  response.status.mockReturnValue(response);
  response.json.mockReturnValue(response);
  return response;
}

function mockPredictionQueries({ latestOver = null, legalBalls = 0 } = {}) {
  mocks.query.mockImplementation(async (sql) => {
    if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
      return { rowCount: 0, rows: [] };
    }

    if (sql.includes('SELECT id, status')) {
      return { rowCount: 1, rows: [{ id: 'demo', status: 'live' }] };
    }

    if (sql.includes('COALESCE(MAX(cycle)')) {
      return { rowCount: 1, rows: [{ current_cycle: 1 }] };
    }

    if (sql.includes('SELECT innings, "over"')) {
      return latestOver === null
        ? { rowCount: 0, rows: [] }
        : {
            rowCount: 1,
            rows: [{ innings: 1, over: latestOver }],
          };
    }

    if (sql.includes('COUNT(*) FILTER')) {
      return { rowCount: 1, rows: [{ legal_balls: legalBalls }] };
    }

    if (sql.includes('INSERT INTO predictions')) {
      return {
        rowCount: 1,
        rows: [{ id: 'prediction-1', over: 2 }],
      };
    }

    throw new Error(`Unexpected query: ${sql}`);
  });

  mocks.connect.mockResolvedValue({
    query: mocks.query,
    release: mocks.release,
  });
}

describe('prediction submission', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('locks the current over after an illegal delivery starts it', async () => {
    mockPredictionQueries({ latestOver: 0, legalBalls: 0 });
    const req = {
      params: { id: 'demo' },
      body: { innings: 1, over: 1, bucket: '0-5' },
      user: { id: 'fan-1' },
    };
    const res = createResponse();

    await submitPrediction(req, res);

    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith({
      error: 'Predictions are currently open only for over 2.',
    });
    expect(mocks.query).toHaveBeenCalledWith('ROLLBACK');
    expect(mocks.query.mock.calls.some(([sql]) => sql.includes('FOR UPDATE')))
      .toBe(true);
    expect(
      mocks.query.mock.calls.some(([sql]) => sql.includes('INSERT INTO predictions'))
    ).toBe(false);
    expect(mocks.release).toHaveBeenCalledOnce();
  });

  it('allows a prediction for the next over after the previous over ends', async () => {
    mockPredictionQueries({ latestOver: 0, legalBalls: 6 });
    const req = {
      params: { id: 'demo' },
      body: { innings: 1, over: 2, bucket: '6-10' },
      user: { id: 'fan-1' },
    };
    const res = createResponse();

    await submitPrediction(req, res);

    expect(res.status).toHaveBeenCalledWith(201);
    expect(mocks.query).toHaveBeenCalledWith('COMMIT');
    expect(mocks.release).toHaveBeenCalledOnce();
  });
});
