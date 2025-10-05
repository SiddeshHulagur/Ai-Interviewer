# AI Interviewer (MERN + Gemini)

## Author

Principal Developer: **Siddesh Hulagur**  
Feel free to reach out for collaboration or feedback. (Add GitHub / LinkedIn links here if you wish.)

A full‑stack AI powered technical & behavioral interview assistant providing:

- Multi‑stage conversational interviewing (behavioral, technical question, technical evaluation)
- Dynamic prompt engineering with adaptive follow‑ups
- Code execution & (future) evaluation stubs (JS sandbox now; Judge0 / CodeSandbox integration hooks)
- Session persistence & final rubric generation
- Password based auth (register / login / logout / change / reset)
- Optional streaming responses & video / voice UI (frontend)
- Secure production‑ready Express configuration (rate limiting, helmet, CORS allow‑list, JWT cookie auth)
- Deterministic offline/test fallbacks when AI key absent
- Fully automated Jest + Supertest API test suite (green)

---

## Contents

1. Quick Start
2. Environment Variables
3. Architecture Overview
4. Backend (API) Details
5. Authentication Flow
6. Interview Lifecycle & Data Model
7. Prompt Engineering Strategy
8. Code Execution Path
9. Validation & Error Handling
10. Testing Strategy
11. Production Build & Deployment Notes
12. Security Considerations
13. Roadmap / Future Enhancements
14. Troubleshooting
15. License

---

## 1. Quick Start

Prerequisites: Node.js 18+, MongoDB Atlas URI (or local Mongo), optional Google AI Studio key.

```bash
# Install root + frontend dependencies
npm install
npm --prefix frontend install

# Create .env (see section 2)
# Run concurrent API + Vite dev servers
npm run dev
```

URLs:

- Frontend: <http://localhost:5173/>
- Health:   <http://localhost:5001/api/health>

If `GEMINI_API_KEY` is unset the system uses offline canned responses enabling UI development without external calls.

---

## 2. Environment Variables

Root `.env` example:

```env
PORT=5001
MONGO_URI=mongodb+srv://<user>:<pass>@cluster0.xxxxx.mongodb.net/ai-interviewer?retryWrites=true&w=majority
# Optional separate test DB
MONGO_URI_TEST=
JWT_SECRET=change-me
GEMINI_API_KEY=your-google-ai-studio-key
GEMINI_MODEL=gemini-1.5-flash-latest
GEMINI_API_VERSION=v1beta
GEMINI_BASE_URL=https://generativelanguage.googleapis.com
GEMINI_TIMEOUT_MS=10000
# Optional future integrations
JUDGE0_API_URL=
JUDGE0_RAPIDAPI_KEY=
JUDGE0_RAPIDAPI_HOST=
CODESANDBOX_API_KEY=
CORS_ORIGINS=http://localhost:5173
VITE_API_BASE_URL=
```

Notes:

- Leave `GEMINI_API_KEY` blank for offline fallback (tests override to blank automatically).
- `GEMINI_MODEL` is optional; provide a single model or comma-separated list (e.g. `gemini-1.5-flash-latest,gemini-pro`) to control fallback order. The backend now auto-discovers available Gemini models and falls back through a safe default list if the first choice is unavailable.
- `GEMINI_API_VERSION`, `GEMINI_BASE_URL`, and `GEMINI_TIMEOUT_MS` are optional overrides passed directly to the Google SDK. Use them if your key only has access via a different API version/endpoint or you need shorter request timeouts. Leave them blank to use library defaults (`v1beta`, public endpoint, no timeout).
- You can paste a full Gemini REST URL (for example the one shown in Google AI Studio) into `GEMINI_BASE_URL`; the server trims `/models/...` and `:generateContent` suffixes automatically and will infer the API version segment when present. When using Vertex AI, set `GEMINI_MODEL` to the full resource name (`projects/<id>/locations/<region>/publishers/google/models/...`).
- `VITE_API_BASE_URL` is used by the Vite frontend when deployed separately (e.g., on Vercel). Point it to your backend origin such as `https://ai-interviewer.onrender.com`. Leave blank for same-origin dev/Render single-service deploys.
- Provide `MONGO_URI_TEST` for isolated test database.

---

## 3. Architecture Overview

Layered MERN:

- React (Vite) SPA client (Tailwind UI, voice/video components).
- Node/Express API (`server.js`) with modular routers: interview + auth.
- MongoDB (Mongoose) for persisting `User` & `InterviewSession` documents.
- AI Integration: Google Generative AI (Gemini) through `@google/generative-ai` with dynamic prompt assembly.
- Validation: Central Zod schemas in `utils/validation.js` enforced per route middleware.
- Testing: Jest + Supertest (API) with deterministic offline AI and deterministic password reset token exposure.

---

## 4. Backend (API) Details

Key files:

- `server.js` – Express bootstrap, security middleware, Mongo connection, static build serving in production.
- `routes/interviewRoutes.js` – Conversation, streaming, finalize, code eval, session management endpoints.
- `controllers/interviewController.js` – Orchestrates prompt generation, AI calls (with fallback), final rubric assembly.
- `routes/authRoutes.js` – Register, login, logout, me, change password, request/reset password.
- `utils/*` – Prompt construction, code execution, validation.

Security Middleware:

- Helmet (CSP disabled for dev simplicity, adjust for prod)
- Rate limiting (120 req/min under `/api/`)
- CORS origin allow‑list via `CORS_ORIGINS`
- httpOnly JWT cookie (`auth`)

Health Endpoint: `/api/health` returns service + feature flag status.

---

## 5. Authentication Flow

- Registration (/register) -> validates email/password -> bcrypt hashed -> JWT issued cookie.
- Login (/login) -> bcrypt compare -> new JWT cookie.
- Logout (/logout) -> clears cookie.
- Authenticated fetch (/me) via cookie.
- Change Password (/change-password) requires current password.
- Password Reset: request issues random 24‑byte token (SHA‑256 stored). Token is logged (and returned as `testToken` only in test env) then validated by `/reset-password` (expires in 30 minutes).

Cookie Settings: httpOnly, sameSite=lax, `secure` when `PRODUCTION` flag set.

---

## 6. Interview Lifecycle & Data Model

### InterviewSession Schema

```text
userId (string)
interviewState { stage: 'behavioral' | 'technical-question' | 'technical-evaluation', role?, experience?, difficulty? }
conversationLog: [{ speaker: 'user'|'ai', text, timestamp }]
finalReport (string?)
```
Flow:

1. `POST /api/interview/converse` – creates or updates active session (no finalReport set) & logs user + AI messages.
2. Stage transitions are client driven by sending updated `interviewState`.
3. `POST /api/interview/finalize` – generates narrative + rubric (+ marks session finalized by setting `finalReport`).
4. Additional endpoints: `code-eval`, `code-evaluate`, `end-session`, `list`, `get`, `delete`, `rename`, `start`.

Sessions are lazily created per `userId`, automatically re‑used until finalized.

---

## 7. Prompt Engineering Strategy

Dynamic prompt from `constructDynamicPrompt` merges:

- Master interviewer persona (Principal Engineering Manager)
- Stage‑specific module (behavioral STAR coaching or technical reasoning)
- Rolling transcript (prefixed by Candidate / Interviewer roles)
- Context: role, experience, difficulty
- Latest user input

Constraints: ground responses in user’s answer, concise phrasing, single follow‑up question, adaptive hints if stuck.

---

## 8. Code Execution Path

`utils/codeExecutor.js` supports:

- JavaScript: sandboxed via Node `vm` (no access to process / require / Buffer) capturing `console` output.
- Python / Java: planned; attempts Judge0 first when `JUDGE0_API_URL` is set, otherwise returns guidance / stub.
- Future: CodeSandbox integration stubbed (`executeInCodeSandbox`).

API endpoints:

- `POST /api/interview/code-eval` (simple exec)
- `POST /api/interview/code-evaluate` (AI rubric/JSON structured evaluation referencing last technical prompt)

---

## 9. Validation & Error Handling

Zod schemas in `validation.js` parse/validate request bodies. Errors return HTTP 400 with structured details. Controllers wrap logic in try/catch logging errors (non‑test) and responding with 500 + diagnostic message.

Key request schema fields:

- Converse: userInput (string), optional history (≤200), interviewState (stage enum), userId (restricted pattern)
- Finalize: userId required
- CodeEval / CodeReview / CodeEvaluate: language enums + code length limits

---

## 10. Testing Strategy

Jest + Supertest test suites (`/tests`):

- `health.test.js` – service health
- `auth.test.js` – register/login/me
- `passwordReset.test.js` – end‑to‑end reset (token returned in test env)
- `interview.flow.test.js` – multi‑stage conversation + finalize (offline AI fallback)

Determinism:

- AI disabled via clearing `GEMINI_API_KEY` in `jest.setup.js`.
- Reset tokens captured directly from JSON response `testToken`.
- Tests run `--runInBand` to avoid race conditions with shared `userId`.

---

## 11. Production Build & Deployment Notes

Build frontend: `npm run build:client` then start server with `NODE_ENV=production node backend/server.js` (serves `frontend/dist`).

Recommended extras before production:

- Add robust CSP via Helmet
- Enable HTTPS / proxy TLS termination
- Configure logging aggregation (e.g., Winston + CloudWatch / Stackdriver)
- Add request ID middleware & structured JSON logs
- Replace password reset console logging with email/SMS integration

### Deploy to Render (One service)

This repo is configured to deploy as a single Node web service on Render that builds the Vite frontend and serves it from Express.

1) Push this repo to GitHub.
2) In Render Dashboard: New → Web Service → Connect the repo.
3) Set UI fields:
	- Root Directory: leave blank (repo root)
	- Build Command: `npm install && npm run build`
	- Start Command: `npm run start`
	- Health Check Path: `/api/health`
4) Environment variables (copy from `.env.example`):
	- `MONGO_URI` = your Atlas URI
	- `GEMINI_API_KEY`, `GEMINI_TTS_API_KEY` (optional)
	- `CODESANDBOX_API_KEY` (optional)
	- `NPM_CONFIG_PRODUCTION` = `false` (ensures Vite/devDeps are present during build)
	- (Optional) `PRODUCTION` = `1` to mark cookies as `secure`
	- Omit `PORT` (Render sets it automatically)
	- `CORS_ORIGINS` only if hosting the frontend on a different domain (not needed for single-service deploy)
5) Deploy. After build completes, open the Render URL.

Notes:
- The API health endpoint is available at `/api/health` and includes `hasFrontendDist` to verify the SPA build exists.
- In production, Express serves `frontend/dist` for the SPA.

Resume link: use the Render URL (e.g., `https://ai-interviewer.onrender.com`). Optionally add a QR code in your resume header.

---

## 12. Security Considerations

- JWT in httpOnly cookie mitigates XSS token theft
- Rate limiting guards brute force
- Passwords hashed with bcrypt (10 salt rounds) – tune cost factor if needed
- Avoid leaking presence of accounts in password reset flow (returns 200 either way)
- Validation prevents oversized payloads; body size limited to 1mb
- Sandbox JS execution isolates environment (but still review before production multi‑tenant use)

---

## 13. Roadmap / Future Enhancements

| Area | Enhancement |
|------|-------------|
| AI | Streaming unify across all endpoints; add temperature controls per stage |
| Auth | Email verification, OAuth re‑enable, audit logging |
| Code | Judge0 integration for Python/Java, resource limits instrumentation |
| Sessions | Pagination & archival, analytics dashboards |
| Frontend | Rich rubric visualization, diff views for code iterations |
| Observability | Metrics (Prometheus), tracing (OpenTelemetry) |
| Security | CSP hardening, dependency SCA pipeline, secret rotation automation |
| Performance | Caching static prompts, connection pooling diagnostics |

---

## 14. Troubleshooting

| Issue | Cause | Fix |
|-------|-------|-----|
| 404 streaming error for `models/gemini-1.5-flash` | Region/API version without that model | Either set `GEMINI_MODEL` to a known-good option or rely on auto discovery (defaults cascade through `gemini-1.5-flash-latest`, `gemini-1.5-pro`, `gemini-1.0-pro`, `gemini-pro`) |
| 500 on AI endpoints | Missing GEMINI_API_KEY | Set key or rely on offline fallback |
| Password reset 400 | Token expired / mismatch | Re‑request token; ensure within 30 min |
| Tests hang | Open Mongo connection | Ensure jest uses provided setup (already handled) |
| CORS error | Origin not allowed | Add origin to CORS_ORIGINS env |
| Code eval unsupported | Judge0 not configured | Set JUDGE0_API_URL or use JS only |

Windows Port Conflict:

```powershell
Get-Process node -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
npm run dev
```

---

## 15. License

Internal project / Proprietary (add appropriate license text here).

---
Generated documentation reflects current codebase (tests passing, AI offline fallback supported). Update sections as you add new features.
