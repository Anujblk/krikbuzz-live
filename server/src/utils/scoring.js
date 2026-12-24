
/**
 * Krikbuzz Live - Cricket Scoring Engine
 *
 * Calculates match score from ball-by-ball records.
 */

// Check whether a delivery is legal
export const isLegalDelivery = (ball) => {
  const extraType = String(ball.extra || '')
    .trim()
    .toLowerCase()
    .replace(/_/g, '-');

  // Wides and no-balls are not legal deliveries
  return extraType !== 'wide' && extraType !== 'no-ball';
};

// Calculate total runs
export const calculateTotalRuns = (balls) => {
  return balls.reduce((total, ball) => {
    return total + Number(ball.runs || 0);
  }, 0);
};

// Calculate total wickets
export const calculateWickets = (balls) => {
  return balls.filter((ball) => ball.wicket === true).length;
};

// Calculate legal deliveries
export const calculateLegalBalls = (balls) => {
  return balls.filter(isLegalDelivery).length;
};

// Convert legal deliveries into cricket overs
export const calculateOvers = (balls) => {
  const legalBalls = calculateLegalBalls(balls);

  const completedOvers = Math.floor(legalBalls / 6);
  const remainingBalls = legalBalls % 6;

  return `${completedOvers}.${remainingBalls}`;
};

// Calculate run rate
export const calculateRunRate = (balls) => {
  const totalRuns = calculateTotalRuns(balls);
  const legalBalls = calculateLegalBalls(balls);

  if (legalBalls === 0) {
    return 0;
  }

  const runRate = (totalRuns * 6) / legalBalls;

  return Number(runRate.toFixed(2));
};

// Generate complete innings score
export const calculateScore = (balls) => {
  const totalRuns = calculateTotalRuns(balls);
  const wickets = calculateWickets(balls);
  const legalBalls = calculateLegalBalls(balls);

  return {
    runs: totalRuns,
    wickets,
    overs: calculateOvers(balls),
    legalBalls,
    runRate: calculateRunRate(balls),
  };
};
