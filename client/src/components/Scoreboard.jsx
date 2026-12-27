import DeliveryBreakdown from './DeliveryBreakdown.jsx';

export default function Scoreboard({
  battingTeam,
  inningsLabel,
  team1,
  team2,
  totalRuns,
  totalWickets,
  overs,
  isChase,
  runsRequired,
  bowlingTeam,
  target,
  ballsRemaining,
  requiredRunRate,
  currentBalls,
  runRate,
  matchStatus,
  deliveryBreakdown,
  deliveryWidth,
}) {
  return (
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

      <DeliveryBreakdown
        deliveryBreakdown={deliveryBreakdown}
        deliveryWidth={deliveryWidth}
      />
    </section>
  );
}
