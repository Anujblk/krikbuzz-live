import { beforeEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';

const mocks = vi.hoisted(() => ({
  answerMatchQuestion: vi.fn(),
}));

vi.mock('../services/askMatch.service.js', () => ({
  answerMatchQuestion: mocks.answerMatchQuestion,
  AskMatchError: class AskMatchError extends Error {
    constructor(status, message) {
      super(message);
      this.status = status;
    }
  },
}));

const { default: askRoutes } = await import('./ask.routes.js');

const JWT_TEST_SECRET = 'ask-route-contract-test-secret';
const app = express();
app.use(express.json());
app.use('/api/matches/:id', askRoutes);

describe('authenticated Ask the Match API', () => {
  beforeEach(() => {
    process.env.JWT_SECRET = JWT_TEST_SECRET;
    vi.clearAllMocks();
  });

  it('requires authentication', async () => {
    await request(app)
      .post('/api/matches/demo/ask')
      .send({ question: 'What is the current score?' })
      .expect(401);

    expect(mocks.answerMatchQuestion).not.toHaveBeenCalled();
  });

  it('preserves the answer shape and never accepts a client reveal boundary', async () => {
    mocks.answerMatchQuestion.mockResolvedValue({
      answer: 'Current score in innings 1: 117/3 (15.0 overs).',
    });
    const token = jwt.sign(
      { userId: 'fan-1', role: 'fan' },
      JWT_TEST_SECRET
    );

    const response = await request(app)
      .post('/api/matches/demo/ask')
      .set('Authorization', `Bearer ${token}`)
      .send({
        question: 'What is the current score?',
        latestSeq: 300,
        cycle: 9,
        innings: 2,
      })
      .expect(200);

    expect(response.body).toEqual({
      answer: 'Current score in innings 1: 117/3 (15.0 overs).',
    });
    expect(mocks.answerMatchQuestion).toHaveBeenCalledWith({
      userId: 'fan-1',
      matchId: 'demo',
      question: 'What is the current score?',
    });
  });
});
