export const API_BASE_URL =
  import.meta.env.VITE_API_URL || '/api';

export async function getMatches() {
  const response = await fetch(`${API_BASE_URL}/matches`);
  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.error || 'Unable to fetch matches');
  }

  return data;
}

export async function getMatchBalls(matchId, since = 0) {
  const response = await fetch(
    `${API_BASE_URL}/matches/${matchId}/balls?since=${since}`
  );
  const data = await response.json();

  if (!response.ok) {
    throw new Error(
      data.message || data.error || 'Unable to fetch match balls'
    );
  }

  return data;
}

export async function loginUser(email, password) {
  const response = await fetch(`${API_BASE_URL}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });

  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.error || 'Login failed');
  }

  return data;
}

export async function registerUser(name, email, password) {
  const response = await fetch(`${API_BASE_URL}/auth/signup`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, email, password }),
  });

  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.error || 'Registration failed');
  }

  return data;
}

export async function submitPrediction(matchId, token, innings, over, bucket) {
  const response = await fetch(
    `${API_BASE_URL}/matches/${matchId}/predictions`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ innings, over, bucket }),
    }
  );

  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.error || 'Unable to submit prediction');
  }

  return data;
}

export async function getLeaderboard(matchId) {
  const response = await fetch(
    `${API_BASE_URL}/matches/${matchId}/leaderboard`
  );

  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.error || 'Unable to fetch leaderboard');
  }

  return data;
}

export async function sendChatMessage(matchId, token, text) {
  const response = await fetch(
    `${API_BASE_URL}/matches/${matchId}/chat`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ text }),
    }
  );

  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.error || 'Unable to send message');
  }

  return data.chat;
}

export async function askMatchQuestion(matchId, token, question) {
  const response = await fetch(
    `${API_BASE_URL}/matches/${matchId}/ask`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ question }),
    }
  );

  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.error || 'Unable to get an answer');
  }

  if (typeof data.answer !== 'string' || !data.answer.trim()) {
    throw new Error('The assistant returned an invalid answer.');
  }

  return data.answer;
}
