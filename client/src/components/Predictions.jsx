import { useState } from 'react';
import { submitPrediction } from '../services/matchApi.js';

export default function Predictions({
  match,
  token,
  user,
  currentInnings,
  nextOver,
}) {
  const [bucket, setBucket] = useState('');
  const [predictionMessage, setPredictionMessage] = useState('');
  const [predictionError, setPredictionError] = useState('');
  const [predictionLoading, setPredictionLoading] = useState(false);

  async function handlePrediction(event) {
    event.preventDefault();

    setPredictionMessage('');
    setPredictionError('');

    if (!token || !user) {
      setPredictionError('Please log in first.');
      return;
    }

    if (!bucket) {
      setPredictionError('Please select a prediction option.');
      return;
    }

    setPredictionLoading(true);

    try {
      await submitPrediction(
        match.id,
        token,
        Number(currentInnings),
        nextOver,
        bucket
      );

      setPredictionMessage(
        `Prediction submitted successfully for over ${nextOver}!`
      );

      setBucket('');
    } catch (err) {
      setPredictionError(err.message || 'Unable to submit prediction');
    } finally {
      setPredictionLoading(false);
    }
  }

  return (
    <section className="feed-card">
      <h2>Over Predictions</h2>

      <p>
        Predict the total runs for upcoming over{' '}
        <strong>{nextOver}</strong>.
      </p>

      {!user && <p>Please log in to submit your prediction.</p>}

      <form onSubmit={handlePrediction}>
        <div className="prediction-options">
          {['0-5', '6-10', '11+'].map((option) => (
            <button
              key={option}
              type="button"
              className={`prediction-option${bucket === option ? ' selected' : ''}`}
              onClick={() => {
                setBucket(option);
                setPredictionMessage('');
                setPredictionError('');
              }}
              disabled={!user || predictionLoading}
              aria-pressed={bucket === option}
            >
              {option} Runs
            </button>
          ))}
        </div>

        {bucket && (
          <p>
            Selected prediction: <strong>{bucket} Runs</strong>
          </p>
        )}

        <button
          className="prediction-submit"
          type="submit"
          disabled={!user || !bucket || predictionLoading}
        >
          {predictionLoading ? 'Submitting...' : 'Submit Prediction'}
        </button>
      </form>

      {predictionMessage && (
        <p className="success" role="status">{predictionMessage}</p>
      )}

      {predictionError && (
        <p className="error" role="alert">{predictionError}</p>
      )}
    </section>
  );
}
