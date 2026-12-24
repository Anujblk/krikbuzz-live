
import { GoogleGenAI } from '@google/genai';
import dotenv from 'dotenv';

dotenv.config();

const apiKey = process.env.GEMINI_API_KEY;

if (!apiKey) {
  console.warn('Gemini API key not configured. Using fallback responses.');
}

const ai = apiKey
  ? new GoogleGenAI({ apiKey })
  : null;

const MODEL = 'gemini-3.5-flash-lite';

// Reusable Gemini generation function
export const generateAIResponse = async (prompt) => {
  if (!ai) {
    return null;
  }

  try {
    const response = await ai.models.generateContent({
      model: MODEL,
      contents: prompt,
      config: {
        temperature: 0.3,
        maxOutputTokens: 120,
      },
    });

    return response.text?.trim() || null;
  } catch (error) {
    console.error('Gemini API error:', error.message);
    return null;
  }
};
