import { useEffect, useRef } from 'react';

export default function CommentaryFeed({
  latestBall,
  latestBallIsWicket,
  latestCommentary,
  commentary,
  recentBalls,
}) {
  const commentaryListRef = useRef(null);

  useEffect(() => {
    const list = commentaryListRef.current;

    if (list) {
      list.scrollTop = list.scrollHeight;
    }
  }, [
    latestBall?.seq,
    latestCommentary,
  ]);

  return (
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
  );
}
