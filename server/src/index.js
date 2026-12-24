
import dotenv from 'dotenv';
import { createServer } from 'node:http';

import app from './app.js';
import { attachWebSocketServer } from './services/websocket.js';
import { startMatchSimulator } from './services/matchSimulator.js';

dotenv.config();

const PORT = process.env.PORT || 5001;

// Create HTTP server
const httpServer = createServer(app);

// Attach WebSocket server
attachWebSocketServer(httpServer);

const startSimulatorWithRetry = (attempt = 0) => {
  startMatchSimulator()
    .then(() => {
      console.log('Match simulator startup completed.');
    })
    .catch((error) => {
      console.error('Unable to start match simulator:', error.message);
      const retryDelay = Math.min(3000 * (2 ** attempt), 30000);
      const retryTimer = setTimeout(
        () => startSimulatorWithRetry(attempt + 1),
        retryDelay
      );
      retryTimer.unref();
    });
};

// Start server and automatically resume the always-live demo simulator.
httpServer.listen(PORT,'0.0.0.0', () => {
  console.log(`Krikbuzz Live server running on port ${PORT}`);
  console.log(`WebSocket endpoint: ws://localhost:${PORT}/ws`);
  startSimulatorWithRetry();
});
