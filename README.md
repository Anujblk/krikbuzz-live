# 🏏 Krikbuzz Live

**A Real-Time Cricket Match Centre with AI-Powered Features**

Krikbuzz Live is a full-stack cricket match-centre application that brings together live scores, ball-by-ball commentary, over predictions, leaderboards, fan chat and AI-powered match assistance.

Built using React, Node.js, Express, PostgreSQL and WebSockets, the application demonstrates real-time event processing, persistent match data, authentication, and AI integration.

> **Important:** Cricket data is simulated. The application currently uses an internal match simulator and does not consume a third-party live cricket data provider.

## 🚀 Live Application

| Component | Link |
|---|---|
| Live Frontend | https://krikbuzz-live-nine-hazel.vercel.app/ |
| Backend API | https://krikbuzz-live-pr07.onrender.com |
| GitHub Repository | https://github.com/Anujblk/krikbuzz-live |

The backend may take some time to respond after inactivity because the Render service uses a free-tier deployment.

## ✨ Features

### 1. Real-Time Scoreboard
- Continuously updating cricket scores.
- Ball-by-ball match events.
- Live commentary updates.
- Match and innings information.

### 2. WebSocket Communication
- Persistent WebSocket connections.
- Real-time event broadcasting.
- Increasing sequence numbers for match events.
- Automatic reconnection with exponential backoff.
- Historical event replay after disconnection.
- Sequence-gap recovery using persisted PostgreSQL records.

### 3. Authentication and Authorization
- User registration and login.
- Password hashing using bcrypt.
- JWT-based authentication.
- Fan and administrator roles.
- Protected backend endpoints.

### 4. Over Predictions and Leaderboard
- Predict total runs scored in an upcoming over.
- Three prediction buckets: 0–5, 6–10 and 11+.
- Backend validation and prediction locking.
- Duplicate prediction prevention.
- Points-based leaderboard.

**Prediction scoring:**

| Result | Points |
|---|---:|
| Correct bucket | 10 |
| Adjacent bucket | 3 |
| Incorrect bucket | 0 |

### 5. Fan Chat and Moderation
- Match-specific fan discussion.
- Authenticated message submission.
- Gemini-powered content moderation.
- Rate limit of five messages per user within ten seconds.
- Rejected messages return HTTP 422.
- Rate-limited requests return HTTP 429.
- Moderation service failures return HTTP 503.

### 6. AI-Powered Features

**AI Commentary**
- Generates natural-language commentary for match events.
- Commentary is associated with its ball sequence.
- Generated commentary is persisted.
- Deterministic fallback when Gemini is unavailable or fails.

**Ask the Match**
- Allows users to ask natural-language questions about match information.
- Uses stored match data for numeric statistics.
- Gemini assists with question classification.
- SQL-based calculations provide numerical results.
- Unsupported questions receive an explicit limitation response.

## 🛠️ Technology Stack

| Layer | Technology |
|---|---|
| Frontend | React 19 |
| Build Tool | Vite 8 |
| Backend | Node.js |
| API Framework | Express 5 |
| Database | PostgreSQL (Supabase) |
| Database Client | pg |
| Real-Time Communication | WebSocket (ws) |
| Authentication | JWT |
| Password Security | bcrypt |
| AI Integration | Google Gemini |
| Testing | Vitest, Supertest |
| Frontend Hosting | Vercel |
| Backend Hosting | Render |
| Version Control | Git and GitHub |

## 🏗️ Project Architecture

```text
krikbuzz-live/
│
├── client/
│   ├── src/
│   │   ├── App.jsx
│   │   └── services/
│   │       └── api.js
│   └── vite.config.js
│
├── server/
│   ├── src/
│   │   ├── app.js
│   │   ├── controllers/
│   │   ├── middleware/
│   │   ├── services/
│   │   └── utils/
│   │
│   └── migrations/
│
├── README.md
├── ARCHITECTURE.md
├── .gitignore
└── vercel.json
```

### System Overview

```text
             React + Vite Frontend
                       |
              +--------+--------+
              |                 |
           REST API          WebSocket
              |                 |
              +--------+--------+
                       |
                Express Backend
                       |
          +------------+------------+
          |            |            |
      Controllers  Middleware    Services
          |            |            |
          |        JWT / Roles   Simulator
          |                       Gemini
          |                       WebSocket
          |
          +------------+------------+
                       |
                PostgreSQL
                  Supabase
```

For detailed architecture, database design, event flow, authentication and deployment decisions, see **[ARCHITECTURE.md](./ARCHITECTURE.md)**.

## 📦 Prerequisites

Before running the project locally, install:

- Node.js 20.19+ or 22.12+
- npm
- PostgreSQL database (Supabase is used in this project)
- Google Gemini API key

## ⚙️ Local Installation

### 1. Clone the repository

```bash
git clone https://github.com/Anujblk/krikbuzz-live.git
cd krikbuzz-live
```

### 2. Configure the backend

```bash
cd server
npm ci
```

Create a `.env` file inside the `server` directory:

```env
PORT=5001
DATABASE_URL=postgresql://...
JWT_SECRET=your_long_random_secret
GEMINI_API_KEY=your_gemini_api_key
```

Never commit real credentials or environment files