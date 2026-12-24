
const API_BASE_URL = 'http://localhost:5001/api';

// Common API response handler
async function handleResponse(response) {
  const data = await response.json();

  if (!response.ok) {
    throw new Error(
      data.message || data.error || 'Something went wrong'
    );
  }

  return data;
}

// 1. Fetch all matches
export async function getMatches() {
  const response = await fetch(`${API_BASE_URL}/matches`);
  return handleResponse(response);
}

// 2. Fetch historical ball-by-ball data
export async function getMatchBalls(matchId, since = 0) {
  const response = await fetch(
    `${API_BASE_URL}/matches/${matchId}/balls?since=${since}`
  );

  return handleResponse(response);
}

// 3. User login
export async function loginUser(email, password) {
  const response = await fetch(`${API_BASE_URL}/auth/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ email, password }),
  });

  return handleResponse(response);
}

// 4. Submit an over prediction
export async function submitPrediction(
  matchId,
  token,
  innings,
  over,
  bucket
) {
  const response = await fetch(
    `${API_BASE_URL}/matches/${matchId}/predictions`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        innings,
        over,
        bucket,
      }),
    }
  );

  return handleResponse(response);
}

// 5. Fetch leaderboard
export async function getLeaderboard(matchId) {
  const response = await fetch(
    `${API_BASE_URL}/matches/${matchId}/leaderboard`
  );

  return handleResponse(response);
}
