import { useEffect, useState } from 'react';
import { getLeaderboard } from '../services/matchApi.js';

export default function useLeaderboard(matchId) {
  const [leaderboard, setLeaderboard] = useState([]);
  const [leaderboardLoading, setLeaderboardLoading] = useState(true);
  const [leaderboardError, setLeaderboardError] = useState('');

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

  return { leaderboard, leaderboardLoading, leaderboardError };
}
