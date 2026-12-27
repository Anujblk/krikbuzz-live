import { beforeEach, describe, expect, it, vi } from 'vitest';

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

describe('Ask the Match controller', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('keeps the existing answer response contract and ignores client sequence fields', async () => {
    mocks.answerMatchQuestion.mockResolvedValue({
      answer: 'Current score in innings 1: 117/3 (15.0 overs).',
    });
    const response = createResponse();

    await askMatch(
      {
        params: { id: 'demo' },
        user: { id: 'fan-1' },
        body: { question: 'What is the current score?', seq: 300 },
      },
      response
    );

    expect(mocks.answerMatchQuestion).toHaveBeenCalledWith({
      userId: 'fan-1',
      matchId: 'demo',
      question: 'What is the current score?',
    });
    expect(response.json).toHaveBeenCalledWith({
      answer: 'Current score in innings 1: 117/3 (15.0 overs).',
    });
  });

  it('rejects invalid questions before calling the service', async () => {
    const response = createResponse();

    await askMatch(
      {
        params: { id: 'demo' },
        user: { id: 'fan-1' },
        body: { question: 'no' },
      },
      response
    );

    expect(response.status).toHaveBeenCalledWith(400);
    expect(mocks.answerMatchQuestion).not.toHaveBeenCalled();
  });

  it('returns service errors without exposing database failures', async () => {
    mocks.answerMatchQuestion.mockRejectedValue(
      new Error('database connection details')
    );
    const response = createResponse();

    await askMatch(
      {
        params: { id: 'demo' },
        user: { id: 'fan-1' },
        body: { question: 'Who is the top scorer?' },
      },
      response
    );

    expect(response.status).toHaveBeenCalledWith(500);
    expect(response.json).toHaveBeenCalledWith({
      error: 'Unable to answer the question right now.',
    });
  });
});
