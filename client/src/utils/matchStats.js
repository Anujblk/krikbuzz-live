export function getMatchStats(match, balls, commentary) {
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

  return {
    latestBall,
    latestCommentary,
    latestBallIsWicket,
    currentCycle,
    currentInnings,
    currentBalls,
    deliveryBreakdown,
    totalRuns,
    totalWickets,
    legalBalls,
    deliveryWidth,
    overs,
    runRate,
    teams,
    team1,
    team2,
    battingTeam,
    bowlingTeam,
    inningsLabel,
    firstInningsRuns,
    target,
    runsRequired,
    ballsRemaining,
    requiredRunRate,
    matchStatus,
    isChase,
    completedOvers,
    currentOverStarted,
    nextOver,
    recentBalls,
  };
}
