import { z } from 'zod';
import {
  answerMatchQuestion,
  AskMatchError,
} from '../services/askMatch.service.js';

const questionSchema = z.object({
  question: z.string().trim().min(3).max(300),
});

export const askMatch = async (req, res) => {
  const validation = questionSchema.safeParse(req.body);

  if (!validation.success) {
    return res.status(400).json({
      error: 'Please provide a valid question between 3 and 300 characters.',
    });
  }

  try {
    if (!req.user?.id) {
      return res.status(401).json({
        error: 'Authentication is required to ask a question.',
      });
    }

    const result = await answerMatchQuestion({
      userId: req.user.id,
      matchId: req.params.id,
      question: validation.data.question,
    });

    return res.json({ answer: result.answer });
  } catch (error) {
    if (error instanceof AskMatchError) {
      return res.status(error.status).json({ error: error.message });
    }

    console.error('Ask the Match error:', error.message);
    return res.status(500).json({
      error: 'Unable to answer the question right now.',
    });
  }
};
