export default function Leaderboard({
  leaderboard,
  leaderboardLoading,
  leaderboardError,
}) {
  return (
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
  );
}
