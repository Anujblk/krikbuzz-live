import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  query: vi.fn(),
  connect: vi.fn(),
  clientQuery: vi.fn(),
  release: vi.fn(),
  broadcast: vi.fn(),
  moderate: vi.fn(),
}));

vi.mock('../config/database.js', () => ({
  pool: {
    query: mocks.query,
    connect: mocks.connect,
  },
}));

vi.mock('../services/websocket.js', () => ({
  broadcastChat: mocks.broadcast,
}));

vi.mock('../services/gemini.service.js', () => ({
  moderateChatMessage: mocks.moderate,
}));

const { sendChatMessage } = await import('./chat.controller.js');

function createResponse() {
  const response = {
    status: vi.fn(),
    json: vi.fn(),
  };
  response.status.mockReturnValue(response);
  response.json.mockReturnValue(response);
  return response;
}

function mockDatabase({ recentMessages = 0 } = {}) {
  mocks.query.mockImplementation(async (sql) => {
    if (sql.includes('SELECT id FROM matches')) {
      return { rowCount: 1, rows: [{ id: 'demo' }] };
    }
    if (sql.includes('COUNT(*)::int AS recent_messages')) {
      return { rowCount: 1, rows: [{ recent_messages: recentMessages }] };
    }
    throw new Error(`Unexpected pool query: ${sql}`);
  });

  mocks.clientQuery.mockImplementation(async (sql) => {
    if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') {
      return { rowCount: 0, rows: [] };
    }
    if (sql.includes('SELECT name FROM users')) {
      return { rowCount: 1, rows: [{ name: 'Fan One' }] };
    }
    if (sql.includes('COUNT(*)::int AS recent_messages')) {
      return { rowCount: 1, rows: [{ recent_messages: recentMessages }] };
    }
    if (sql.includes('INSERT INTO chat_messages')) {
      return {
        rowCount: 1,
        rows: [{
          id: 'message-1',
          match_id: 'demo',
          user_id: 'fan-1',
          text: 'Great shot!',
          created_at: '2026-01-01T00:00:00Z',
        }],
      };
    }
    throw new Error(`Unexpected client query: ${sql}`);
  });

  mocks.connect.mockResolvedValue({
    query: mocks.clientQuery,
    release: mocks.release,
  });
}

describe('chat moderation and rate limiting', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('persists and broadcasts an approved message', async () => {
    mockDatabase();
    mocks.moderate.mockResolvedValue(false);
    const req = {
      params: { id: 'demo' },
      body: { text: 'Great shot!' },
      user: { id: 'fan-1' },
    };
    const res = createResponse();

    await sendChatMessage(req, res);

    expect(res.status).toHaveBeenCalledWith(201);
    expect(mocks.clientQuery).toHaveBeenCalledWith('COMMIT');
    expect(mocks.broadcast).toHaveBeenCalledWith(
      'demo',
      expect.objectContaining({ user_name: 'Fan One' })
    );
    expect(mocks.release).toHaveBeenCalledOnce();
  });

  it('rejects abusive messages and fails closed when moderation is unavailable', async () => {
    mockDatabase();
    const req = {
      params: { id: 'demo' },
      body: { text: 'A message for moderation' },
      user: { id: 'fan-1' },
    };
    const abusiveResponse = createResponse();
    mocks.moderate.mockResolvedValueOnce(true);

    await sendChatMessage(req, abusiveResponse);

    expect(abusiveResponse.status).toHaveBeenCalledWith(422);
    expect(mocks.connect).not.toHaveBeenCalled();

    const unavailableResponse = createResponse();
    mocks.moderate.mockResolvedValueOnce(null);

    await sendChatMessage(req, unavailableResponse);

    expect(unavailableResponse.status).toHaveBeenCalledWith(503);
    expect(mocks.connect).not.toHaveBeenCalled();
  });

  it('returns 429 when five messages already exist in the ten-second window', async () => {
    mockDatabase({ recentMessages: 5 });
    const req = {
      params: { id: 'demo' },
      body: { text: 'Another message' },
      user: { id: 'fan-1' },
    };
    const res = createResponse();

    await sendChatMessage(req, res);

    expect(res.status).toHaveBeenCalledWith(429);
    expect(mocks.moderate).not.toHaveBeenCalled();
    expect(mocks.connect).not.toHaveBeenCalled();
  });
});
