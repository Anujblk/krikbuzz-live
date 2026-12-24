import { beforeEach, describe, expect, it, vi } from 'vitest';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';

const mocks = vi.hoisted(() => ({
  query: vi.fn(),
}));

vi.mock('../config/database.js', () => ({
  pool: {
    query: mocks.query,
  },
}));

const { signup, login } = await import('./auth.controller.js');

const JWT_TEST_SECRET = 'auth-controller-test-secret';

function createResponse() {
  const response = {
    status: vi.fn(),
    json: vi.fn(),
  };
  response.status.mockReturnValue(response);
  response.json.mockReturnValue(response);
  return response;
}

describe('authentication controllers', () => {
  beforeEach(() => {
    process.env.JWT_SECRET = JWT_TEST_SECRET;
    vi.clearAllMocks();
  });

  it('hashes passwords and creates a fan account with a valid JWT', async () => {
    const password = 'strong-password-123';
    const user = {
      id: 'user-1',
      email: 'fan@example.com',
      name: 'Fan One',
      role: 'fan',
    };
    mocks.query.mockResolvedValue({ rowCount: 1, rows: [user] });
    const req = {
      body: {
        name: ' Fan One ',
        email: ' FAN@example.com ',
        password,
        role: 'admin',
      },
    };
    const res = createResponse();

    await signup(req, res);

    expect(res.status).toHaveBeenCalledWith(201);
    const [, passwordHash] = mocks.query.mock.calls[0][1];
    expect(passwordHash).not.toBe(password);
    expect(await bcrypt.compare(password, passwordHash)).toBe(true);

    const response = res.json.mock.calls[0][0];
    expect(Object.keys(response).sort()).toEqual(['token', 'user']);
    expect(response.user.role).toBe('fan');
    expect(jwt.verify(response.token, JWT_TEST_SECRET)).toMatchObject({
      userId: 'user-1',
      role: 'fan',
    });
    expect(mocks.query.mock.calls[0][1][0]).toBe('fan@example.com');
  });

  it('returns a conflict for duplicate signups', async () => {
    const duplicateError = new Error('duplicate key');
    duplicateError.code = '23505';
    mocks.query.mockRejectedValue(duplicateError);
    const req = {
      body: {
        name: 'Fan One',
        email: 'fan@example.com',
        password: 'strong-password-123',
      },
    };
    const res = createResponse();

    await signup(req, res);

    expect(res.status).toHaveBeenCalledWith(409);
  });

  it('authenticates valid passwords and rejects invalid credentials', async () => {
    const password = 'strong-password-123';
    const passwordHash = await bcrypt.hash(password, 4);
    mocks.query.mockResolvedValue({
      rowCount: 1,
      rows: [{
        id: 'user-1',
        email: 'fan@example.com',
        name: 'Fan One',
        role: 'fan',
        password_hash: passwordHash,
      }],
    });
    const validResponse = createResponse();

    await login(
      { body: { email: ' FAN@example.com ', password } },
      validResponse
    );

    expect(validResponse.status).toHaveBeenCalledWith(200);
    expect(Object.keys(validResponse.json.mock.calls[0][0]).sort())
      .toEqual(['token', 'user']);
    expect(jwt.verify(
      validResponse.json.mock.calls[0][0].token,
      JWT_TEST_SECRET
    )).toMatchObject({ userId: 'user-1', role: 'fan' });

    const invalidResponse = createResponse();
    await login(
      { body: { email: 'fan@example.com', password: 'incorrect' } },
      invalidResponse
    );

    expect(invalidResponse.status).toHaveBeenCalledWith(401);
  });
});
