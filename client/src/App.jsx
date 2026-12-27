
import { useEffect, useRef, useState } from 'react';
import './App.css';
import {
  askMatchQuestion,
  getLeaderboard,
  getMatchBalls,
  getMatches,
  loginUser,
  registerUser,
  sendChatMessage,
  submitPrediction,
} from './services/matchApi.js';
import { WS_URL } from './services/socketUrl.js';
import { getMatchStats } from './utils/matchStats.js';
import Header from './components/Header.jsx';
import Scoreboard from './components/Scoreboard.jsx';
import PasswordInput from './components/PasswordInput.jsx';
import Leaderboard from './components/Leaderboard.jsx';
import CommentaryFeed from './components/CommentaryFeed.jsx';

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

  const {
    latestBall,
    latestCommentary,
    latestBallIsWicket,
    currentInnings,
    currentBalls,
    deliveryBreakdown,
    totalRuns,
    totalWickets,
    deliveryWidth,
    overs,
    runRate,
    team1,
    team2,
    battingTeam,
    bowlingTeam,
    inningsLabel,
    target,
    runsRequired,
    ballsRemaining,
    requiredRunRate,
    matchStatus,
    isChase,
    nextOver,
    recentBalls,
  } = getMatchStats(match, balls, commentary);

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

      <Header connection={connection} />

      {error && <p className="error" role="alert">{error}</p>}

      {!match && !error && (
        <p aria-live="polite">Loading match information...</p>
      )}

      {match && (
        <>

          {/* SCOREBOARD */}

          <Scoreboard
            battingTeam={battingTeam}
            inningsLabel={inningsLabel}
            team1={team1}
            team2={team2}
            totalRuns={totalRuns}
            totalWickets={totalWickets}
            overs={overs}
            isChase={isChase}
            runsRequired={runsRequired}
            bowlingTeam={bowlingTeam}
            target={target}
            ballsRemaining={ballsRemaining}
            requiredRunRate={requiredRunRate}
            currentBalls={currentBalls}
            runRate={runRate}
            matchStatus={matchStatus}
            deliveryBreakdown={deliveryBreakdown}
            deliveryWidth={deliveryWidth}
          />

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
                    <PasswordInput
                      id="login-password"
                      placeholder="Password"
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      autoComplete="current-password"
                      required
                      showPassword={showPassword}
                      onToggle={() => setShowPassword((previous) => !previous)}
                    />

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
                    <PasswordInput
                      id="register-password"
                      placeholder="Create password (minimum 8 characters)"
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                      autoComplete="new-password"
                      minLength={8}
                      required
                      showPassword={showPassword}
                      onToggle={() => setShowPassword((previous) => !previous)}
                    />

                    <label className="visually-hidden" htmlFor="confirm-password">
                      Confirm password
                    </label>
                    <PasswordInput
                      id="confirm-password"
                      placeholder="Confirm password"
                      value={confirmPassword}
                      onChange={(event) => setConfirmPassword(event.target.value)}
                      autoComplete="new-password"
                      required
                      showPassword={showConfirmPassword}
                      onToggle={() => setShowConfirmPassword((previous) => !previous)}
                    />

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

          <Leaderboard
            leaderboard={leaderboard}
            leaderboardLoading={leaderboardLoading}
            leaderboardError={leaderboardError}
          />

          {/* BALL-BY-BALL COMMENTARY */}

          <CommentaryFeed
            latestBall={latestBall}
            latestBallIsWicket={latestBallIsWicket}
            latestCommentary={latestCommentary}
            commentary={commentary}
            recentBalls={recentBalls}
          />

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
