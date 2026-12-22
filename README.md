# Cadence

**Cadence** is an AI-powered SaaS that writes and publishes posts to X (Twitter) for a specific niche on a schedule — every 3–4 hours by default. You can review every post before it goes out (**manual approval**) or let Cadence run on **full autopilot**. It ships with secure accounts, a persistent database, a crash-safe background scheduler, duplicate protection, retry handling, and a responsive editorial dashboard.

**Repository:** [github.com/moedjaz/cadence](https://github.com/moedjaz/cadence) · **Author:** [Abdullah Ejaz — @moedjaz on X](https://x.com/moedjaz)

![Cadence landing page](docs/screenshots/landing-hero.png)

> **Current verification status:** everything in this repository is tested locally with **simulated X publishing** and the **built-in demo AI writer** (64 automated tests + browser E2E against Chrome). Real X OAuth/publishing and real AI providers are implemented but have only been verified against mocked HTTP responses — no live X account or AI key was connected while building this. No public deployment has been made. See [Connecting real X](#connecting-a-real-x-account) and [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

---

## What it does

- **Accounts & onboarding** — email/password signup with scrypt hashing, 30-day HttpOnly sessions, CSRF protection, rate limiting, and a four-step onboarding flow with live voice preview.
- **Niche-aware AI writing** — niche, audience, keywords, tone, style, personality, intensity, language, emoji/hashtag level, custom instructions, and a post-length slider (11–264 characters, aiming for a range around your target rather than an exact count) shape every draft. Supports OpenAI, OpenRouter, Anthropic, Gemini, any OpenAI-compatible endpoint, and a built-in demo writer.
- **3 free generations, then bring your own key** — each account gets 3 AI drafts on the server's key, counted per account in the database and enforced in both the API and the scheduler. After that generation returns `402 FREE_GENERATIONS_EXHAUSTED` ("You've used your 3 free generations. Connect your own AI API key to continue."), autopilot pauses instead of retrying, and the account connects its own Gemini / OpenAI / OpenRouter / Anthropic key in Settings. Personal keys are verified with the provider, encrypted with AES-256-GCM, used only for that account's generations, and never returned to the browser.
- **Two publishing modes** — *Manual approval* stages AI drafts for approve/edit/reject before publishing; *Full autopilot* writes, queues, and publishes automatically on schedule.
- **Reliable scheduler** — a background worker (embedded or standalone) ticks every 10 seconds, claims due work atomically, generates fresh posts, publishes them, refreshes X tokens, and backs off cleanly on errors.
- **Publishing safety** — weighted 280-character validation, exact + near-duplicate detection, no blind republishing of uncertain requests, retry with backoff, auto-pause on revoked X auth, and queue cancellation on disconnect.
- **Dashboard & content library** — next-run countdown, 14-day activity chart, pending preview, workspace stats, tabs for pending / queue / published / needs-attention / archived, manual composer, live **word counts** on every card, composer, and edit modal, and edit/approve/reject/retry/cancel actions.
- **Real X integration** — OAuth 2.0 Authorization Code + PKCE with encrypted refresh tokens stored server-side; tokens never reach the browser.
- **Demo mode** — "Explore live demo" creates an isolated demo workspace with seeded content, a simulated X account, and the demo writer so the product can be evaluated without any external credentials. Demo accounts are purged automatically after 7 days.

| Overview | Content queue |
| --- | --- |
| ![Overview](docs/screenshots/overview.png) | ![Content](docs/screenshots/content.png) |

| Schedule | Mobile |
| --- | --- |
| ![Schedule](docs/screenshots/schedule.png) | ![Mobile](docs/screenshots/mobile.png) |

---

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    SPA["React 19 + Vite SPA<br/>Dashboard · Onboarding · Content"]
  end

  subgraph "apps/api — Hono"
    API["REST API<br/>sessions · CSRF · rate limits"]
    STATIC["Static SPA host + CSP"]
    EMBED["Optional embedded worker"]
  end

  subgraph "packages/core"
    GEN["AI writer<br/>provider adapters + prompts"]
    TICK["Scheduler tick<br/>claim · generate · publish · retry"]
    XAPI["X API client<br/>OAuth PKCE · token refresh · POST /2/tweets"]
  end

  subgraph "packages/db — Drizzle"
    PG[("PostgreSQL<br/>production")]
    PGL[("PGlite file<br/>local dev")]
  end

  subgraph External
    LLM["AI provider<br/>OpenAI / Anthropic / Gemini / OpenRouter"]
    X["X API v2"]
  end

  SPA -->|"fetch /api (cookies)"| API
  SPA -.->|"served by API in production"| STATIC
  API -->|"SQL"| PG
  API -.-> PGL
  API -.-> EMBED
  EMBED --> TICK
  subgraph "apps/worker — npm run worker"
    W["Standalone worker loop"]
  end
  W --> TICK
  TICK -->|"request drafts"| GEN
  TICK -->|"queue / publish"| XAPI
  GEN -->|"HTTPS"| LLM
  XAPI -->|"HTTPS"| X
  TICK -->|"atomic claims & state"| PG
```

### Tech stack

| Layer | Choice |
| --- | --- |
| Frontend | React 19, Vite 7, TypeScript, Tailwind CSS 4, React Router 7, TanStack Query, sonner, lucide-react, local Inter & Instrument Serif fonts |
| Backend | Node.js 20+, Hono 4, Zod validation, `@hono/node-server` |
| Worker | `apps/worker` standalone loop or embedded scheduler (same `runTick` code) |
| Database | PostgreSQL in production; embedded PGlite file for zero-setup local dev; Drizzle ORM + SQL migrations |
| Auth | Custom email/password sessions (scrypt + SHA-256-hashed session tokens in HttpOnly cookies) |
| Security | AES-256-GCM encrypted X tokens, origin/CSRF checks, security headers + CSP, in-memory rate limits, body-size limits |
| AI | OpenAI, OpenRouter, Anthropic, Gemini, custom OpenAI-compatible, demo writer |
| Tests | Vitest: 64 tests across core logic, scheduler/publisher, config, and API integration |

### Monorepo layout

```text
cadence/
├─ apps/
│  ├─ api/         Hono REST API + production SPA host + optional embedded worker
│  ├─ worker/      Standalone scheduler process (npm run worker)
│  └─ web/         React/Vite SPA (landing, auth, onboarding, dashboard)
├─ packages/
│  ├─ core/        Config, crypto, AI providers, X client, scheduler/publisher, validation
│  └─ db/          Drizzle schema, Postgres/PGlite client, embedded migrations
├─ docs/           Architecture, deployment, screenshots
├─ Dockerfile      Multi-stage production image
├─ docker-compose.yml  App + worker + PostgreSQL
├─ render.yaml     Render Blueprint (web + worker + Postgres)
└─ .env.example    Every supported environment variable
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the data model, tweet state machine, scheduler internals, and security model.

---

## Quick start (local)

**Prerequisites:** Node.js 20+ and npm. No database or API keys are required for demo mode.

```bash
git clone https://github.com/moedjaz/cadence.git
cd cadence
npm install
cp .env.example .env      # optional for demo mode
npm run dev               # API on :8787, Vite web on :5173
```

Open **http://localhost:5173**, click **Explore live demo**, or create an account. In demo mode the API uses:

- embedded **PGlite** at `apps/api/data/pglite` (no Postgres needed),
- the **demo AI writer**,
- a clearly labelled **simulated X account** for publishing.

```bash
npm run build             # build the production SPA
npm start                 # serve API + built SPA on http://127.0.0.1:8787
```

The API serves `apps/web/dist` when present, so a single process can run the whole app locally. For the full production topology see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

### Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Run API (`tsx watch`) and Vite dev server together |
| `npm run dev:api` / `npm run dev:web` | Run one side only |
| `npm run build` | Typecheck + build the web SPA into `apps/web/dist` |
| `npm start` | Start the API (serves the SPA when built) |
| `npm run worker` | Start the standalone scheduler worker |
| `npm test` | Run all 64 Vitest tests |
| `npm run typecheck` | Typecheck every workspace |
| `npm run db:generate` | Generate a Drizzle migration after editing the schema |

---

## Demo mode vs. real mode

| | Demo mode | Real mode |
| --- | --- | --- |
| AI writing | Built-in demo bank (10 drafts per niche, then `DEMO_EXHAUSTED`) | Configured AI provider |
| Publishing | Simulated X — marked **Simulated**, no outbound post, no fake X URL | X API v2 `POST /2/tweets` |
| X account | Simulated connection from onboarding / settings | OAuth 2.0 PKCE connect |
| Availability | Default outside production; opt in with `ENABLE_DEMO=true` | Default in production (`ENABLE_DEMO=false`) |

Demo publishing is **only** available when `ENABLE_DEMO=true` **and** either X is not configured or the account is a demo user. A real account can never silently fall back to simulated publishing when X is configured.

The **Explore live demo** button creates a fresh demo user (`Alex Rivera`) with three sample published posts, two pending drafts, one rejected draft, a 3.5-hour manual-approval schedule, and a simulated X connection. Seeded posts carry a `Sample` label until you act on them; anything you generate, edit, approve, or publish is labelled accurately.

---

## Connecting a real AI provider

Set `AI_PROVIDER` and `AI_API_KEY` (and optionally `AI_MODEL`, `AI_BASE_URL`). If `AI_PROVIDER` is omitted, Cadence uses `openai` when `AI_API_KEY` is set, otherwise `demo`.

| Provider | `AI_PROVIDER` | Default model | Default base URL |
| --- | --- | --- | --- |
| OpenAI | `openai` | `gpt-4.1-mini` | `https://api.openai.com/v1` |
| OpenRouter | `openrouter` | `openai/gpt-4.1-mini` | `https://openrouter.ai/api/v1` |
| Anthropic | `anthropic` | `claude-sonnet-4-5` | `https://api.anthropic.com` |
| Google Gemini | `gemini` | `gemini-2.5-flash` | `https://generativelanguage.googleapis.com` |
| Custom OpenAI-compatible | `custom` | `AI_MODEL` (required) | `AI_BASE_URL` (required) |

Drafts are requested as a JSON array, parsed defensively, validated against the weighted 280-character limit, and de-duplicated against recent posts.

**Free generations and user keys.** Every account gets **3 generations** on the server key (`AI_API_KEY`). The counter lives in `settings.free_generations_used`, is claimed atomically so parallel requests can't exceed the allowance, and is refunded when a provider call fails so a user never loses a credit to an outage. Once the allowance is gone and no personal key is connected, the API returns `402 FREE_GENERATIONS_EXHAUSTED` and autopilot pauses with an activity note. Users then add their own key in **Settings → AI access**, which is verified against the provider before saving, encrypted at rest, and used only for their own generations. Connecting a key does not reset the free counter, so removing a key cannot grant a fresh allowance. If a batch contains only duplicates, Cadence retries generation once with a wider angle before surfacing a clear error.

---

## Connecting a real X account

Cadence uses **OAuth 2.0 Authorization Code with PKCE** and requests these scopes:

`tweet.read tweet.write users.read offline.access`

1. Create a project and app in the [X developer console](https://console.x.com) with **OAuth 2.0** enabled.
2. Add an exact **Callback URL**:
   - Local: `http://localhost:8787/api/x/callback`
   - Production: `https://<your-domain>/api/x/callback` (or whatever you set in `X_REDIRECT_URI`)
3. Set `X_CLIENT_ID`, `X_CLIENT_SECRET`, and optionally `X_REDIRECT_URI` / `X_API_BASE_URL`. All three are read server-side only.
4. In Cadence: **Settings → X account → Connect X**, approve access, and you return to Settings with the account connected.
5. Ensure your X developer project has API credits / an active plan. As of late-2026 third-party reporting, new X developer projects are pay-per-use (roughly $0.015 per text post, more with links) with no meaningful free posting tier. Official X docs could not be fetched from this environment (HTTP 403), so confirm current pricing and automation/AI policy in the X developer portal before launching.

**How tokens are handled**

- Access and refresh tokens are encrypted with **AES-256-GCM** using `TOKEN_ENCRYPTION_KEY` and stored in `x_accounts`. Plaintext tokens never leave the server or reach the browser.
- Access tokens are refreshed automatically shortly before expiry; the rotated refresh token is persisted.
- OAuth state and the PKCE verifier are stored server-side (state is hashed), single-use, and expire after 10 minutes.
- Changing `TOKEN_ENCRYPTION_KEY` makes existing stored tokens unreadable; users see "reconnect X" and connect again.

> **Not yet live-verified:** the real OAuth callback, token refresh, and `POST /2/tweets` paths are covered by unit/integration tests with mocked X responses, but no live X app was connected during development. Budget for one end-to-end test with a real X developer account before onboarding users.

---

## Publishing behavior & safety

- **Scheduling** — 3.5h default preset, other presets, or a custom 30-minute–48-hour interval with per-user IANA timezone. Autopilot next run is scheduled from the finish time.
- **Post length & word count** — the slider in onboarding and Settings targets **11–264 characters** (default 200; X allows 280 characters per post, so the slider is in characters — roughly 2–48 words — with an approximate word equivalent shown). Cadence prompts the AI for a tolerant range around the target and prefers candidates inside it, without requiring an exact count. Every draft card, composer, and edit modal displays a live word count.
- **Manual approval** — scheduled slots generate a `pending` draft (never auto-published). Approving queues it for the worker; if the workspace has more than 8 pending drafts, scheduled generation waits instead of flooding the queue.
- **Dedupe** — exact-content hash plus Jaccard near-duplicate comparison against recent posts and the current queue. Duplicate manual posts/edits return HTTP 409 `DUPLICATE`.
- **Atomic publishing** — the worker claims a queued post by moving it to `publishing` with a conditional update; other workers cannot claim it simultaneously. A post stuck in `publishing` for over 5 minutes is recovered as an **uncertain** failure, never blindly reposted.
- **Retries** — rate limits (HTTP 429) honor `Retry-After` (fallback 5 minutes) and re-queue; non-uncertain network/server failures back off 1–10 minutes up to 3 attempts. Permanent 4xx errors fail with a readable message.
- **Uncertain outcomes** — a timeout, network drop, or 5xx after a publish request may have created a post. Cadence marks it `failed` with code `publish_uncertain` and **does not auto-retry**. Retrying from the UI requires explicit confirmation.
- **Revoked auth** — a 401 flags the X account as needing reconnect, fails the post with `x_reconnect_required`, and pauses autopilot. Reconnecting and retrying resumes cleanly.
- **Pause & resume** — pausing holds scheduled generation and autopilot-queued posts, but manually approved posts still publish. Resuming schedules the next post one full interval from the resume time (e.g. 3.5 hours) — never a few seconds. Changing the cadence while active restarts the countdown at the new interval; changing it while paused applies when you resume.
- **Mode switching** — switching from autopilot to manual converts queued autopilot drafts back to `pending` for review.
- **Disconnect** — pauses automation, cancels queued posts (marked `x_disconnected`), and deletes the stored X tokens.
- **Crash recovery** — the worker writes a heartbeat every tick; the dashboard shows worker online/offline from it. Stale sessions, OAuth states, and demo accounts are cleaned up hourly.

---

## Configuration

Copy `.env.example` to `.env` and adjust. Key variables:

| Variable | Purpose |
| --- | --- |
| `NODE_ENV` | `production` enables secure cookies, real-mode defaults, strict config validation |
| `APP_URL` / `API_PUBLIC_URL` / `WEB_ORIGIN` | Public URLs for redirects, CORS, and X OAuth. Production auto-detects Render (`RENDER_EXTERNAL_URL`) and Railway (`RAILWAY_PUBLIC_DOMAIN`) |
| `HOST` / `PORT` | Bind address (default `127.0.0.1:8787`; use `0.0.0.0` in containers) |
| `DATABASE_URL` | Postgres connection string. Empty → local PGlite file (`PGLITE_PATH`, default `./data/pglite`) |
| `TOKEN_ENCRYPTION_KEY` | 32-byte key (64 hex or base64). Required and format-validated in production; leaving it blank in local development derives a dev-only key |
| `AI_PROVIDER`, `AI_API_KEY`, `AI_MODEL`, `AI_BASE_URL` | Server AI writer configuration. This key funds the 3 free generations per account |
| `AI_USER_BASE_URL` | Optional base URL for verifying/calling user-supplied keys (self-hosted OpenAI-compatible gateways only) |
| `X_CLIENT_ID`, `X_CLIENT_SECRET`, `X_REDIRECT_URI`, `X_API_BASE_URL` | X OAuth app configuration |
| `EMBED_WORKER`, `WORKER_INTERVAL_MS` | Run the scheduler in-process or separately (`npm run worker`); tick interval in ms (min 2000) |
| `CRON_SECRET` | Protects `GET/POST /api/internal/tick` for external cron. In production the endpoint refuses requests when no secret is set |
| `ENABLE_DEMO` | Enables demo login + simulated X fallback (default `true` in dev, `false` in production) |
| `WEB_DIST_DIR` | Optional path to the built SPA (auto-detected from common locations) |

Generate a key:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Database migrations are embedded in `packages/db/src/migrations.ts` and applied automatically at startup inside a transaction. For production Postgres, the API runs them on boot; with multiple instances, migrations are idempotent and guarded by Drizzle's migration table.

---

## Testing & verification

```bash
npm test            # 64 tests
npm run typecheck   # all workspaces
npm run build       # web typecheck + production bundle
```

- **Core (43 tests):** weighted tweet length/validation/dedupe, word counting and post-length target ranges, password hashing and AES-GCM encryption, config validation, AI parsing and in-range candidate preference, prompting, X client error classification, and 16 scheduler/publisher scenarios (autopilot, manual, token refresh, paused vs. manual approve, rate-limit backoff, uncertain 5xx, 401 reconnect, stale claim recovery, queue limits, heartbeat).
- **API (21 integration tests):** signup/login/logout/session persistence, CSRF blocking, rate limiting, settings/onboarding state transitions, post-length validation/persistence and word counts, pause/resume and interval-change cadence scheduling, auto↔manual conversion, demo loop generate→approve→publish, duplicate prevention, edit/cancel/retry confirmation, cursor pagination, X OAuth PKCE connect/callback with encrypted-token DB assertions and replay protection, simulated-X gating, disconnect cleanup, and cron endpoint guards.
- **Browser E2E (Playwright + system Chrome, scripts kept out of the repo):** demo flow, onboarding, approve/publish, autopilot, pause/resume, settings, disconnect/reconnect, mobile layouts, horizontal-overflow and console-error checks.

```bash
curl http://127.0.0.1:8787/api/health
```

---

## Production deployment

Three artifacts are included:

- **`Dockerfile`** — multi-stage image: builds the SPA, prunes dev dependencies, runs as non-root `node` user, serves API + SPA on port 8787, runs embedded worker by default.
- **`docker-compose.yml`** — PostgreSQL 16 + app + separate worker, healthchecks, persistent volume.
- **`render.yaml`** — Render Blueprint with a Postgres database, a web service, and a background worker.

See **[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)** for step-by-step Docker Compose, Render, Railway/Fly, and generic VPS instructions, required environment variables, the X callback URL to register, and post-deploy smoke checks.

---

## Security notes

- Passwords: **scrypt** with per-user salt, normalized and compared in constant time.
- Sessions: random 256-bit tokens; only SHA-256 hashes are stored. Cookie is `HttpOnly`, `SameSite=Lax`, `Secure` in production, 30-day expiry.
- CSRF: mutating `/api` requests with an `Origin` header must match an allowed origin or the request host; CORS is credentialed only for allowed origins.
- Headers: `CSP`, `X-Frame-Options: DENY`, `nosniff`, strict referrer policy, restrictive permissions policy, COOP.
- Request bodies capped at 64 KB; JSON validated with Zod.
- Rate limits: per-IP API cap, failed-login throttling per email/IP, and generation throttling (in-memory, per process).
- X tokens encrypted at rest; OAuth state hashed and single-use; secrets loaded only from environment, never returned by API responses.
- **Use HTTPS in production** — secure cookies require it.

### Known limitations / next steps

- **No email verification or password reset flow yet.** Add an email provider before public self-serve signup.
- **In-memory rate limits** apply per API instance. Use a shared store (Redis) when running multiple API replicas.
- **PGlite is single-process local-dev only.** Production must set `DATABASE_URL` to PostgreSQL (the API and worker should not both open the same PGlite directory). Force-killing a PGlite-backed dev server mid-write can corrupt its local file; stop it cleanly, or reset `apps/api/data/pglite` if the dev data is disposable.
- **Single-region worker** is assumed. Atomic claims make multiple workers safe on Postgres, but generation/publishing throughput is modest by design.
- **Billing, teams, and analytics** are not implemented; the product is a single-user workspace per account.
- **Real X and real AI providers are integration-tested with mocks only** — no live credentials were used. X pricing/policy details above are from third-party reporting because official X docs were unreachable from the build environment.
- **Public deployment not performed** — requires the user's explicit go-ahead plus hosting, database, AI, and X credentials.

---

## Docs

- [Architecture](docs/ARCHITECTURE.md) — data model, state machine, scheduler, security, frontend
- [Deployment](docs/DEPLOYMENT.md) — Docker Compose, Render, Railway/Fly, VPS, env checklist, smoke tests
- [.env.example](.env.example) — full environment reference

---

## Author

Built by **Abdullah Ejaz** — [@moedjaz on X](https://x.com/moedjaz).
