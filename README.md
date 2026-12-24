# Krikbuzz Live

Krikbuzz Live is a cricket match-centre demo with a React frontend and an
Express/PostgreSQL backend. It includes JWT authentication, role-protected
simulator control, a ball-by-ball scoreboard, real-time WebSocket updates,
over predictions and a leaderboard, moderated fan chat, AI commentary, and
data-grounded Ask the Match responses.

**Cricket data is simulated.** The project does not integrate a third-party
live cricket data provider. The simulator writes synthetic deliveries for the
`demo` match.

## Technology

- Frontend: React 19, Vite 8
- Backend: Node.js, Express 5, PostgreSQL through `pg` (configured for Supabase)
- Real time: `ws`
- Authentication: bcrypt password hashes and JWT
- AI: Google Gemini through `@google/genai`
- Tests: Vitest and Supertest for unit and HTTP contract coverage

## Repository layout

```text
client/
  src/App.jsx                 Dashboard, authentication and live client state
  src/services/api.js         Shared API helpers
  vite.config.js              Development API/WebSocket proxy
server/
  src/app.js                   Express application and HTTP routes
  src/controllers/            HTTP handlers
  src/middleware/             JWT authentication and role checks
  src/services/               Simulator, WebSockets and Gemini integration
  src/utils/                  Cricket scoring helpers and tests
  migrations/                 SQL schema setup and additive migration
```

## Prerequisites

- Node.js 20.19+ or 22.12+
- npm
- A PostgreSQL database (the configured project uses Supabase)
- A Gemini API key for chat moderation and AI-generated commentary

## Configuration

Create `server/.env` (it is ignored by Git) with:

```dotenv
PORT=5001
DATABASE_URL=postgresql://...
JWT_SECRET=replace-with-a-long-random-secret
GEMINI_API_KEY=replace-with-your-key
```

`PORT` defaults to `5001`. The Vite development and preview proxies also target
port `5001`; keep those aligned if you change the backend port. Never commit or
paste real credentials into source files or issue reports.

The backend connects to PostgreSQL over TLS, but the current connection config
does not verify the database certificate chain
(`rejectUnauthorized: false`). This was retained because certificate
verification failed against the currently configured database. Configure a
trusted CA/certificate chain before production use.

## Database setup and migrations

The configured database has the `users`,
`matches`, `balls`, `predictions`, `chat_messages`, and `commentary_cache`
tables, including a unique `(match_id, seq)` ball key and a unique
`(user_id, match_id, cycle, innings, over)` prediction key. There is no migration
runner in the project. Migration `001` has been applied to this database.

For a new database, run these SQL files in order:

```sh
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f server/migrations/000_initial_schema.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f server/migrations/001_commentary_and_chat_rate_limit.sql
```

For other existing databases, apply the additive `001` migration before
starting the updated application. It adds per-delivery commentary persistence
and an index used by the database-backed chat rate check. The application reads
the new `balls.commentary` column.

The simulator expects a match with ID `demo` and a `teams` JSON object containing
`team1.name` and `team2.name`. On a new database, seed one without overwriting
an existing match:

```sql
INSERT INTO public.matches (id, teams, status)
VALUES (
  'demo',
  '{"team1":{"name":"Team 1"},"team2":{"name":"Team 2"}}'::jsonb,
  'live'
)
ON CONFLICT (id) DO NOTHING;
```

New users receive the `fan` role from the database default. Assign `admin` only
to trusted accounts through a controlled database operation; signup does not
accept a role from the client.

## Install and run locally

In two terminals:

```sh
cd server
npm ci
npm run dev
```

```sh
cd client
npm ci
npm run dev
```

The backend listens on port `5001` by default. Vite serves the UI and proxies
`/api` and `/ws` to the backend. On startup, the backend starts the simulator
when the `demo` match exists; startup failures are logged and retried with
capped backoff. The simulator keeps the match live, runs two innings per cycle,
then begins another cycle while preserving a globally increasing ball sequence.
An administrator can also start it through the protected simulator endpoint.
The in-process start guard does not elect a single worker across multiple
backend processes. Run one backend instance until cross-process simulator
leadership is implemented.

## API

All HTTP routes are prefixed by `/api`.

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| `POST` | `/auth/signup` | Public | Create a fan account |
| `POST` | `/auth/login` | Public | Obtain a JWT |
| `GET` | `/matches` | Public | List matches |
| `GET` | `/matches/:id/balls?since=N` | Public | Read deliveries with `seq > N` |
| `POST` | `/matches/:id/simulate` | Admin JWT | Start the demo simulator |
| `POST` | `/matches/:id/predictions` | Authenticated | Submit one prediction per over |
| `GET` | `/matches/:id/leaderboard` | Public | Read prediction points |
| `POST` | `/matches/:id/chat` | Authenticated | Submit a moderated chat message |
| `POST` | `/matches/:id/ask` | Authenticated | Ask a question grounded in stored balls |
| `GET` | `/health` | Public | Check API process health |
| `GET` | `/health/db` | Public | Check database connectivity |
| `GET` | `/test/protected` | Authenticated | Verify JWT authentication |
| `GET` | `/test/admin` | Admin JWT | Verify backend role enforcement |
| `GET` | `/test/gemini` | Admin JWT | Verify Gemini availability |

Send authenticated requests with `Authorization: Bearer <token>`. Chat uses
HTTP 422 for invalid or moderated messages, HTTP 429 when five submissions or
accepted messages have occurred for the user in the previous ten seconds, and
HTTP 503 when Gemini moderation is unavailable. Chat text and Ask the Match
questions are sent to Gemini for moderation or classification.

The prediction buckets in the current schema and implementation are `0-5`,
`6-10`, and `11+` total over runs. Scoring is 10 points for the same bucket,
3 for an adjacent bucket, and 0 otherwise. No separate assessment rubric with
alternative bucket boundaries was present, so these existing ranges were
preserved.

## WebSocket feed

Connect to `/ws?matchId=demo&since=N` (for example, `since=0` for the initial
replay). The browser client reconnects with exponential backoff and the last
received sequence. The server replays persisted deliveries in ascending order,
buffers live deliveries during replay, repairs recoverable sequence gaps from
PostgreSQL, and closes connections with invalid/ahead-of-history sequence
numbers. Message types include:

- `ball`: persisted delivery, sequence, score fields, and any saved commentary
- `commentary`: commentary text associated with a delivery sequence
- `chat`: accepted message for that match

Commentary generated before migration `001` is not backfilled; historical
deliveries without a saved commentary remain without one.

## AI behavior and limitations

- Commentary is generated asynchronously after the ball is committed, with a
  deterministic fallback when Gemini is missing, times out, or errors.
- Commentary is stored on its delivery and replayed after migration `001`.
- Ask the Match uses stored ball rows for numeric statistics. Gemini may
  classify the question, but the response's numbers are assembled from SQL;
  unsupported questions receive an explicit limitation response.
- Chat moderation fails closed with HTTP 503 if Gemini is unavailable or
  returns an invalid moderation response. A Gemini classification is not a
  guarantee of perfect moderation.
- Simulator player names and outcomes are synthetic. This application must not
  be represented as a real live-score provider.
- The simulator supports two T20 innings per cycle and continuously repeats
  cycles while the demo match is live; it does not manage multiple matches,
  overs formats, or real-world scoring corrections.

## Tests, build and audit

```sh
cd server && npm test -- --run
cd server && npm test -- --run src/services/websocket.test.js --reporter=verbose --silent=false
cd client && npm run build
cd client && npm run lint
cd server && npm audit
cd client && npm audit
```

Server tests cover scoring helpers, JWT middleware, exact health/auth response
shapes, match-ball history, admin-only simulator control, prediction locking,
chat moderation/rate-limit responses, and ordered WebSocket replay. The
WebSocket test opens 50 local clients, replays 1,005 mocked historical balls,
broadcasts ten live balls, and checks delivery order, duplicates, omissions,
latency, and reconnect replay. It uses a mocked database and is not a load test
of a running backend, PostgreSQL, or a production network.

The WebSocket implementation tracks clients in one process and broadcasts to
each matching socket in-process. Its historical replay and balls API have no
page limit, and there is no tested slow-client backpressure policy. Therefore
the current test results do not establish support for 100,000 concurrent fans.
That scale requires a staging load test and likely shared event fanout across
workers, bounded/recoverable history delivery, and explicit backpressure.

## Deployment notes

Deployment has not been performed. Before deployment:

1. Apply the schema SQL and additive migration to the intended PostgreSQL
   database, and provision the `demo` match (or add a real feed separately).
2. Configure a trusted PostgreSQL CA instead of disabling certificate
   verification.
3. Replace the local Vite proxy with a same-origin reverse proxy for `/api` and
   `/ws`, or otherwise configure the frontend and backend origins together.
4. Restrict CORS and WebSocket origins to the deployed frontend.
5. Configure a strong JWT secret and Gemini key in the deployment secret
   manager.
6. Run the complete integration and browser test matrix against a staging
   database before releasing.

This project is not currently deployment-ready: the database TLS certificate
is not verified, and end-to-end tests are incomplete.
