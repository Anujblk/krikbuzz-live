import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createServer } from 'node:http';
import WebSocket from 'ws';

const mocks = vi.hoisted(() => ({
  query: vi.fn(),
  historyGate: null,
  historyStarted: null,
}));

vi.mock('../config/database.js', () => ({
  pool: {
    query: mocks.query,
  },
}));

const { attachWebSocketServer, broadcastBall } = await import('./websocket.js');

const initialHistory = [
  { match_id: 'demo', seq: 1, runs: 1 },
  { match_id: 'demo', seq: 2, runs: 4 },
];

let httpServer;
let baseUrl;
let history;

function waitForOpen(socket) {
  return new Promise((resolve, reject) => {
    socket.once('open', resolve);
    socket.once('error', reject);
  });
}

function waitForMessages(socket, count) {
  return new Promise((resolve) => {
    const messages = [];
    socket.on('message', (data) => {
      messages.push(JSON.parse(data.toString()));
      if (messages.length === count) {
        resolve(messages);
      }
    });
  });
}

function captureMessages(socket) {
  const messages = [];
  const waiters = [];

  socket.on('message', (data) => {
    messages.push({
      message: JSON.parse(data.toString()),
      receivedAt: performance.now(),
    });

    for (let index = waiters.length - 1; index >= 0; index -= 1) {
      if (messages.length >= waiters[index].count) {
        waiters[index].resolve(messages.slice(0, waiters[index].count));
        waiters.splice(index, 1);
      }
    }
  });

  return {
    messages,
    waitForCount(count) {
      if (messages.length >= count) {
        return Promise.resolve(messages.slice(0, count));
      }
      return new Promise((resolve) => waiters.push({ count, resolve }));
    },
  };
}

function closeSocket(socket) {
  return new Promise((resolve) => {
    socket.once('close', resolve);
    socket.close();
  });
}

describe('WebSocket replay sequencing', () => {
  beforeAll(async () => {
    httpServer = createServer();
    attachWebSocketServer(httpServer);
    await new Promise((resolve) => {
      httpServer.listen(0, '127.0.0.1', resolve);
    });
    baseUrl = `ws://127.0.0.1:${httpServer.address().port}/ws`;
  });

  beforeEach(() => {
    history = [...initialHistory];
    mocks.historyGate = null;
    mocks.historyStarted = null;
    mocks.query.mockImplementation(async (sql, values) => {
      if (sql.includes('SELECT id,')) {
        return {
          rowCount: 1,
          rows: [{ id: 'demo', latest_seq: history.at(-1)?.seq || 0 }],
        };
      }

      if (sql.includes('SELECT match_id, seq')) {
        if (mocks.historyStarted) {
          mocks.historyStarted();
        }
        if (mocks.historyGate) {
          return mocks.historyGate;
        }
        const [, since, beforeSeq] = values;
        return {
          rowCount: 2,
          rows: history.filter(
            (ball) =>
              ball.seq > since &&
              (beforeSeq === null || ball.seq < beforeSeq)
          ),
        };
      }

      throw new Error(`Unexpected query: ${sql}`);
    });
  });

  afterAll(async () => {
    await new Promise((resolve) => httpServer.close(resolve));
  });

  it('replays history before delivering a concurrent live ball without duplicates', async () => {
    let resolveHistory;
    let notifyHistoryStarted;
    const historyStarted = new Promise((resolve) => {
      notifyHistoryStarted = resolve;
    });
    mocks.historyStarted = notifyHistoryStarted;
    mocks.historyGate = new Promise((resolve) => {
      resolveHistory = resolve;
    });

    const socket = new WebSocket(`${baseUrl}?matchId=demo&since=0`);
    const messagesPromise = waitForMessages(socket, 2);
    await waitForOpen(socket);
    await historyStarted;

    broadcastBall({ ...history[1], seq: 2 });
    resolveHistory({ rowCount: 2, rows: history });

    const messages = await messagesPromise;
    expect(messages.map((message) => message.seq)).toEqual([1, 2]);
    expect(messages.every((message) => message.type === 'ball')).toBe(true);
    await closeSocket(socket);
  });

  it('rejects a reconnect sequence that is ahead of persisted history', async () => {
    const socket = new WebSocket(`${baseUrl}?matchId=demo&since=3`);
    const closePromise = new Promise((resolve) => {
      socket.once('close', (code) => resolve(code));
    });

    expect(await closePromise).toBe(1008);
  });

  it('delivers ordered live balls to 50 clients and replays a reconnect gap', async () => {
    const replayCount = 1005;
    const liveBallCount = 10;
    history = Array.from({ length: replayCount }, (_, index) => ({
      match_id: 'demo',
      seq: index + 1,
      runs: index % 7,
    }));

    const sockets = Array.from(
      { length: 50 },
      () => new WebSocket(`${baseUrl}?matchId=demo&since=0`)
    );
    const captures = sockets.map(captureMessages);
    await Promise.all(sockets.map(waitForOpen));
    await Promise.all(captures.map((capture) => capture.waitForCount(replayCount)));

    const sentAt = new Map();
    for (let offset = 1; offset <= liveBallCount; offset += 1) {
      const seq = replayCount + offset;
      const ball = {
        match_id: 'demo',
        seq,
        cycle: 1,
        innings: 1,
        over: Math.floor((offset - 1) / 6),
        ball: ((offset - 1) % 6) + 1,
        runs: offset % 7,
        extra: null,
        wicket: false,
      };
      history.push(ball);
      sentAt.set(seq, performance.now());
      broadcastBall(ball);
    }

    const expectedCount = replayCount + liveBallCount;
    const clientMessages = await Promise.all(
      captures.map((capture) => capture.waitForCount(expectedCount))
    );
    const expectedSequences = Array.from(
      { length: expectedCount },
      (_, index) => index + 1
    );

    let missingMessages = 0;
    let duplicateMessages = 0;
    let sequenceOrderingErrors = 0;
    const latencies = [];

    for (const messages of clientMessages) {
      const sequences = messages.map(({ message }) => message.seq);
      const uniqueSequences = new Set(sequences);

      missingMessages += expectedSequences.filter(
        (seq) => !uniqueSequences.has(seq)
      ).length;
      duplicateMessages += sequences.length - uniqueSequences.size;
      if (sequences.some((seq, index) => seq !== expectedSequences[index])) {
        sequenceOrderingErrors += 1;
      }

      for (const { message, receivedAt } of messages) {
        if (sentAt.has(message.seq)) {
          latencies.push(receivedAt - sentAt.get(message.seq));
        }
      }
    }

    const averageLatencyMs =
      latencies.reduce((total, latency) => total + latency, 0) /
      latencies.length;
    const maximumLatencyMs = Math.max(...latencies);

    await closeSocket(sockets[0]);
    const reconnectSeq = replayCount + liveBallCount + 1;
    const reconnectBall = {
      match_id: 'demo',
      seq: reconnectSeq,
      cycle: 1,
      innings: 1,
      over: 1,
      ball: 5,
      runs: 2,
      extra: null,
      wicket: false,
    };
    history.push(reconnectBall);
    broadcastBall(reconnectBall);

    await Promise.all(
      captures.slice(1).map((capture) =>
        capture.waitForCount(reconnectSeq)
      )
    );

    const reconnectedSocket = new WebSocket(
      `${baseUrl}?matchId=demo&since=${reconnectSeq - 1}`
    );
    const reconnectCapture = captureMessages(reconnectedSocket);
    await waitForOpen(reconnectedSocket);
    const replayed = await reconnectCapture.waitForCount(1);

    const report = {
      connectedClients: sockets.length,
      liveBallsBroadcast: liveBallCount,
      messagesReceivedPerClient: clientMessages.map((messages) => messages.length),
      missingMessages,
      duplicateMessages,
      sequenceOrderingErrors,
      averageDeliveryLatencyMs: Number(averageLatencyMs.toFixed(2)),
      maximumDeliveryLatencyMs: Number(maximumLatencyMs.toFixed(2)),
      withinOneSecond: maximumLatencyMs < 1000,
      reconnectReplaySeq: replayed[0].message.seq,
    };
    console.info(`WEBSOCKET_LOAD_REPORT ${JSON.stringify(report)}`);

    expect(missingMessages).toBe(0);
    expect(duplicateMessages).toBe(0);
    expect(sequenceOrderingErrors).toBe(0);
    expect(maximumLatencyMs).toBeLessThan(1000);
    expect(report.reconnectReplaySeq).toBe(reconnectSeq);

    await Promise.all(
      sockets.slice(1).map((socket) => closeSocket(socket))
    );
    await closeSocket(reconnectedSocket);
  }, 15_000);
});
