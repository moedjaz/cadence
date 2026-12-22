# Cadence Architecture

This document describes how Cadence is put together: request flow, data model, tweet lifecycle, scheduler behavior, security model, and frontend structure.

---

## 1. System shape

Cadence is an npm-workspaces monorepo with a strict split between the browser app and the backend:

| Workspace | Package | Responsibility |
| --- | --- | --- |
| `apps/web` | `@cadence/web` | React 19 SPA. Talks only to `/api` over same-origin fetch with cookie credentials. Imports only types/option lists from core — no secrets, DB, or AI code. |
| `apps/api` | `@cadence/api` | Hono HTTP server: REST endpoints, sessions, CSRF/rate limits, static SPA hosting + CSP, optional embedded worker. |
| `apps/worker` | `@cadence/worker` | Standalone scheduler process running the same `runTick` loop. |
| `packages/core` | `@cadence/core` | Framework-free domain logic: config, crypto, AI provider adapters/prompts, X client, scheduler/publisher, tweet validation/dedupe. |
| `packages/db` | `@cadence/db` | Drizzle schema, Postgres/PGlite connection factory, embedded SQL migrations, migration runner. |

Dependency direction is one-way: `apps/* → packages/core → packages/db`. Core accepts a `fetchImpl` and a clock in its tick context, which is what makes the scheduler and X client deterministic in tests.

### Runtime topologies

```mermaid
flowchart TB
  subgraph Local["Local dev (npm run dev)"]
    V["Vite :5173<br/>proxy /api → :8787"] --> A1["API :8787 + embedded worker"]
    A1 --> P1[("PGlite file")]
  end
  subgraph Prod["Production (recommended)"]
    LB["HTTPS reverse proxy / PaaS"] --> A2["API instance(s)<br/>EMBED_WORKER=false"]
    A2 --> PG[("PostgreSQL")]
    W2["Worker process(es)<br/>npm run worker"] --> PG
    CRON["Optional external cron"] -.->|"CRON_SECRET"| A2
  end
```

In production the API serves the built SPA from `apps/web/dist` unless you host the frontend separately (`WEB_ORIGIN`).

---

## 2. API middleware pipeline

Every request passes through this order in `apps/api/src/app.ts`:

1. **Context & security headers** — attaches `db`, `config`, `ai`, request id, timestamp; sets `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, COOP; when serving static assets adds the SPA **CSP**.
2. **Origin / CORS / CSRF** — requests carrying an `Origin` header are accepted only when the origin matches `WEB_ORIGIN`, `APP_URL`, `API_PUBLIC_URL`, or the request host (so same-origin browser requests and allowed cross-origin dev clients work). Mutating requests from untrusted origins get `403 CSRF_BLOCKED`; allowed origins receive credentialed CORS headers. `OPTIONS` returns 204.
3. **Body limit** — JSON bodies are capped at 64 KB (`413 PAYLOAD_TOO_LARGE`).
4. **Global IP rate limit** — 600 requests/minute per IP (except `/api/health`), returning `429` with `Retry-After`.
5. **Auth resolution** — the `cadence_session` cookie is hashed (SHA-256) and matched to a non-expired session row; the resolved `{ user, sessionId, tokenHash }` is put on context. Authentication itself is enforced per-route with `requireAuth`.
6. **Route handler** — Zod validation via `readJson`, then domain/service calls.
7. **Fallback** — unknown `/api/*` paths return JSON `404 NOT_FOUND`; non-API paths serve the SPA; unexpected errors return `500 INTERNAL_ERROR` without leaking internals.

Additional route-scoped limiters: signup/login/demo per IP, failed login per email+IP, and AI generation per account.

### Endpoint map

| Area | Routes |
| --- | --- |
| Auth | `POST /api/auth/signup`, `/login`, `/demo`, `/logout`; `GET /api/auth/me`; `PATCH /api/auth/me` |
| Settings & onboarding | `PUT /api/settings`; `POST /api/onboarding/complete` |
| Tweets | `GET /api/tweets?view=&limit=&cursor=`; `POST /api/tweets/generate`; `POST /api/tweets`; `PATCH /api/tweets/:id`; `POST /api/tweets/:id/{approve,reject,cancel,retry}` |
| X | `GET /api/x/connect`, `GET /api/x/callback`, `POST /api/x/simulate`, `POST /api/x/disconnect` |
| Dashboard | `GET /api/dashboard` |
| System | `GET /api/config`, `GET /api/health`, `GET|POST /api/internal/tick` |

The internal tick endpoint is protected by `Authorization: Bearer <CRON_SECRET>` when `CRON_SECRET` is set and always refuses requests in production when it is not set.

---

## 3. Data model

Defined in `packages/db/src/schema.ts`. Tables use text ids (UUIDs), `timestamptz` timestamps, and cascading deletes from `users`.

| Table | Purpose | Notable columns / constraints |
| --- | --- | --- |
| `users` | Accounts | unique `email`, scrypt `password_hash`, `is_demo` |
| `sessions` | Login sessions | unique `token_hash`, `expires_at`, index on `user_id` |
| `settings` | One row per user: content profile + automation state | niche/audience/keywords/tone/style/personality/intensity/language/emoji/hashtags/instructions, `post_length` (target characters 11–264, default 200); `timezone`, `interval_minutes`, `publishing_mode`, `automation_status`, `next_run_at`, `last_run_at`, `onboarding_completed_at` |
| `x_accounts` | Connected X identity + encrypted tokens | unique `user_id`, `x_user_id`, `username`, encrypted `access_token_enc`/`refresh_token_enc`, `token_expires_at`, `scopes`, `is_simulated`, `needs_reconnect` |
| `ai_credentials` | Optional per-user AI key (bring-your-own-key) | `user_id` PK, `provider`, `model`, encrypted `api_key_enc`, timestamps. Never serialized to clients |
| `x_oauth_states` | In-flight OAuth PKCE state | unique `state_hash`, `code_verifier`, `redirect_uri`, `expires_at` |
| `settings` (cont.) | `free_generations_used` | Counts metered drafts against the 3-per-account allowance; enforced only when the server key is a real provider |
| `tweets` | Drafts, queue, and published history | `content`, `topic`, `angle`, `status`, `queue_reason`, `scheduled_for`, `published_at`, `x_tweet_id`, `x_url`, `error_code`, `error_message`, `attempt_count`, `content_hash`, `edited_by_user`, `source`, `is_sample`, `meta`; unique `(user_id, content_hash)`; indexes on `(user_id,status)`, `(user_id,created_at)`, `(status,scheduled_for)` |
| `activity_log` | User-visible audit/feed | `type`, `message`, `meta`, indexed by `(user_id, created_at)` |
| `system_state` | Worker heartbeat + cleanup marker | key/value JSONB |

### Migrations

Migrations live in `packages/db/src/migrations.ts` (mirrored by generated Drizzle SQL in `packages/db/drizzle/`). `openDb()` runs `migrateDb()` at startup:

- creates `schema_migrations` if missing,
- takes a PostgreSQL advisory lock (`pg_advisory_lock`) so concurrent API/worker boots do not race,
- applies each pending migration inside its own transaction, then records its id.

---

## 4. Tweet lifecycle

```mermaid
stateDiagram-v2
  [*] --> pending: manual composer / manual-mode schedule / generate now
  [*] --> queued: autopilot generate

  pending --> queued: approve (queue_reason=manual_approve)
  pending --> rejected: reject / archive
  queued --> pending: switch autopilot to manual (auto_schedule only)
  queued --> cancelled: cancel or X disconnect
  queued --> publishing: worker atomic claim (due & allowed)
  publishing --> published: X API POST /2/tweets or simulated X
  publishing --> queued: 429 Retry-After or transient network/server backoff
  publishing --> failed: permanent error / retries exhausted / 401 / not configured
  publishing --> failed: stale claim recovery → publish_uncertain
  failed --> queued: retry (confirmUncertain required for publish_uncertain)
  published --> [*]
  rejected --> [*]
  cancelled --> [*]
```

Statuses: `pending`, `queued`, `publishing`, `published`, `rejected`, `failed`, `cancelled`. The UI groups them into five views: **Pending**, **Queue**, **Published**, **Failed**, **Archived** (rejected + cancelled), with **All** available via the API.

**Queue reasons**: `manual_approve` (manually approved or retried) and `auto_schedule` (generated by autopilot). When the user switches from autopilot to manual approval, queued `auto_schedule` rows revert to `pending` so they need explicit review.

**Pause, resume, and cadence**: pausing leaves `next_run_at` untouched and hides the countdown; resuming while completing onboarding sets `next_run_at = now + interval_minutes`, so the next slot always uses the configured rhythm (e.g. 3.5 hours) rather than a short catch-up delay. Changing `interval_minutes` while active restarts the countdown one full new interval from the change time; changing it while paused takes effect on resume.

**Sample vs. simulated**: seeded demo posts have `is_sample=true`. Published rows with no X URL and `is_sample=false` are serialized as `simulated: true` — the UI labels them **Simulated publish**. Approving, editing, retrying, or publishing clears `is_sample`, so nothing is mislabelled after user action.

---

## 5. Generation pipeline

`generateTweetForUser()` in `packages/core/src/automation.ts` is the single choke point for AI drafts (API and worker both call it):

0. **Resolve the AI service** — if the user has a row in `ai_credentials`, decrypt it and build a dedicated `AiService` from their provider/model/key. Otherwise fall back to the server-wide service.
0b. **Charge the free allowance** — when the shared key is a real provider (`!ai.isDemo`), atomically claim one of 3 generations with `UPDATE settings SET free_generations_used = free_generations_used + 1 WHERE user_id = ? AND free_generations_used < 3`. A zero-row update means the allowance is gone → `FREE_GENERATIONS_EXHAUSTED` (HTTP 402). If generation then throws, the credit is released so provider outages never consume it.

1. Load settings; reject if missing, custom niche empty, or (in auto mode) X is not connected / needs reconnect.
2. Build a generation profile from settings (including `postLength`) and a list of recent non-rejected/cancelled posts (last 20 of the 60 most recent rows).
3. Derive a tolerant length window with `postLengthRange(target)` — ±15% of the target, at least ±6 characters, clamped to 11–264 (e.g. target 120 → 102–138). The prompt asks for roughly the target, explicitly accepts anything in that range, and caps output at 264 characters (X's hard limit remains 280).
4. Ask the AI service for **3 candidates** with topics/angles, up to **2 rounds**. Valid candidates inside the target range are preferred; otherwise provider order is preserved.
5. For each candidate: validate/normalize content (weighted 280-character limit via `twitter-text`), check near-duplicate similarity against existing rows (Jaccard), check exact content hash, then insert.
6. Insert conflicts on the unique `(user_id, content_hash)` index are caught and skipped (safe under concurrency).
7. Manual mode inserts `pending`; autopilot inserts `queued` with `scheduled_for = now` for same-tick publishing.
8. If two rounds produce no fresh post, throws `DUPLICATE_EXHAUSTED` with a user-readable message.

The demo writer uses the same in-range preference: bank drafts whose weighted length falls inside the target window are returned first, with the seeded shuffle order preserved otherwise (and candidates still de-duplicated against recent posts). `countWords()` counts whitespace-separated words and is used by the API serializer and UI.

The AI layer (`packages/core/src/ai/`) exposes one `generate(profile, { recentPosts, count })` interface with adapters for OpenAI, OpenRouter, Anthropic, Gemini, a custom OpenAI-compatible base URL, and the demo writer. Prompts ask for strict JSON and the parser accepts common JSON shapes defensively.

Demo writer: 10 pre-written drafts per built-in niche, selected by context/topic; once exhausted it throws `DEMO_EXHAUSTED` rather than repeating posts.

---

## 6. Scheduler tick

`runTick(db, { config, ai, workerId, now, fetchImpl })` is idempotent and safe to run from embedded or standalone workers concurrently. Every tick:

1. **Heartbeat** — upserts `system_state.worker_heartbeat` with worker id, pid, interval, timestamp. Health/dashboard compare the timestamp to a staleness threshold to show online/offline.
2. **Stale claim recovery** — any row in `publishing` older than 5 minutes is marked `failed` with `publish_uncertain` and an activity log entry. It is never auto-republished.
3. **Due schedules** — select up to 20 active, onboarded workspaces with `next_run_at <= now`, ordered by `next_run_at`.
   - **Atomic claim**: conditional `UPDATE ... SET next_run_at = now + interval, last_run_at = now WHERE user_id = ? AND automation_status = 'active' AND next_run_at = <observed>`. If another worker won the race, the row affects 0 and is skipped. The next slot is scheduled from the tick time, not from completion time.
   - **Autopilot guard**: if X is missing or needs reconnect, autopilot is paused with an activity entry and the slot is skipped.
   - **Manual queue guard**: if the workspace already has `MAX_PENDING_QUEUE = 8` pending drafts, the slot is skipped and `queue_full` is logged.
   - **Generate** — calls `generateTweetForUser`; AI/generation failures are logged as `generation_failed` and do not abort the tick or other users.
4. **Queued publishing** — processes due `queued` rows (ordered, limited per tick). Autopilot-queued rows are held while the workspace is paused; manually approved rows still publish when paused.
5. **Cleanup (hourly)** — deletes expired OAuth states and sessions, and demo accounts older than 7 days (cascading their data).

### Publishing decision path

For each claimed queued tweet, in `processQueuedTweets` / `publishTweet`:

- **No simulated account**: simulated publishing is used only if the account is simulated (demo mode). It marks the tweet published with no X id/URL; the UI displays it as simulated.
- **Real account**:
  - If `x` is not configured: fail `x_not_configured`; in autopilot also pause automation.
  - Ensure a valid access token: refresh using the encrypted refresh token when expiring; persist rotated tokens. Refresh auth failures mark the account for reconnect.
  - `POST {X_API_BASE_URL}/2/tweets` with the bearer token. On success: store `x_tweet_id`, build `https://x.com/<username>/status/<id>` as `x_url`, mark published.
  - Errors from the X client are classified:
    - `rate_limit` (429): if `attempt_count < 3`, re-queue at `now + Retry-After` (or 5 min fallback); else fail `x_rate_limited`.
    - `auth` (401/403 token issues): mark account `needs_reconnect`, fail tweet `x_reconnect_required`, and pause autopilot if in auto mode. The post is not retried until the user reconnects and retries it.
    - `network`/`server` that are **not uncertain**: back off `min(10 min, 1 min × attempts)` while `attempt_count < 3`, re-queue; otherwise fail.
    - **Uncertain** outcomes (e.g. 5xx responses that may have committed the post after the request was sent, timeouts, connection resets after sending): fail immediately `publish_uncertain`; never auto-retry. Manual retry requires `confirmUncertain: true`.
    - Other permanent 4xx: fail with a readable message.
- A failure updating the row is covered by stale claim recovery.

Constants: `PUBLISH_MAX_ATTEMPTS = 3`, `PUBLISH_CLAIM_TIMEOUT_MS = 5 min`, cleanup interval 1 hour, heartbeat staleness from worker interval (see `getWorkerStatus`).

---

## 7. X OAuth 2.0 PKCE flow

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as API
  participant X as X OAuth
  B->>A: GET /api/x/connect (session cookie)
  A->>A: generate state + code_verifier, store SHA-256(state) & verifier (10 min TTL)
  A-->>B: 200 { url: x.com/i/oauth2/authorize?code_challenge=S256(...) }
  B->>X: navigate & authorize
  X-->>B: redirect to /api/x/callback?state=...&code=...
  B->>A: GET /api/x/callback
  A->>A: match state hash (single-use, deletes row)
  A->>X: POST /2/oauth2/token (code + verifier + Basic client auth)
  X-->>A: access_token, refresh_token, expires_in
  A->>X: GET /2/users/me (Bearer)
  A->>A: encrypt tokens with AES-256-GCM, upsert x_accounts
  A-->>B: 302 to web app /app/settings?x=connected
```

- Scopes: `tweet.read tweet.write users.read offline.access`.
- The callback always redirects back to the web app with `?x=connected` or `?x=error&message=…` (cancelled, invalid state, token exchange failure). It never returns token data in a response body.
- If the browser has no valid session at callback time, it redirects to `/login`.
- Simulated connection (`POST /api/x/simulate`) requires `ENABLE_DEMO=true` and is refused when demo mode is disabled.
- Disconnect deletes the account row, pauses automation, and cancels queued posts.

---

## 8. Security model

| Concern | Implementation |
| --- | --- |
| Passwords | `scrypt` (N=16384, r=8, p=1, 64-byte key), per-password 16-byte salt, stored as `scrypt$N$r$p$salt$hash`; constant-time comparison; NFKC normalization |
| Sessions | 256-bit random token; DB stores only SHA-256 hash; 30-day expiry; `HttpOnly`, `SameSite=Lax`, `Secure` in production cookie; logout deletes the session row |
| CSRF | Mutating requests with no Origin header are allowed (non-browser clients); any supplied Origin must be in the allow-list or equal the request host |
| CORS | Credentialed CORS only for the allow-listed origins; `Vary: Origin` |
| Rate limits | In-memory sliding/fixed-window limiter keyed by IP and/or email; login failure limiter; generation limiter; returns `Retry-After` |
| Token storage | X access/refresh tokens encrypted with AES-256-GCM (`v1.<iv>.<tag>.<ciphertext>` base64url), key from `TOKEN_ENCRYPTION_KEY`; never serialized to clients (serializer whitelists fields) |
| OAuth | PKCE S256, state stored hashed, single-use, 10-minute TTL, state bound to the authenticated user; redirect URI fixed at connect time and replayed at token exchange |
| AI quota & user keys | Free generations are claimed with a conditional UPDATE per account; user AI keys are provider-verified before saving, AES-256-GCM encrypted, masked to the last four characters in every response, and never included in settings, dashboard, or `/api/ai` payloads |
| Input validation | Zod schemas on every mutating endpoint; content validated for weighted length and emptiness; body limit 64 KB |
| Headers | CSP (self scripts/styles, local fonts, X avatar hosts, no framing), `X-Frame-Options: DENY`, `nosniff`, strict referrer policy, permissions policy, COOP |
| Secrets | Environment-only; `.env` is gitignored; production refuses to boot without a valid `TOKEN_ENCRYPTION_KEY`; production cron refuses to run without `CRON_SECRET` |
| Demo isolation | Demo users have generated emails/passwords, are flagged `is_demo`, and are purged after 7 days; simulation is blocked in production unless explicitly enabled |

### Production hardening checklist

- Terminate TLS at the proxy/load balancer and forward `X-Forwarded-Proto`/`Host`; secure cookies require HTTPS.
- Run behind a trusted proxy so client IPs are real (the app uses `x-forwarded-for`, `x-real-ip`, then socket address).
- Replace in-memory rate limits with a shared store if you run more than one API replica.
- Set `ENABLE_DEMO=false` for a public production launch.
- Restrict database access with TLS (`?sslmode=require`) and least-privilege credentials.
- Rotate `TOKEN_ENCRYPTION_KEY` only with a planned re-encryption or user reconnect plan.

---

## 9. Frontend

`apps/web` is a Vite SPA using React Router and TanStack Query.

- **Routes** — `/` (landing), `/login`, `/signup`, `/onboarding`, and protected app routes under `/app`: `/app` (Overview), `/app/content`, `/app/schedule`, `/app/settings`, plus a 404 page. `AuthContext` resolves `GET /api/auth/me` and guards app routes.
- **API client / types** — `lib` helpers wrap `fetch` with credentials and surface server error messages/codes (used for duplicate, uncertain retry, and X-not-connected flows).
- **Overview** — automation hero with mode/status, next-post countdown, stats, pending preview, recent activity, 14-day activity chart.
- **Content** — tabs for pending / queue / published / failed / archived; tweet cards with live word count, sample/simulated badges, approve, edit modal with word and character counts, reject, retry with uncertainty confirmation, cancel; manual composer modal with live word count and `/ 280` counter; cursor-based "load more".
- **Schedule** — automation pause/resume, manual vs. autopilot mode switch (with X-precondition messaging), cadence presets/custom interval, timezone.
- **Settings** — content profile (niche, audience, keywords, voice/personality/intensity, post-length slider 11–264 characters with target range and word estimate, language, emoji/hashtag levels, custom instructions), X connection status/connect/simulate/disconnect, profile name, save-state feedback.
- **Onboarding** — four steps: niche, voice (live preview from `voicePreview.ts` with word count, plus the post-length slider), schedule & mode, connect X (real OAuth or clearly labelled simulated connection for demo). Completing onboarding persists settings and activates the schedule.
- **Design system** — Tailwind CSS 4 with cream/ink/flame/lime palette, serif display headings (Instrument Serif), Inter body text, local font packages, responsive layouts down to mobile with a navigation drawer.

All server state goes through `/api`; the SPA has no direct database, AI, or X access.
