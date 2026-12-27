
import { useEffect, useRef, useState } from 'react';
import './App.css';
import {
  getLeaderboard,
  getMatchBalls,
  getMatches,
} from './services/matchApi.js';
import { WS_URL } from './services/socketUrl.js';
import { getMatchStats } from './utils/matchStats.js';
import Header from './components/Header.jsx';
import Scoreboard from './components/Scoreboard.jsx';
import Leaderboard from './components/Leaderboard.jsx';
import CommentaryFeed from './components/CommentaryFeed.jsx';
import AccountCard from './components/AccountCard.jsx';
import Predictions from './components/Predictions.jsx';
import FanChat from './components/FanChat.jsx';
import AskMatch from './components/AskMatch.jsx';

// ==========================================
// MAIN APP
// ==========================================

function App() {
  const [match, setMatch] = useState(null);
  const [balls, setBalls] = useState([]);
  const [commentary, setCommentary] = useState({});
  const [connection, setConnection] = useState('Connecting...');
  const [error, setError] = useState('');

  const [token, setToken] = useState('');
  const [user, setUser] = useState(null);

  // Leaderboard
  const [leaderboard, setLeaderboard] = useState([]);
  const [leaderboardLoading, setLeaderboardLoading] = useState(true);
  const [leaderboardError, setLeaderboardError] = useState('');

  // Fan Chat
  const [chatMessages, setChatMessages] = useState([]);

  const lastSeqRef = useRef(0);
  const matchId = match?.id;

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

  function handleAuth(nextToken, nextUser) {
    setToken(nextToken);
    setUser(nextUser);
  }

  function handleLogout() {
    setToken('');
    setUser(null);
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

          <AccountCard
            user={user}
            onAuth={handleAuth}
            onLogout={handleLogout}
          />

          {/* PREDICTIONS */}

          <Predictions
            key={`predict-${user?.id ?? 'guest'}`}
            match={match}
            token={token}
            user={user}
            currentInnings={currentInnings}
            nextOver={nextOver}
          />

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

          <FanChat
            key={`chat-${user?.id ?? 'guest'}`}
            matchId={match.id}
            token={token}
            user={user}
            chatMessages={chatMessages}
            setChatMessages={setChatMessages}
          />

          {/* ASK THE MATCH */}

          <AskMatch
            key={`ask-${user?.id ?? 'guest'}`}
            matchId={match.id}
            token={token}
            user={user}
          />

        </>
      )}
    </main>
  );
}

export default App;
