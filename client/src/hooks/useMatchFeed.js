import { useEffect, useRef, useState } from 'react';
import { getMatchBalls, getMatches } from '../services/matchApi.js';
import { WS_URL } from '../services/socketUrl.js';

export default function useMatchFeed() {
  const [match, setMatch] = useState(null);
  const [balls, setBalls] = useState([]);
  const [commentary, setCommentary] = useState({});
  const [chatMessages, setChatMessages] = useState([]);
  const [connection, setConnection] = useState('Connecting...');
  const [error, setError] = useState('');
  const lastSeqRef = useRef(0);
  const matchId = match?.id;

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

            const expectedSeq = lastSeqRef.current + 1;

            if (seq !== expectedSeq) {
              console.warn(
                `Sequence gap detected. Expected ${expectedSeq}, received ${seq}.`
              );

              socket.close(4000, 'Sequence gap; reconnect for replay');
              return;
            }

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

          if (message.type === 'commentary') {
            const seq = Number(message.seq);

            if (!Number.isSafeInteger(seq)) return;

            setCommentary((previous) => ({
              ...previous,
              [seq]: message.text,
            }));

            return;
          }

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

  return {
    match,
    balls,
    commentary,
    chatMessages,
    setChatMessages,
    connection,
    error,
    lastSeqRef,
  };
}
