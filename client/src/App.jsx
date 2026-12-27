
import { useEffect, useRef, useState } from 'react';
import './App.css';

const API_BASE_URL =
  import.meta.env.VITE_API_URL || '/api';

const WS_PROTOCOL =
  window.location.protocol === 'https:' ? 'wss:' : 'ws:';

const WS_URL =
  import.meta.env.VITE_WS_URL ||
  `${WS_PROTOCOL}//${window.location.host}/ws`;

// ==========================================
// API HELPERS
// ==========================================

async function getMatches() {
  const response = await fetch(`${API_BASE_URL}/matches`);
  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.error || 'Unable to fetch matches');
  }

  return data;
}

async function getMatchBalls(matchId, since = 0) {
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

async function loginUser(email, password) {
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

async function registerUser(name, email, password) {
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

async function submitPrediction(matchId, token, innings, over, bucket) {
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

async function getLeaderboard(matchId) {
  const response = await fetch(
    `${API_BASE_URL}/matches/${matchId}/leaderboard`
  );

  const data = await response.json();

  if (!response.ok) {
    throw new Error(data.error || 'Unable to fetch leaderboard');
  }

  return data;
}

async function sendChatMessage(matchId, token, text) {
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

async function askMatchQuestion(matchId, token, question) {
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

// ==========================================
// MAIN APP
// ==========================================

function App() {
  const [match, setMatch] = useState(null);
  const [balls, setBalls] = useState([]);
  const [commentary, setCommentary] = useState({});
  const [connection, setConnection] = useState('Connecting...');
  const [error, setError] = useState('');

  // Authentication
  const [authMode, setAuthMode] = useState('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [token, setToken] = useState('');
  const [user, setUser] = useState(null);
  const [authError, setAuthError] = useState('');
  const [authSuccess, setAuthSuccess] = useState('');
  const [authLoading, setAuthLoading] = useState(false);

  // Password visibility
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  // Predictions
  const [bucket, setBucket] = useState('');
  const [predictionMessage, setPredictionMessage] = useState('');
  const [predictionError, setPredictionError] = useState('');
  const [predictionLoading, setPredictionLoading] = useState(false);

  // Leaderboard
  const [leaderboard, setLeaderboard] = useState([]);
  const [leaderboardLoading, setLeaderboardLoading] = useState(true);
  const [leaderboardError, setLeaderboardError] = useState('');

  // Fan Chat
  const [chatMessages, setChatMessages] = useState([]);
  const [chatText, setChatText] = useState('');
  const [chatError, setChatError] = useState('');
  const [chatLoading, setChatLoading] = useState(false);

  // Ask the Match
  const [question, setQuestion] = useState('');
  const [askMessages, setAskMessages] = useState([]);
  const [askError, setAskError] = useState('');
  const [askLoading, setAskLoading] = useState(false);

  const lastSeqRef = useRef(0);
  const commentaryListRef = useRef(null);
  const askSubmissionRef = useRef(false);
  const askRequestIdRef = useRef(0);
  const matchId = match?.id;

  useEffect(() => {
    askRequestIdRef.current += 1;
    askSubmissionRef.current = false;
  }, [matchId, user?.id]);

  // ==========================================
  // LOAD MATCH INFORMATION
  // ==========================================

  useEffect(() => {
    let cancelled = false;

    async function loadMatch() {
      try {
        const data = await getMatches();

        if (!data.matches?.length) {
          throw new Error('No matches available');
        }

        const selectedMatch =
          data.matches.find((item) => item.id === 'demo') ||
          data.matches[0];

        if (cancelled) return;

        setMatch(selectedMatch);

        const ballData = await getMatchBalls(selectedMatch.id, 0);

        if (cancelled) return;

        if (!Array.isArray(ballData.balls)) {
          throw new Error('Invalid match history response');
        }

        const historicalBalls = ballData.balls;
        const historicalLastSeq = historicalBalls.reduce(
          (max, ball) => Math.max(max, Number(ball.seq)),
          0
        );
        lastSeqRef.current = Math.max(
          lastSeqRef.current,
          historicalLastSeq
        );

        setBalls((previous) => {
          const merged = new Map(
            previous.map((ball) => [Number(ball.seq), ball])
          );

          for (const ball of historicalBalls) {
            const seq = Number(ball.seq);
            const existing = merged.get(seq);
            merged.set(seq, {
              ...existing,
              ...ball,
              commentary: ball.commentary ?? existing?.commentary,
            });
          }

          return [...merged.values()].sort(
            (left, right) => Number(left.seq) - Number(right.seq)
          );
        });
        setCommentary((previous) => ({
          ...previous,
          ...Object.fromEntries(
            historicalBalls
              .filter((ball) => ball.commentary)
              .map((ball) => [Number(ball.seq), ball.commentary])
          ),
        }));
        setError('');
      } catch (err) {
        if (!cancelled) {
          setError(err.message || 'Unable to load match');
        }
      }
    }

    loadMatch();

    return () => {
      cancelled = true;
    };
  }, []);

  // ==========================================
  // WEBSOCKET CONNECTION - FIXED
  // ==========================================

  useEffect(() => {
    if (!matchId) return;

    let socket = null;
    let reconnectTimer = null;
    let retryDelay = 1000;
    let stopped = false;

    function connect() {
      if (stopped) return;

      const lastReceivedSeq = Number(lastSeqRef.current) || 0;

      const wsUrl =
        `${WS_URL}?matchId=${encodeURIComponent(matchId)}` +
        `&since=${lastReceivedSeq}`;

      console.log('Connecting WebSocket:', wsUrl);

      socket = new WebSocket(wsUrl);

      socket.onopen = () => {
        if (stopped) {
          socket.close();
          return;
        }

        console.log('WebSocket connected');
        setConnection('Live');
        retryDelay = 1000;
      };

      socket.onmessage = (event) => {
        try {
          const message = JSON.parse(event.data);

          // Live ball
          if (message.type === 'ball') {
            const seq = Number(message.seq);

            if (!Number.isSafeInteger(seq) || seq <= 0) {
              console.warn('Invalid ball sequence:', message.seq);
              return;
            }

            if (seq <= lastSeqRef.current) {
              return;
            }

            setError('');

            // Detect missing deliveries.
            const expectedSeq = lastSeqRef.current + 1;

            if (seq !== expectedSeq) {
              console.warn(
                `Sequence gap detected. Expected ${expectedSeq}, received ${seq}.`
              );

              socket.close(4000, 'Sequence gap; reconnect for replay');
              return;
            }

            // Update sequence before updating React state.
            lastSeqRef.current = seq;

            setBalls((previous) => {
              if (previous.some((ball) => Number(ball.seq) === seq)) {
                return previous;
              }

              return [...previous, message].sort(
                (a, b) => Number(a.seq) - Number(b.seq)
              );
            });

            if (message.commentary) {
              setCommentary((previous) => ({
                ...previous,
                [seq]: message.commentary,
              }));
            }

            console.log('Live ball received:', seq);
            return;
          }

          // AI commentary
          if (message.type === 'commentary') {
            const seq = Number(message.seq);

            if (!Number.isSafeInteger(seq)) return;

            setCommentary((previous) => ({
              ...previous,
              [seq]: message.text,
            }));

            return;
          }

          // Fan chat
          if (message.type === 'chat') {
            setChatMessages((previous) => {
              if (previous.some((item) => item.id === message.id)) {
                return previous;
              }

              return [...previous, message].slice(-100);
            });
          }
        } catch (err) {
          console.error('WebSocket message error:', err);
        }
      };

      socket.onerror = (event) => {
        console.error('WebSocket error:', event);
      };

      socket.onclose = (event) => {
        if (stopped) return;

        console.warn(
          'WebSocket disconnected:',
          event.code,
          event.reason
        );

        setConnection('Reconnecting...');

        reconnectTimer = setTimeout(() => {
          if (!stopped) {
            connect();
          }
        }, retryDelay);

        retryDelay = Math.min(retryDelay * 2, 10000);
      };
    }

    connect();

    return () => {
      stopped = true;

      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
      }

      if (socket) {
        socket.onopen = null;
        socket.onmessage = null;
        socket.onerror = null;
        socket.onclose = null;

        if (
          socket.readyState === WebSocket.OPEN ||
          socket.readyState === WebSocket.CONNECTING
        ) {
          socket.close(1000, 'Component cleanup');
        }
      }
    };
  }, [matchId]);

  // ==========================================
  // LEADERBOARD
  // ==========================================

  useEffect(() => {
    if (!matchId) return;

    let cancelled = false;

    async function loadLeaderboard() {
      try {
        const data = await getLeaderboard(matchId);

        if (!cancelled) {
          setLeaderboard(data.leaderboard || []);
          setLeaderboardError('');
          setLeaderboardLoading(false);
        }
      } catch (err) {
        if (!cancelled) {
          setLeaderboardError(err.message || 'Unable to load leaderboard');
          setLeaderboardLoading(false);
        }
      }
    }

    loadLeaderboard();

    const interval = setInterval(loadLeaderboard, 10000);

    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [matchId]);

  // ==========================================
  // SCOREBOARD CALCULATIONS
  // ==========================================

  const latestBall = [...balls].sort(
    (a, b) => Number(b.seq) - Number(a.seq)
  )[0];
  const latestCommentary = latestBall
    ? commentary[latestBall.seq]
    : null;
  const latestBallIsWicket =
    latestBall?.wicket === true || latestBall?.wicket === 'true';

  const currentCycle = Number(latestBall?.cycle ?? 1);
  const currentInnings = Number(latestBall?.innings ?? 1);

  const currentBalls = latestBall
    ? balls.filter(
        (ball) =>
          Number(ball.cycle) === currentCycle &&
          Number(ball.innings) === currentInnings
      )
    : [];

  const deliveryBreakdown = currentBalls.reduce(
    (counts, ball) => {
      const extra = String(ball.extra || '')
        .toLowerCase()
        .trim()
        .replace(/_/g, '-');

      if (extra === 'wide') {
        counts.wides += 1;
      } else if (extra === 'no-ball') {
        counts.noBalls += 1;
      } else {
        counts.legal += 1;
      }

      counts.total += 1;
      return counts;
    },
    { total: 0, legal: 0, wides: 0, noBalls: 0 }
  );

  const totalRuns = currentBalls.reduce(
    (total, ball) => total + Number(ball.runs || 0),
    0
  );

  const totalWickets = currentBalls.filter(
    (ball) => ball.wicket === true || ball.wicket === 'true'
  ).length;

  const legalBalls = deliveryBreakdown.legal;
  const deliveryWidth = (count) =>
    deliveryBreakdown.total > 0
      ? `${(count / deliveryBreakdown.total) * 100}%`
      : '0%';

  const overs = `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;

  const runRate =
    legalBalls > 0
      ? (totalRuns / (legalBalls / 6)).toFixed(2)
      : '0.00';

  const teams = match?.teams || {};
  const team1 = teams.team1?.name || 'Team 1';
  const team2 = teams.team2?.name || 'Team 2';

  // The demo simulator bats team1 in innings 1 and team2 in innings 2.
  const battingTeam = currentInnings === 1 ? team1 : team2;
  const bowlingTeam = currentInnings === 1 ? team2 : team1;
  const inningsLabel = currentInnings === 1 ? '1ST INNINGS' : '2ND INNINGS';

  const firstInningsRuns = balls
    .filter(
      (ball) =>
        Number(ball.cycle) === currentCycle &&
        Number(ball.innings) === 1
    )
    .reduce((total, ball) => total + Number(ball.runs || 0), 0);

  const target = firstInningsRuns + 1;
  const runsRequired = Math.max(target - totalRuns, 0);
  const ballsRemaining = Math.max(120 - legalBalls, 0);

  const requiredRunRate =
    currentInnings === 2 && ballsRemaining > 0
      ? (runsRequired / (ballsRemaining / 6)).toFixed(2)
      : '—';

  const matchStatus = String(match?.status || 'live').toLowerCase();
  const isChase = currentInnings === 2;

  const completedOvers = Math.floor(legalBalls / 6);
  const currentOverStarted =
    latestBall &&
    Number(latestBall.over) >= completedOvers;
  const nextOver =
    legalBalls % 6 === 0 && !currentOverStarted
      ? completedOvers + 1
      : completedOvers + 2;

  const recentBalls = [...currentBalls]
    .sort((a, b) => Number(b.seq) - Number(a.seq))
    .slice(0, 20);

  useEffect(() => {
    const list = commentaryListRef.current;

    if (list) {
      list.scrollTop = list.scrollHeight;
    }
  }, [
    latestBall?.seq,
    latestCommentary,
  ]);

  // ==========================================
  // LOGIN
  // ==========================================

  async function handleLogin(event) {
    event.preventDefault();

    setAuthError('');
    setAuthSuccess('');
    setAuthLoading(true);

    try {
      const data = await loginUser(email.trim(), password);

      setToken(data.token);
      setUser(data.user);

      setPassword('');
      setConfirmPassword('');
      setShowPassword(false);
      setShowConfirmPassword(false);

      setAuthSuccess('Login successful!');
    } catch (err) {
      setAuthError(err.message || 'Login failed');
    } finally {
      setAuthLoading(false);
    }
  }

  // ==========================================
  // REGISTER
  // ==========================================

  async function handleRegister(event) {
    event.preventDefault();

    setAuthError('');
    setAuthSuccess('');

    if (password !== confirmPassword) {
      setAuthError('Passwords do not match.');
      return;
    }

    if (password.length < 8) {
      setAuthError('Password must contain at least 8 characters.');
      return;
    }

    setAuthLoading(true);

    try {
      const data = await registerUser(
        name.trim(),
        email.trim(),
        password
      );

      setToken(data.token);
      setUser(data.user);

      setName('');
      setEmail('');
      setPassword('');
      setConfirmPassword('');

      setShowPassword(false);
      setShowConfirmPassword(false);

      setAuthSuccess('Account created successfully. You are now logged in!');
      setAuthMode('login');
    } catch (err) {
      setAuthError(err.message || 'Registration failed');
    } finally {
      setAuthLoading(false);
    }
  }

  function changeAuthMode(mode) {
    setAuthMode(mode);
    setAuthError('');
    setAuthSuccess('');
    setPassword('');
    setConfirmPassword('');
    setShowPassword(false);
    setShowConfirmPassword(false);
  }

  function handleLogout() {
    askRequestIdRef.current += 1;
    askSubmissionRef.current = false;

    setToken('');
    setUser(null);

    setBucket('');
    setPredictionMessage('');
    setPredictionError('');

    setChatText('');
    setChatError('');

    setQuestion('');
    setAskMessages([]);
    setAskError('');
    setAskLoading(false);

    setAuthSuccess('');
    setPassword('');
    setConfirmPassword('');
    setShowPassword(false);
    setShowConfirmPassword(false);
  }

  // ==========================================
  // PREDICTIONS
  // ==========================================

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

  // ==========================================
  // FAN CHAT
  // ==========================================

  async function handleSendChat(event) {
    event.preventDefault();

    setChatError('');

    if (!token || !user) {
      setChatError('Please log in to participate in chat.');
      return;
    }

    const text = chatText.trim();

    if (!text) return;

    setChatLoading(true);

    try {
      const savedMessage = await sendChatMessage(
        match.id,
        token,
        text
      );

      setChatMessages((previous) => {
        if (previous.some((item) => item.id === savedMessage.id)) {
          return previous;
        }

        return [...previous, savedMessage].slice(-100);
      });

      setChatText('');
    } catch (err) {
      setChatError(err.message || 'Unable to send chat message');
    } finally {
      setChatLoading(false);
    }
  }

  // ==========================================
  // ASK THE MATCH
  // ==========================================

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
        match.id,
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

  // ==========================================
  // UI
  // ==========================================

  return (
    <main className="dashboard">

      {/* HEADER */}

      <header className="topbar">
        <h1>
          KRIKBUZZ <span>LIVE</span>
        </h1>

        <div className="connection">
          <span className={connection === 'Live' ? 'live-dot' : 'offline-dot'} />
          <span aria-live="polite">{connection}</span>
        </div>
      </header>

      {error && <p className="error" role="alert">{error}</p>}

      {!match && !error && (
        <p aria-live="polite">Loading match information...</p>
      )}

      {match && (
        <>

          {/* SCOREBOARD */}

          <section className="score-card">
            <p className="match-label">SIMULATED MATCH CENTRE</p>

            <div className="innings-banner">
              <span>{battingTeam.toUpperCase()} BATTING</span>
              <span aria-hidden="true">·</span>
              <span>{inningsLabel}</span>
            </div>

            <div className="teams">
              <h2>{team1}</h2>
              <span>VS</span>
              <h2>{team2}</h2>
            </div>

            <div className="score">
              <strong>{totalRuns}/{totalWickets}</strong>
              <p>{overs} Overs</p>
            </div>

            {isChase && (
              <div
                className="chase-summary"
              >
                {runsRequired > 0 ? (
                  <>
                    <strong className="chase-target">
                      {bowlingTeam} set a target of {target}
                    </strong>

                    <span className="chase-demand">
                      {battingTeam} need {runsRequired} runs from {ballsRemaining} balls
                    </span>

                    <span className="chase-rate">
                      Required run rate: {requiredRunRate}
                    </span>
                  </>
                ) : (
                  <strong>{battingTeam} have reached the target of {target}!</strong>
                )}
              </div>
            )}

            <div className="stats">
              <div>
                <span>RUN RATE</span>
                <strong>{runRate}</strong>
              </div>

              <div>
                <span>DELIVERIES</span>
                <strong>{currentBalls.length}</strong>
              </div>

              <div>
                <span>STATUS</span>
                <strong>{matchStatus === 'completed' ? 'Completed' : 'Live'}</strong>
              </div>
            </div>

            <section
              className="delivery-breakdown"
              aria-labelledby="delivery-breakdown-heading"
            >
              <div className="delivery-breakdown-header">
                <h3 id="delivery-breakdown-heading">Delivery Breakdown</h3>
                <span className="delivery-total">
                  {deliveryBreakdown.total} total
                </span>
              </div>

              <div
                className="delivery-breakdown-bar"
                role="img"
                aria-label={
                  `${deliveryBreakdown.total} total deliveries: ` +
                  `${deliveryBreakdown.legal} legal, ` +
                  `${deliveryBreakdown.wides} wides, ` +
                  `${deliveryBreakdown.noBalls} no-balls`
                }
              >
                <span
                  className="delivery-segment delivery-segment-legal"
                  style={{ width: deliveryWidth(deliveryBreakdown.legal) }}
                />
                <span
                  className="delivery-segment delivery-segment-wide"
                  style={{ width: deliveryWidth(deliveryBreakdown.wides) }}
                />
                <span
                  className="delivery-segment delivery-segment-no-ball"
                  style={{ width: deliveryWidth(deliveryBreakdown.noBalls) }}
                />
              </div>

              <ul className="delivery-breakdown-legend">
                <li>
                  <span className="delivery-legend-indicator delivery-segment-legal" />
                  <span>Legal</span>
                  <strong>{deliveryBreakdown.legal}</strong>
                </li>
                <li>
                  <span className="delivery-legend-indicator delivery-segment-wide" />
                  <span>Wides</span>
                  <strong>{deliveryBreakdown.wides}</strong>
                </li>
                <li>
                  <span className="delivery-legend-indicator delivery-segment-no-ball" />
                  <span>No-balls</span>
                  <strong>{deliveryBreakdown.noBalls}</strong>
                </li>
              </ul>
            </section>
          </section>

          {/* ACCOUNT */}

          <section className="feed-card account-card">
            <div className="card-header">
              <h2 className="card-title">Account</h2>

              {user && (
                <span className="status-pill">
                  <span className="status-dot" />
                  Signed in
                </span>
              )}
            </div>

            {user ? (
              <div className="account-body">
                <div className="account-user">
                  <div className="avatar" aria-hidden="true">
                    {(user.name || user.email || 'U').charAt(0).toUpperCase()}
                  </div>

                  <div className="account-meta">
                    <span className="account-name">{user.name || user.email}</span>
                    <span className="account-role">
                      {user.role === 'admin' ? 'Administrator' : 'Member'}
                    </span>
                  </div>
                </div>

                <button type="button" className="btn-slate" onClick={handleLogout}>
                  Logout
                </button>
              </div>
            ) : (
              <>
                <div className="auth-tabs">
                  <button
                    type="button"
                    className={authMode === 'login' ? 'active' : ''}
                    onClick={() => changeAuthMode('login')}
                  >
                    Login
                  </button>

                  <button
                    type="button"
                    className={authMode === 'register' ? 'active' : ''}
                    onClick={() => changeAuthMode('register')}
                  >
                    Register
                  </button>
                </div>

                {authMode === 'login' ? (
                  <form onSubmit={handleLogin}>
                    <h3>Welcome back</h3>

                    <label className="visually-hidden" htmlFor="login-email">
                      Email address
                    </label>
                    <input
                      id="login-email"
                      type="email"
                      placeholder="Email address"
                      value={email}
                      onChange={(event) => setEmail(event.target.value)}
                      autoComplete="email"
                      required
                    />

                    <label className="visually-hidden" htmlFor="login-password">
                      Password
                    </label>
                    <div className="password-wrapper">
                      <input
                        id="login-password"
                        type={showPassword ? 'text' : 'password'}
                        placeholder="Password"
                        value={password}
                        onChange={(event) => setPassword(event.target.value)}
                        autoComplete="current-password"
                        required
                      />

                      <button
                        type="button"
                        className="password-toggle"
                        onClick={() => setShowPassword((previous) => !previous)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        aria-pressed={showPassword}
                      >
                        {showPassword ? '🙈' : '👁'}
                      </button>
                    </div>

                    <button type="submit" disabled={authLoading}>
                      {authLoading ? 'Logging in...' : 'Login'}
                    </button>
                  </form>
                ) : (
                  <form onSubmit={handleRegister}>
                    <h3>Create your account</h3>

                    <label className="visually-hidden" htmlFor="register-name">
                      Full name
                    </label>
                    <input
                      id="register-name"
                      type="text"
                      placeholder="Full name"
                      value={name}
                      onChange={(event) => setName(event.target.value)}
                      autoComplete="name"
                      maxLength={100}
                      required
                    />

                    <label className="visually-hidden" htmlFor="register-email">
                      Email address
                    </label>
                    <input
                      id="register-email"
                      type="email"
                      placeholder="Email address"
                      value={email}
                      onChange={(event) => setEmail(event.target.value)}
                      autoComplete="email"
                      required
                    />

                    <label className="visually-hidden" htmlFor="register-password">
                      Create password
                    </label>
                    <div className="password-wrapper">
                      <input
                        id="register-password"
                        type={showPassword ? 'text' : 'password'}
                        placeholder="Create password (minimum 8 characters)"
                        value={password}
                        onChange={(event) => setPassword(event.target.value)}
                        autoComplete="new-password"
                        minLength={8}
                        required
                      />

                      <button
                        type="button"
                        className="password-toggle"
                        onClick={() => setShowPassword((previous) => !previous)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        aria-pressed={showPassword}
                      >
                        {showPassword ? '🙈' : '👁'}
                      </button>
                    </div>

                    <label className="visually-hidden" htmlFor="confirm-password">
                      Confirm password
                    </label>
                    <div className="password-wrapper">
                      <input
                        id="confirm-password"
                        type={showConfirmPassword ? 'text' : 'password'}
                        placeholder="Confirm password"
                        value={confirmPassword}
                        onChange={(event) => setConfirmPassword(event.target.value)}
                        autoComplete="new-password"
                        required
                      />

                      <button
                        type="button"
                        className="password-toggle"
                        onClick={() => setShowConfirmPassword((previous) => !previous)}
                        aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}
                        aria-pressed={showConfirmPassword}
                      >
                        {showConfirmPassword ? '🙈' : '👁'}
                      </button>
                    </div>

                    <p className="auth-note">
                      New accounts are automatically assigned the Fan role.
                    </p>

                    <button type="submit" disabled={authLoading}>
                      {authLoading ? 'Creating account...' : 'Create Account'}
                    </button>
                  </form>
                )}

                {authError && <p className="error" role="alert">{authError}</p>}
                {authSuccess && <p className="success" role="status">{authSuccess}</p>}
              </>
            )}
          </section>

          {/* PREDICTIONS */}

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

          {/* LEADERBOARD */}

          <section className="feed-card">
            <h2>Leaderboard</h2>
            <p>Top players based on prediction points.</p>

            {leaderboardError && (
              <p className="error" role="alert">{leaderboardError}</p>
            )}

            {!leaderboardError && leaderboard.length === 0 && (
              <p>
                {leaderboardLoading
                  ? 'Loading leaderboard...'
                  : 'No leaderboard entries available yet.'}
              </p>
            )}

            {leaderboard.length > 0 && (
              <div className="leaderboard-list">
                <div className="leaderboard-header">
                  <span>Rank</span>
                  <span>Player</span>
                  <span>Points</span>
                </div>

                {leaderboard.map((player, index) => (
                  <div
                    className="leaderboard-row"
                    key={player.user_id || index}
                  >
                    <strong>#{index + 1}</strong>

                    <div className="leaderboard-player">
                      <strong>{player.name || 'Player'}</strong>
                      <small>
                        {player.predictions_count ?? 0} predictions
                      </small>
                    </div>

                    <strong className="leaderboard-points">
                      {player.points ?? 0}
                    </strong>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* BALL-BY-BALL COMMENTARY */}

          <section className="feed-card commentary-card">
            <h2>Ball-by-ball commentary</h2>
            <p className="visually-hidden" role="status" aria-live="polite">
              {latestBall
                ? `Latest delivery ${Number(latestBall.over)}.${latestBall.ball}: ${latestBallIsWicket ? 'wicket' : `${latestBall.runs} runs`}${commentary[latestBall.seq] ? `. ${commentary[latestBall.seq]}` : ''}`
                : 'Waiting for deliveries.'}
            </p>

            <div className="commentary-list" ref={commentaryListRef}>
              {recentBalls.length === 0 && (
                <p>Waiting for deliveries...</p>
              )}

              {[...recentBalls].reverse().map((ball) => {
                const extra = String(ball.extra || '')
                  .toLowerCase()
                  .trim()
                  .replace(/_/g, '-');

                return (
                  <article className="ball-item" key={ball.seq}>
                    <div className="ball-number">
                      {Number(ball.over)}.{ball.ball}
                      {extra === 'wide' && ' WD'}
                      {extra === 'no-ball' && ' NB'}
                    </div>

                    <div className="ball-details">
                      <strong>
                        {ball.wicket === true || ball.wicket === 'true'
                          ? 'WICKET!'
                          : `${ball.runs} run(s)`}
                      </strong>

                      <p>
                        {ball.striker || 'Batter'} vs {ball.bowler || 'Bowler'}
                      </p>

                      {commentary[ball.seq] && (
                        <p className="ai-commentary">
                          {commentary[ball.seq]}
                        </p>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </section>

          {/* FAN CHAT */}

          <section className="feed-card">
            <h2>Fan Chat</h2>
            <p>Discuss the match with other fans in real time.</p>

            <div
              className="chat-messages"
              role="log"
              aria-label="Match chat messages"
              aria-live="polite"
              aria-relevant="additions"
            >
              {chatMessages.length === 0 && (
                <p>No messages yet. Start the conversation!</p>
              )}

              {chatMessages.map((message) => (
                <article className="chat-message" key={message.id}>
                  <strong>{message.user_name || 'Fan'}</strong>
                  <p>{message.text}</p>

                  <small>
                    {message.created_at
                      ? new Date(message.created_at).toLocaleTimeString()
                      : ''}
                  </small>
                </article>
              ))}
            </div>

            {!user && <p>Please log in to send messages.</p>}

            <form onSubmit={handleSendChat}>
              <label className="visually-hidden" htmlFor="chat-message">
                Write a chat message
              </label>
              <textarea
                id="chat-message"
                value={chatText}
                onChange={(event) => setChatText(event.target.value)}
                placeholder="Write your message..."
                maxLength={500}
                rows={3}
                disabled={!user || chatLoading}
              />

              <small>{chatText.length}/500 characters</small>

              <button
                type="submit"
                disabled={!user || chatLoading || !chatText.trim()}
              >
                {chatLoading ? 'Sending...' : 'Send Message'}
              </button>
            </form>

            {chatError && <p className="error" role="alert">{chatError}</p>}
          </section>

          {/* ASK THE MATCH */}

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

        </>
      )}
    </main>
  );
}

export default App;
