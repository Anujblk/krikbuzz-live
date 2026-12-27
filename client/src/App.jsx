
import { useState } from 'react';
import './App.css';
import { getMatchStats } from './utils/matchStats.js';
import Header from './components/Header.jsx';
import Scoreboard from './components/Scoreboard.jsx';
import Leaderboard from './components/Leaderboard.jsx';
import CommentaryFeed from './components/CommentaryFeed.jsx';
import AccountCard from './components/AccountCard.jsx';
import Predictions from './components/Predictions.jsx';
import FanChat from './components/FanChat.jsx';
import AskMatch from './components/AskMatch.jsx';
import useLeaderboard from './hooks/useLeaderboard.js';
import useMatchFeed from './hooks/useMatchFeed.js';

// ==========================================
// MAIN APP
// ==========================================

function App() {
  const [token, setToken] = useState('');
  const [user, setUser] = useState(null);
  const {
    match,
    balls,
    commentary,
    chatMessages,
    setChatMessages,
    connection,
    error,
  } = useMatchFeed();
  const {
    leaderboard,
    leaderboardLoading,
    leaderboardError,
  } = useLeaderboard(match?.id);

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
