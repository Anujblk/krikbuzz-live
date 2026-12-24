import { beforeEach, describe, expect, it, vi } from 'vitest';
import jwt from 'jsonwebtoken';
import request from 'supertest';

const mocks = vi.hoisted(() => ({
  query: vi.fn(),
  startSimulator: vi.fn(),
}));

vi.mock('./config/database.js', () => ({
  pool: {
    query: mocks.query,
  },
}));

vi.mock('./services/matchSimulator.js', () => ({
  startMatchSimulator: mocks.startSimulator,
}));

const { default: app } = await import('./app.js');

const JWT_TEST_SECRET = 'app-contract-test-secret';

describe('official HTTP API contract', () => {
  beforeEach(() => {
    process.env.JWT_SECRET = JWT_TEST_SECRET;
    vi.clearAllMocks();
  });

  it('returns only the documented health status', async () => {
    const response = await request(app)
      .get('/api/health')
      .expect(200);

    expect(response.body).toEqual({ status: 'ok' });
  });

  it('returns all balls after since in the documented response shape', async () => {
    const ball = {
      match_id: 'demo',
      seq: '3',
      cycle: 1,
      innings: 1,
      over: 0,
      ball: 3,
      runs: 4,
      extra: null,
      wicket: false,
      wicket_type: null,
      striker: 'Batter',
      bowler: 'Bowler',
      commentary: null,
      created_at: '2026-01-01T00:00:00Z',
    };
    mocks.query
      .mockResolvedValueOnce({ rowCount: 1, rows: [{ id: 'demo' }] })
      .mockResolvedValueOnce({ rowCount: 1, rows: [ball] });

    const response = await request(app)
      .get('/api/matches/demo/balls?since=2')
      .expect(200);

    expect(response.body).toEqual({ balls: [ball] });
    expect(mocks.query.mock.calls[1][0]).toContain('ORDER BY seq ASC');
    expect(mocks.query.mock.calls[1][1]).toEqual(['demo', '2']);
    expect(mocks.query.mock.calls[1][0]).not.toMatch(/\bLIMIT\b/i);
  });

  it('rejects fan simulator control and permits the admin-only start route', async () => {
    mocks.startSimulator.mockResolvedValue(undefined);
    const fanToken = jwt.sign(
      { userId: 'fan-1', role: 'fan' },
      JWT_TEST_SECRET
    );
    const adminToken = jwt.sign(
      { userId: 'admin-1', role: 'admin' },
      JWT_TEST_SECRET
    );

    await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${fanToken}`)
      .expect(403);
    expect(mocks.startSimulator).not.toHaveBeenCalled();

    const response = await request(app)
      .post('/api/matches/demo/simulate')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    expect(response.body.matchId).toBe('demo');
    expect(mocks.startSimulator).toHaveBeenCalledOnce();
  });
});
