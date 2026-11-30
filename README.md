# TradeFlow

**Making Financial Markets Accessible Through Voice AI**

TradeFlow is a voice-first financial access platform for Indian retail investors. It combines a visual investing dashboard (markets, screener, mutual funds, IPOs, portfolio analytics, and broker console) with a multilingual conversational AI assistant supporting English, Hindi, Hinglish, Kannada, Marathi, Gujarati, and Tamil. Text remains available when speech services are unavailable, and every financial action requires explicit user approval.

- **Primary Market:** India (NSE / BSE)
- **Stack:** React 18 + TypeScript + Vite (`src/`), Python 3.12 + FastAPI (`backend/`), PostgreSQL 16 / Supabase
- **Product Brief:** [TradeFlow PRD](TradeFlow_PRD_v1.6_Stock_Page_Translation_Routing.md)
- **Team Split & Build Plan:** [Build Plan PDF](TradeFlow%20%E2%80%93%202-Day%20Build%20Plan%20%26%20Team%20Split.pdf)
- **Security Architecture:** [`docs/SECURITY.md`](docs/SECURITY.md)

---

## Architecture Overview

TradeFlow runs as a **FastAPI modular monolith** serving both the REST API (`/api/*`) and the built React SPA (`dist/`) on a single origin in production (Render), and as a 3-container stack (`postgres`, `backend`, `frontend`) in local Docker Compose.

### Voice & AI Pipeline
1. **Speech-to-Text (STT)**:
   - **Primary:** Fine-tuned `bodhan-ai/indic-transcribe-core` (**Nivesh**) deployed on **Modal.com** (`NIVESH_TRANSCRIBE_URL` with Modal Proxy Auth). Automatically detects spoken language in `Auto-detect` mode.
   - **Backup:** **Sarvam AI STT** (`https://api.sarvam.ai/speech-to-text`, `saarika:v2.5`) if Modal fails or is unconfigured.
   - **Client Fallback:** Browser **Web Speech API** (`SpeechRecognition`) and typed input.
2. **Multilingual Translation & TTS**:
   - **Translation:** **Sarvam AI** (`mayura:v1`) for translating non-English queries/replies while preserving numbers and tickers.
   - **Speech Output (TTS):** **Sarvam AI TTS** (`bulbul:v4-flash`) → **Windows SAPI** → **Browser `SpeechSynthesis`**.
3. **AI Orchestrator & Guardrails (`agent.py` + `ai_voice.py`)**:
   - **LLM:** **Pollinations AI** (`https://gen.pollinations.ai/v1`, `openai/gpt-5.4-nano`) with **multi-turn conversation history** (last 6 turns), code-mixed Indian language understanding (Hinglish/Kanglish/Tanglish), and **10 allowlisted tools** (live quotes, company profile, Indian RSS news, portfolio summary/mutations, review-only order preview, alert draft, glossary, navigation).
   - **Safety Rules:**
     - Deterministic number normalizer (`lakh`, `crore`, `das`, Unicode digits) and **trade negation guard** (`"Do not buy..."` never prepares an order).
     - AI **only prepares** reviewable previews; it **never** executes trades directly.
     - Hands-free voice orders require explicit password unlock and spoken confirmation.
   - **Zero-Key Transparency:** When API keys are omitted (e.g., default `docker compose up`), TradeFlow displays an informative **"API Key Not Configured"** popup in the UI and a 2–3 line explanation in API responses instead of fabricating answers.

### Trading Core & Financial Safety (`backend/app/`)
- **Auth & Tenant Isolation (`auth/`)**: Argon2id password hashing, `HttpOnly` `SameSite=Lax` session cookies, `X-CSRF-Token` validation on all state-changing requests, and strict client/broker scoping.
- **Market Data (`market/`)**: 10 seeded NSE symbols with 365-day OHLCV candles, Contract 1 `DataEnvelope` (`value`, `currency`, `source`: `live`/`delayed`/`cached`/`demo`, `as_of`, `status`), optional `yfinance` + Indian RSS feeds (Economic Times, Moneycontrol, LiveMint) with 60s cache.
- **Portfolio (`portfolio/`)**: Pure-Python `Decimal` arithmetic (`NUMERIC(18,2)`, never floats) for holdings valuation, invested capital, P/L, and allocation %.
- **Order Engine & Ledger (`orders/`)**: State machine (`PENDING_APPROVAL` → `APPROVED` → `FILLED` / `REJECTED` / `EXPIRED`), 5-minute expiry (`410 Gone`), SHA-256 `payload_hash` + `version` lock (`409 Conflict`), PostgreSQL-backed `Idempotency-Key`, atomic simulated fill, and append-only `ledger_entries`.
- **Conditional Rules (`rules/`)**: FastAPI lifespan `asyncio` background evaluator (every 30s) that skips stale/unavailable data, prevents double-fires, and writes `notifications`.
- **Broker Console (`broker/`)**: Linked-client request queue, dual-approval (`["CLIENT", "BROKER"]`), and approve/reject actions.
- **Audit & Outbox (`audit/`)**: Append-only `audit_events` with SHA-256 hash chaining (`/api/audit/verify`) and `outbox_events` table (Phase 2 seam for Kafka/RabbitMQ).

---

## Repository Layout

```text
backend/
  app/
    auth/           Registration, login, sessions, CSRF, hands-free unlock, tenant guards
    market/         Indices, stocks, 1D-1Y history, indicators, watchlists, quote envelopes
    portfolio/      Pure-Decimal portfolio calculations & voice-synced portfolio APIs
    orders/         Previews, idempotent approvals/rejections, simulated fills, ledger
    rules/          Conditional price alerts and lifespan asyncio evaluator
    broker/         Broker-scoped client list, request queue, dual approvals
    notifications/  User alert & order notifications
    audit/          Append-only SHA-256 hash-chained audit log & verification
    core/           Config, SQLAlchemy models/DB (with Supabase SSL), security, demo seed
    ai_voice.py     Assistant, glossary, Nivesh/Sarvam STT & TTS, negation/number guards
    agent.py        Pollinations/Anthropic tool schemas, allowlist, multi-turn agent loop
    providers.py    Nivesh (Modal), Sarvam, Pollinations, Windows TTS, yFinance, RSS adapters
    limits.py       Per-client rate limiting
  tests/            Platform flow, provider adapters, guardrails, screener, 60-case voice matrix
src/                Root React + TypeScript + Vite SPA
  voice/            Floating VoiceAssistant, Markdown renderer, LanguageSelector, API-key popup
  portfolio/        Portfolio analytics & interactive performance chart
  screener/         Stock screener & intraday views
  market/           Market board & IPO views
  funds/            Mutual funds explorer
  learn/            Financial glossary & learning modules
  broker/           Broker workspace UI
infra/modal/        Modal.com deployment script for Nivesh STT (nivesh_modal.py)
docs/               SECURITY.md, UI_SPEC.md, voice-testing.md, nivesh-modal.md
docs/model-artifacts/ Custom fine-tuned Whisper-Small LoRA & merged model specs/configs
docker-compose.yml  Local 3-container stack (postgres + backend + frontend)
```

---

## Environment Configuration (`.env`)

Copy `.env.example` to `.env` in the repository root. Never commit real secret keys or database passwords to Git.

```env
# TradeFlow Environment Configuration
# Copy to .env for local overrides (or paste into Render's "Add from .env").
# App MUST start cleanly with zero API keys!

# Runtime (for Render deployment)
PYTHON_VERSION=3.12.7

# Database (Default: local Docker Postgres. For Render/Supabase, use your Session Pooler URI)
DATABASE_URL=postgresql://postgres.etsrmaqbumdayqbvemkh:kHzpOaqg64BvDGnK@aws-0-ap-south-1.pooler.supabase.com:5432/postgres
# DATABASE_URL=postgresql://postgres.<PROJECT_REF>:<DB_PASSWORD>@aws-0-<REGION>.pooler.supabase.com:5432/postgres?sslmode=require
POSTGRES_USER=tradeflow
POSTGRES_PASSWORD=tradeflow
POSTGRES_DB=tradeflow

# Security (change SECRET_KEY in production; add your Render URL to CORS_ORIGINS)
SECRET_KEY=trade-flow-kajbhdk232jab323jkdak789327986kjg354k34hk5g43hk5gkh3g4hk5
SESSION_COOKIE_NAME=tradeflow_session
CORS_ORIGINS=http://localhost:5173,http://localhost:3000

# Market Data (Demo seeded data is default; set true to enable yfinance with 60s cache)
ENABLE_YFINANCE=false

# Optional AI & Voice Keys (Pollinations works without a key; add Sarvam key for TTS)
ENABLE_POLLINATIONS=true
POLLINATIONS_API_KEY=
POLLINATIONS_MODEL=openai
POLLINATIONS_BASE_URL=https://text.pollinations.ai/openai
ANTHROPIC_API_KEY=
ANTHROPIC_MODEL=claude-sonnet-5-5
SARVAM_API_KEY=sk_16up96f3_0wEzrYwy1gKtJLGaZWgtxIXX
SARVAM_TTS_MODEL=bulbul:v4-flash
SARVAM_TTS_SPEAKER=shubh_enhi_ads
WISPR_API_KEY=
NIVESH_TRANSCRIBE_URL=https://marmikjain5--tradeflow-nivesh-niveshservice-transcribe.us-east.modal.run
MODAL_PROXY_TOKEN_ID=wk-QJ8scWbI1m80RXZnM6Sjyc
MODAL_PROXY_TOKEN_SECRET=ws-yExPMzCflpt5Re1gRskDMW
NIVESH_TRANSCRIBE_TIMEOUT_SECONDS=180
```

---

## Running Locally

### Option 1: Docker Compose (Recommended — Starts With Zero Keys)
```powershell
Copy-Item .env.example .env
docker compose up --build
```
- **Frontend:** `http://localhost:5173`
- **Backend API & Swagger Docs:** `http://localhost:8000/docs`

### Option 2: Without Docker (Using Local Python + Node + Supabase)
```powershell
# Terminal 1 (Backend)
pip install -r backend/requirements.txt
cd backend
uvicorn app.main:app --reload --port 8000

# Terminal 2 (Frontend)
npm ci
npm run dev
```

### Seeded Demo Credentials
| Role | Email | Password |
|---|---|---|
| Demo Client | `demo@tradeflow.in` | `Demo1234!` |
| Demo Broker | `broker@tradeflow.in` | `Broker1234!` |
| Broker Clients | `client1@tradeflow.in`, `client2@tradeflow.in` | `Client1234!` |

---

## Deploying to Production (Render + Supabase)

1. **Database (Supabase):** Create a project and copy the **Session Pooler** URI (port `5432`). `backend/app/core/db.py` automatically normalizes `postgres://` and enforces `sslmode=require`.
2. **Web Service (Render):**
   - **Language:** `Python 3` (Root Directory: `./`)
   - **Build Command:** `pip install -r backend/requirements.txt`
   - **Start Command:** `cd backend && uvicorn app.main:app --host 0.0.0.0 --port $PORT`
   - **Environment:** Paste your `.env` variables above. FastAPI automatically serves `dist/` on `/` and `/api/*` on the same origin.

---

## Tests & Verification

```powershell
# Backend test suites
pytest backend/tests/test_person_a_flow.py -v
pytest backend/tests/test_guardrails.py backend/tests/test_screener_metrics.py -v

# Frontend TypeScript & Vite production build
npm run build
```
