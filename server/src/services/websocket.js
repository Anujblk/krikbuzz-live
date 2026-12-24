
import { WebSocketServer, WebSocket } from 'ws';
import { pool } from '../config/database.js';

const clients = new Map();

const HEARTBEAT_INTERVAL = 30000;

let wss;
let heartbeatTimer;

// Send a JSON message to a connected client
const sendMessage = (socket, message) => {
  if (socket.readyState !== WebSocket.OPEN) {
    return false;
  }

  socket.send(JSON.stringify(message));
  return true;
};

// Send a ball with an integer sequence number
const sendBall = (socket, ball) => {
  return sendMessage(socket, {
    type: 'ball',
    ...ball,
    seq: Number(ball.seq),
  });
};

// Retrieve missed balls from PostgreSQL
const getBallsAfter = async (matchId, seq, beforeSeq = null) => {
  const result = await pool.query(
    `SELECT match_id, seq, cycle, innings, over, ball,
            runs, extra, wicket, wicket_type, striker, bowler,
            commentary, created_at
     FROM balls
     WHERE match_id = $1
       AND seq > $2
       AND ($3::bigint IS NULL OR seq < $3)
     ORDER BY seq ASC`,
    [matchId, seq, beforeSeq]
  );

  return result.rows;
};

// Add a ball to the client's pending queue
const addPendingBall = (client, ball) => {
  const seq = Number(ball.seq);

  if (!Number.isSafeInteger(seq) || seq <= client.lastSentSeq) {
    return;
  }

  client.pending.set(seq, ball);
};

// Deliver balls in sequence order
const drainClientQueue = async (socket, client) => {
  if (client.processing || client.buffering) {
    return;
  }

  client.processing = true;

  try {
    while (
      socket.readyState === WebSocket.OPEN &&
      !client.buffering
    ) {
      const nextSeq = client.lastSentSeq + 1;

      // Send the next expected ball
      if (client.pending.has(nextSeq)) {
        const ball = client.pending.get(nextSeq);

        client.pending.delete(nextSeq);

        if (sendBall(socket, ball)) {
          client.lastSentSeq = nextSeq;
        }

        continue;
      }

      // Find the earliest pending ball
      const pendingSeqs = [...client.pending.keys()].sort(
        (a, b) => a - b
      );

      if (pendingSeqs.length === 0) {
        break;
      }

      const earliestSeq = pendingSeqs[0];

      // Recover missing balls from PostgreSQL
      if (earliestSeq > nextSeq) {
        const missingBalls = await getBallsAfter(
          client.matchId,
          client.lastSentSeq,
          earliestSeq
        );

        if (missingBalls.length === 0) {
          console.error(
            `Sequence gap detected for ${client.matchId}: expected ${nextSeq}`
          );

          socket.close(1011, 'Unable to recover missing ball');
          break;
        }

        for (const ball of missingBalls) {
          addPendingBall(client, ball);
        }

        continue;
      }

      // Remove duplicate or outdated entries
      client.pending.delete(earliestSeq);
    }
  } catch (error) {
    console.error('WebSocket delivery error:', error.message);

    if (socket.readyState === WebSocket.OPEN) {
      socket.close(1011, 'Delivery error');
    }
  } finally {
    client.processing = false;

    // Process any balls that arrived while this queue was running
    if (
      socket.readyState === WebSocket.OPEN &&
      !client.buffering &&
      client.pending.has(client.lastSentSeq + 1)
    ) {
      drainClientQueue(socket, client);
    }
  }
};

// Start ping/pong heartbeat
const startHeartbeat = () => {
  heartbeatTimer = setInterval(() => {
    for (const [socket, client] of clients.entries()) {
      if (socket.readyState !== WebSocket.OPEN) {
        clients.delete(socket);
        continue;
      }

      if (!client.isAlive) {
        console.log('Removing inactive WebSocket client.');
        clients.delete(socket);
        socket.terminate();
        continue;
      }

      client.isAlive = false;
      socket.ping();
    }
  }, HEARTBEAT_INTERVAL);

  heartbeatTimer.unref();
};

// Attach WebSocket server to the HTTP server
export const attachWebSocketServer = (httpServer) => {
  wss = new WebSocketServer({
    noServer: true,
  });

  httpServer.on('upgrade', (request, socket, head) => {
    const url = new URL(request.url, 'http://localhost');

    if (url.pathname !== '/ws') {
      socket.destroy();
      return;
    }

    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request);
    });
  });

  wss.on('connection', async (socket, request) => {
    const url = new URL(request.url, 'http://localhost');

    const matchId = url.searchParams.get('matchId');
    const sinceValue = url.searchParams.get('since') ?? '0';

    // Validate connection parameters
    if (
      !matchId ||
      !/^\d+$/.test(sinceValue) ||
      !Number.isSafeInteger(Number(sinceValue))
    ) {
      socket.close(1008, 'Invalid connection parameters');
      return;
    }

    const since = Number(sinceValue);

    // Track connection health and replay state
    const client = {
      matchId,
      lastSentSeq: since,
      buffering: true,
      pending: new Map(),
      processing: false,
      isAlive: true,
    };

    // Register before querying the database
    // so live deliveries are not missed during replay
    clients.set(socket, client);

    socket.on('pong', () => {
      client.isAlive = true;
    });

    socket.on('close', () => {
      clients.delete(socket);
      console.log(`WebSocket disconnected: ${matchId}`);
    });

    socket.on('error', (error) => {
      console.error('WebSocket socket error:', error.message);
      clients.delete(socket);
    });

    try {
      // Verify that the match exists
      const match = await pool.query(
        `SELECT id,
                COALESCE(
                  (SELECT MAX(seq) FROM balls WHERE match_id = $1),
                  0
                ) AS latest_seq
         FROM matches
         WHERE id = $1`,
        [matchId]
      );

      if (match.rowCount === 0) {
        socket.close(1008, 'Match not found');
        return;
      }

      const latestSeq = Number(match.rows[0].latest_seq);

      if (!Number.isSafeInteger(latestSeq) || since > latestSeq) {
        socket.close(1008, 'Invalid sequence number');
        return;
      }

      if (socket.readyState !== WebSocket.OPEN) {
        return;
      }

      // Retrieve historical deliveries
      const historicalBalls = await getBallsAfter(
        matchId,
        since
      );

      // Add historical deliveries to pending queue
      for (const ball of historicalBalls) {
        addPendingBall(client, ball);
      }

      if (socket.readyState !== WebSocket.OPEN) {
        return;
      }

      // Switch to live mode after replay data is queued
      client.buffering = false;

      // Deliver historical and buffered balls in order
      await drainClientQueue(socket, client);

      console.log(
        `WebSocket connected: ${matchId}, since=${since}`
      );
    } catch (error) {
      console.error('WebSocket connection error:', error.message);

      if (socket.readyState === WebSocket.OPEN) {
        socket.close(1011, 'Server error');
      }
    }
  });

  startHeartbeat();

  console.log('WebSocket server initialized.');
};

// Broadcast a newly saved ball to connected clients
export const broadcastBall = (ball) => {
  const matchId = ball.match_id;

  for (const [socket, client] of clients.entries()) {
    if (client.matchId !== matchId) {
      continue;
    }

    if (socket.readyState !== WebSocket.OPEN) {
      clients.delete(socket);
      continue;
    }

    // Queue incoming balls while historical replay is running
    addPendingBall(client, ball);

    // Deliver in order when replay is complete
    if (!client.buffering) {
      drainClientQueue(socket, client);
    }
  }
};

// Broadcast a chat message to connected fans watching the same match
export const broadcastChat = (matchId, message) => {
  const chatPayload = {
    type: 'chat',
    id: message.id,
    match_id: message.match_id,
    user_id: message.user_id,
    user_name: message.user_name,
    text: message.text,
    created_at: message.created_at,
  };

  for (const [socket, client] of clients.entries()) {
    if (client.matchId !== matchId) {
      continue;
    }

    if (socket.readyState !== WebSocket.OPEN) {
      clients.delete(socket);
      continue;
    }

    sendMessage(socket, chatPayload);
  }
};


export const broadcastCommentary = (matchId, commentary) => {
  const payload = {
    type: 'commentary',
    seq: Number(commentary.seq),
    text: commentary.text,
  };

  for (const [socket, client] of clients.entries()) {
    if (client.matchId !== matchId) {
      continue;
    }

    if (socket.readyState !== WebSocket.OPEN) {
      clients.delete(socket);
      continue;
    }

    sendMessage(socket, payload);
  }
};
