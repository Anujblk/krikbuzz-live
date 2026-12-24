import { beforeEach, describe, expect, it, vi } from 'vitest';
import jwt from 'jsonwebtoken';
import {
  authenticateToken,
  authorizeAdmin,
} from './auth.middleware.js';

const JWT_TEST_SECRET = 'middleware-test-secret';

function createResponse() {
  const response = {
    status: vi.fn(),
    json: vi.fn(),
  };
  response.status.mockReturnValue(response);
  response.json.mockReturnValue(response);
  return response;
}

describe('authentication middleware', () => {
  beforeEach(() => {
    process.env.JWT_SECRET = JWT_TEST_SECRET;
  });

  it('accepts a valid bearer token and attaches the signed user claims', () => {
    const token = jwt.sign(
      { userId: 'fan-1', role: 'fan' },
      JWT_TEST_SECRET,
      { expiresIn: '1h' }
    );
    const req = { headers: { authorization: `Bearer ${token}` } };
    const res = createResponse();
    const next = vi.fn();

    authenticateToken(req, res, next);

    expect(req.user).toEqual({ id: 'fan-1', role: 'fan' });
    expect(next).toHaveBeenCalledOnce();
    expect(res.status).not.toHaveBeenCalled();
  });

  it.each([
    ['missing', undefined],
    ['invalid', 'Bearer not-a-token'],
    [
      'expired',
      `Bearer ${jwt.sign(
        {
          userId: 'fan-1',
          role: 'fan',
          exp: Math.floor(Date.now() / 1000) - 1,
        },
        JWT_TEST_SECRET
      )}`,
    ],
  ])('rejects a %s token', (_case, authorization) => {
    const req = { headers: { authorization } };
    const res = createResponse();
    const next = vi.fn();

    authenticateToken(req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it('enforces the admin role on the server', () => {
    const res = createResponse();
    const next = vi.fn();

    authorizeAdmin({ user: { role: 'fan' } }, res, next);
    expect(res.status).toHaveBeenCalledWith(403);
    expect(next).not.toHaveBeenCalled();

    authorizeAdmin({ user: { role: 'admin' } }, res, next);
    expect(next).toHaveBeenCalledOnce();
  });
});
