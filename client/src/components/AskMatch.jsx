import { useEffect, useRef, useState } from 'react';
import { askMatchQuestion } from '../services/matchApi.js';

export default function AskMatch({ matchId, token, user }) {
  const [question, setQuestion] = useState('');
  const [askMessages, setAskMessages] = useState([]);
  const [askError, setAskError] = useState('');
  const [askLoading, setAskLoading] = useState(false);
  const askSubmissionRef = useRef(false);
  const askRequestIdRef = useRef(0);

  useEffect(() => {
    askRequestIdRef.current += 1;
    askSubmissionRef.current = false;
  }, [matchId, user?.id]);

  async function handleAskQuestion(event) {
    event.preventDefault();

    setAskError('');

    if (!token || !user) {
      setAskError('Please log in to ask a question.');
      return;
    }

    const cleanQuestion = question.trim();

    if (cleanQuestion.length < 3 || cleanQuestion.length > 300) {
      setAskError('Question must contain between 3 and 300 characters.');
      return;
    }

    if (askSubmissionRef.current) return;
    askSubmissionRef.current = true;
    const requestId = ++askRequestIdRef.current;
    setAskLoading(true);

    try {
      const result = await askMatchQuestion(
        matchId,
        token,
        cleanQuestion
      );

      if (askRequestIdRef.current === requestId) {
        setAskMessages((previous) =>
          [...previous, { question: cleanQuestion, answer: result }].slice(-20)
        );
        setQuestion('');
      }
    } catch (err) {
      if (askRequestIdRef.current === requestId) {
        setAskError(err.message || 'Unable to get an answer');
      }
    } finally {
      if (askRequestIdRef.current === requestId) {
        askSubmissionRef.current = false;
        setAskLoading(false);
      }
    }
  }

  return (
    <section className="feed-card">
      <h2>Ask the Match</h2>

      <p>
        Ask AI about live match statistics and get answers based on
        actual match data.
      </p>

      {!user && <p>Please log in to ask a question.</p>}

      <form onSubmit={handleAskQuestion}>
        <label className="visually-hidden" htmlFor="ask-question">
          Ask a question about this match
        </label>
        <textarea
          id="ask-question"
          value={question}
          onChange={(event) => {
            setQuestion(event.target.value);
            setAskError('');
          }}
          placeholder="Example: Who is the top scorer?"
          maxLength={300}
          rows={3}
          disabled={!user || askLoading}
        />

        <small>{question.length}/300 characters</small>

        <button
          type="submit"
          disabled={!user || askLoading || question.trim().length < 3}
        >
          {askLoading ? 'Thinking...' : 'Ask Question'}
        </button>
      </form>

      {askError && <p className="error" role="alert">{askError}</p>}

      {askMessages.length > 0 && (
        <div className="ask-conversation" aria-label="Conversation history">
          {askMessages.map((message, index) => (
            <div className="ask-turn" key={`${index}-${message.question}`}>
              <p className="ask-question">
                <strong>You asked:</strong> {message.question}
              </p>
              <div className="ai-answer" role="status" aria-live="polite">
                <strong>AI Match Assistant</strong>
                <p>{message.answer}</p>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="suggested-questions">
        <p>Try asking:</p>

        {[
          'What is the current score?',
          'Who is the top scorer?',
          'What is the current run rate?',
          'How many wickets has the bowler taken?',
        ].map((suggestion) => (
          <button
            key={suggestion}
            type="button"
            className="suggestion-button"
            disabled={!user || askLoading}
            onClick={() => {
              setQuestion(suggestion);
              setAskError('');
            }}
          >
            {suggestion}
          </button>
        ))}
      </div>
    </section>
  );
}
