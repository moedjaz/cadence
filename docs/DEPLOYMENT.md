# Deploying Cadence

Cadence ships as one Docker image that can run as:

1. a **web/API service** — serves the REST API and the built React SPA,
2. a **worker service** — runs `npm run worker`,
3. or a **single all-in-one service** — `EMBED_WORKER=true` (fine for small deployments).

Production needs **PostgreSQL** and a valid **`TOKEN_ENCRYPTION_KEY`**. The image contains all code and the built SPA; migrations run automatically on API/worker startup.

> **Deployment status:** the free Render launch in section 3 is the intended public demo. Real AI generation and real X publishing stay off until the operator adds provider and X credentials. Never post to a real X account without the owner's explicit approval.

---

## 1. Environment checklist (production)

| Variable | Required | Example / notes |
| --- | --- | --- |
| `NODE_ENV` | yes | `production` |
| `HOST` | in containers | `0.0.0.0` (default is `127.0.0.1`) |
| `PORT` | no | `8787` (most PaaS set this automatically — Cadence reads `PORT`) |
| `APP_URL` | strongly recommended | `https://app.example.com`. Auto-detected on Render (`RENDER_EXTERNAL_URL`) and Railway (`RAILWAY_PUBLIC_DOMAIN`). Used for CORS, redirects, and the default X callback |
| `API_PUBLIC_URL` | no | Defaults to `APP_URL` in production. Set only if API is on another host |
| `WEB_ORIGIN` | no | Defaults to `APP_URL`. Set only if the SPA is hosted separately |
| `DATABASE_URL` | yes | `postgres://user:pass@host:5432/cadence?sslmode=require` |
| `TOKEN_ENCRYPTION_KEY` | yes | 64 hex chars or base64-encoded 32 bytes. Boot fails if missing or malformed |
| `AI_PROVIDER` | recommended | `openai` / `openrouter` / `anthropic` / `gemini` / `custom`; `demo` only for demos |
| `AI_API_KEY` | with real AI | Provider key |
| `AI_MODEL`, `AI_BASE_URL` | no | Override defaults (see `.env.example`) |
| `X_CLIENT_ID` | for real posting | X OAuth 2.0 client id |
| `X_CLIENT_SECRET` | for real posting | X OAuth 2.0 client secret |
| `X_REDIRECT_URI` | recommended | `https://app.example.com/api/x/callback` — must match the X app exactly. Defaults to `${APP_URL}/api/x/callback` in production |
| `EMBED_WORKER` | no | `false` when running a separate worker (default when `DATABASE_URL` is set). `true` for single-service deployments |
| `WORKER_INTERVAL_MS` | no | Default `10000` (minimum 2000) |
| `CRON_SECRET` | if using external cron | Random 32+ char string. Required for `/api/internal/tick` in production |
| `ENABLE_DEMO` | recommended | `false` for a real launch. Defaults to `false` in production |
| `DB_POOL_MAX` | no | Postgres pool size per process, default `10` |
| `WEB_DIST_DIR` | no | Auto-detected; only set for unusual layouts |

Generate secrets locally:

```bash
node -e "console.log('TOKEN_ENCRYPTION_KEY=' + require('crypto').randomBytes(32).toString('hex'))"
node -e "console.log('CRON_SECRET=' + require('crypto').randomBytes(24).toString('hex'))"
```

**Never reuse or commit these values.** Changing `TOKEN_ENCRYPTION_KEY` invalidates stored X tokens; users must reconnect.

---

## 2. Docker Compose (PostgreSQL + API + worker)

Files: `Dockerfile`, `docker-compose.yml`, `.dockerignore`.

```bash
# 1. Create a local env file used only by Compose interpolation
cat > .env.compose <<'EOF'
POSTGRES_PASSWORD=choose-a-long-db-password
TOKEN_ENCRYPTION_KEY=<paste 64-char hex key>
APP_URL=http://localhost:8787
ENABLE_DEMO=true
AI_PROVIDER=demo
EOF

# 2. Build and start
docker compose --env-file .env.compose up -d --build

# 3. Check health and logs
docker compose --env-file .env.compose ps
docker compose --env-file .env.compose logs -f app worker

# 4. Smoke test
curl -fsS http://localhost:8787/api/health
```

Open **http://localhost:8787**. For real use, set `APP_URL=https://your-domain`, put a TLS-terminating proxy in front, set `AI_PROVIDER` + `AI_API_KEY`, add `X_CLIENT_ID`/`X_CLIENT_SECRET`, and `X_REDIRECT_URI=https://your-domain/api/x/callback`. Set `ENABLE_DEMO=false` for a public launch.

> Compose reads `.env.compose` via `--env-file`; the container itself gets variables from the compose file, not from a mounted `.env`. Do not commit `.env.compose` (it is covered by `.gitignore` `.env.*` patterns except `.env.example`).

How the image works:

- **Build stage** installs all dependencies, builds the SPA into `apps/web/dist`.
- **Runtime stage** copies the workspace, prunes dev dependencies (keeping `tsx`, which runs the TypeScript backend), runs as the non-root `node` user, and exposes `8787`.
- The API auto-detects `apps/web/dist` and serves it with CSP and SPA fallback. The worker runs the same image with `command: ["npm", "run", "worker"]`.

---

## 3. Render (Blueprint)

`render.yaml` currently defines a **free, single-service** launch:

- a free PostgreSQL database (`cadence-db`),
- one free Docker web service (`cadence-tweets`) with health check `/api/health` at <https://cadence-tweets.onrender.com>,
- the scheduler running **inside** the web process (`EMBED_WORKER=true`) because Render background workers are paid,
- the labelled demo writer (`AI_PROVIDER=demo`) and demo accounts (`ENABLE_DEMO=true`) until real keys are added.

### Free launch steps

1. Open <https://render.com/deploy?repo=https://github.com/moedjaz/cadence> and sign in with GitHub.
2. Apply the blueprint. No secrets are needed for the demo launch — `TOKEN_ENCRYPTION_KEY` and `CRON_SECRET` are generated by Render.
3. Wait for the image build, then open <https://cadence-tweets.onrender.com> and click **Explore live demo** to confirm generation, approval, and publishing all work end to end.
4. To turn on real generation and real posting, add `AI_PROVIDER=openai` + `AI_API_KEY` and `X_CLIENT_ID` / `X_CLIENT_SECRET` in the service's **Environment** tab and redeploy.

Free-tier limits to plan around:

- the service **sleeps after 15 minutes idle** and takes ~50s to wake, so autopilot pauses while asleep. Ping `/api/health` every ~10 minutes (any uptime monitor) to keep the scheduler awake;
- the **free Postgres is deleted 30 days after creation**. Move to a paid Render database, or point `DATABASE_URL` at a free Neon/Supabase Postgres, before then;
- free instances have 512 MB RAM, which is enough to serve the app but makes cold starts slow.

### Production Render (web + worker + paid database)

The original two-service shape is still supported: add the worker service back, set `EMBED_WORKER=false` on the web service, and use paid plans so nothing sleeps.

`render.yaml` for that shape:

- a PostgreSQL database (`cadence-db`),
- a Docker web service (`cadence`) with health check `/api/health`,
- a Docker background worker (`cadence-worker`) running `npm run worker`.

Steps:

1. Push this repository to GitHub/GitLab.
2. In Render: **New → Blueprint**, connect the repo, review the resources and plans, and apply.
3. Fill the `sync: false` environment variables when prompted (on **both** the web and worker services):
   - `TOKEN_ENCRYPTION_KEY` (64 hex chars),
   - `AI_API_KEY`,
   - `X_CLIENT_ID`, `X_CLIENT_SECRET`,
   - optionally `CRON_SECRET`.
4. Set `AI_MODEL` / `AI_BASE_URL` if you do not want the defaults. The blueprint uses `AI_PROVIDER=openai`, `EMBED_WORKER=false`, `ENABLE_DEMO=false`.
5. After the first deploy, copy the public URL Render assigns (e.g. `https://cadence-tweets.onrender.com`). `APP_URL` and `API_PUBLIC_URL` auto-resolve from `RENDER_EXTERNAL_URL`, so the X callback is `https://<your-service>.onrender.com/api/x/callback`.
6. Register that exact callback URL in the X developer portal, then connect X from **Settings** inside Cadence.
7. Verify:

   ```bash
   curl -fsS https://<your-service>.onrender.com/api/health
   curl -fsS https://<your-service>.onrender.com/api/config
   ```

   The dashboard should show the worker as online within ~15 seconds. If you see "worker offline", confirm the worker service has the same `DATABASE_URL`, `TOKEN_ENCRYPTION_KEY`, and AI/X variables as the web service.

Notes:

- The blueprint leaves Render plan selection to the dashboard; adjust region/plan as needed.
- Render's free instances may sleep; a sleeping worker cannot run the schedule. Use always-on plans for the worker in production.
- `RENDER_EXTERNAL_URL` is used automatically; do not set `APP_URL=http://localhost:8787` in production.

---

## 4. Railway / Fly.io / generic VPS

The Docker image works on any container host.

### Railway

1. Create a project from the repo (Dockerfile build) and add a **PostgreSQL** plugin.
2. Create two services from the same repo: API (default command) and worker (custom start command `npm run worker`).
3. Share variables across both services:
   - `NODE_ENV=production`, `HOST=0.0.0.0`, `EMBED_WORKER=false`
   - `DATABASE_URL` referencing the Postgres plugin's connection variable
   - `TOKEN_ENCRYPTION_KEY`, `AI_PROVIDER`, `AI_API_KEY`, `X_CLIENT_ID`, `X_CLIENT_SECRET`, `X_REDIRECT_URI`
   - `ENABLE_DEMO=false`
4. Railway exposes the public domain through `RAILWAY_PUBLIC_DOMAIN`; Cadence derives `APP_URL` from it automatically. Alternatively set `APP_URL` and `API_PUBLIC_URL` explicitly to `https://<domain>`.
5. Set the X callback to `https://<domain>/api/x/callback`.

### Fly.io

```toml
# fly.toml (single all-in-one process; set EMBED_WORKER=true)
app = "cadence-yourname"
primary_region = "iad"

[build]
  dockerfile = "Dockerfile"

[env]
  NODE_ENV = "production"
  HOST = "0.0.0.0"
  PORT = "8787"
  EMBED_WORKER = "true"
  ENABLE_DEMO = "false"

[http_service]
  internal_port = 8787
  force_https = true
  auto_stop_machines = "off"
  auto_start_machines = true
  min_machines_running = 1

[[http_service.checks]]
  interval = "15s"
  timeout = "5s"
  grace_period = "20s"
  method = "GET"
  path = "/api/health"
```

```bash
fly postgres create --name cadence-db
fly postgres attach cadence-db --app cadence-yourname   # sets DATABASE_URL
fly secrets set TOKEN_ENCRYPTION_KEY=... AI_PROVIDER=openai AI_API_KEY=... \
  X_CLIENT_ID=... X_CLIENT_SECRET=... X_REDIRECT_URI=https://cadence-yourname.fly.dev/api/x/callback \
  APP_URL=https://cadence-yourname.fly.dev ENABLE_DEMO=false
fly deploy --ha=false
```

Keep the worker in the same machine (`EMBED_WORKER=true`, one machine) or deploy a second Fly app/process group with command `npm run worker` and `EMBED_WORKER=false` on the web process. Do not scale the web app to multiple machines while `EMBED_WORKER=true` unless you are comfortable with multiple workers (safe for claims, but redundant work).

### VPS with systemd

```bash
# On the server (Node 20+ and PostgreSQL installed)
git clone <repo> /opt/cadence && cd /opt/cadence
npm ci
npm run build
npm ci --omit=dev   # runtime deps only; tsx stays installed as a dependency

cat > /etc/cadence.env <<'EOF'
NODE_ENV=production
HOST=127.0.0.1
PORT=8787
APP_URL=https://cadence.example.com
DATABASE_URL=postgres://cadence:password@127.0.0.1:5432/cadence
TOKEN_ENCRYPTION_KEY=<64-hex>
AI_PROVIDER=openai
AI_API_KEY=<key>
X_CLIENT_ID=<id>
X_CLIENT_SECRET=<secret>
X_REDIRECT_URI=https://cadence.example.com/api/x/callback
EMBED_WORKER=false
ENABLE_DEMO=false
EOF
chmod 600 /etc/cadence.env
```

Create two systemd units (`cadence-api.service` and `cadence-worker.service`) with:

```ini
[Service]
WorkingDirectory=/opt/cadence
EnvironmentFile=/etc/cadence.env
ExecStart=/usr/bin/npm run start --prefix /opt/cadence
Restart=always
# Use: ExecStart=/usr/bin/npm run worker --prefix /opt/cadence   for the worker unit
```

Put nginx/Caddy in front for TLS, reverse-proxying to `127.0.0.1:8787`. Ensure the proxy sets `Host` and `X-Forwarded-For`; secure cookies (enabled in production) require HTTPS.

Run only **one worker** unless you intentionally want concurrent workers; duplicate claims are prevented, but a single worker is simpler to reason about.

---

## 5. Database

- **Migrations** run automatically inside `openDb()` on API and worker startup. On Postgres they take an advisory lock, then apply each pending migration in a transaction and record it in `schema_migrations`.
- **PGlite is for local development only.** Do not run API and worker against the same PGlite directory, and do not use PGlite in production.
- **Backups**: enable managed backups on your Postgres provider or schedule `pg_dump`. User data lives in `users`, `settings`, `tweets`, `x_accounts`, `activity_log`, `sessions`, and `x_oauth_states`.
- **Token key**: `TOKEN_ENCRYPTION_KEY` must be identical for API and worker (the worker decrypts/refreshes tokens). Keep it in a secret manager; rotating it requires users to reconnect X.

---

## 6. Background scheduling options

| Option | Config | Notes |
| --- | --- | --- |
| Embedded worker | `EMBED_WORKER=true` (no separate worker) | Simplest single-service deploy. Default in local dev and whenever `DATABASE_URL` is absent. |
| Dedicated worker | `EMBED_WORKER=false` + `npm run worker` | Recommended for production. Worker writes a heartbeat each tick; dashboard shows online/offline. |
| External cron | `POST /api/internal/tick` with `Authorization: Bearer $CRON_SECRET` | Use only if you cannot run a long-lived worker, e.g. serverless. Ticks every 1–5 minutes; combines with `EMBED_WORKER=false`. `GET` is also accepted for schedulers that only support GET. |

In production the tick endpoint returns `401 CRON_NOT_CONFIGURED` if `CRON_SECRET` is unset, and `401` for a missing/wrong bearer token.

Example cron (every 2 minutes):

```cron
*/2 * * * * curl -fsS -X POST -H "Authorization: Bearer $CRON_SECRET" https://app.example.com/api/internal/tick >/dev/null
```

Tick responses are JSON summaries: `{ ok, summary: { generated, published, simulatedPublished, failed, retried, skipped } }`.

---

## 7. X developer app setup

1. Sign in to the [X developer console](https://console.x.com) and create a project + app with **OAuth 2.0** enabled.
2. Add the **Callback URL** exactly as configured:
   - Local: `http://localhost:8787/api/x/callback`
   - Production: `https://<your-domain>/api/x/callback`
3. Enable scopes: `tweet.read`, `tweet.write`, `users.read`, `offline.access`.
4. Copy the **Client ID** and **Client Secret** into `X_CLIENT_ID` / `X_CLIENT_SECRET`. Set `X_REDIRECT_URI` if it differs from the default `${API_PUBLIC_URL}/api/x/callback` (or `${APP_URL}/api/x/callback` in production).
5. Confirm the app has write access and sufficient API credits/plan. As of late-2026 third-party reporting, new X developer projects are pay-per-use (~\$0.015 per text post, more with links) with no meaningful free posting tier; official X docs were blocked (HTTP 403) during development, so verify pricing and automation/AI policy directly in the X console.
6. Restart the API and worker after changing environment variables. Connect from **Settings → X account** in Cadence. The browser leaves to `x.com/i/oauth2/authorize` and returns to `/app/settings?x=connected`.
7. If the callback shows `x=error`, the settings page displays the reason (cancelled, invalid state, token exchange failure, etc.). Check the exact callback URL, client id/secret, and API logs.

Keep `X_CLIENT_SECRET` and tokens server-side only; never put them in frontend env vars.

### If the deployment reports `X_NOT_CONFIGURED`

`GET /api/config` returning `"xConfigured": false` (and Settings showing only the simulated account) means the service has no `X_CLIENT_ID`. The API answers `/api/x/connect` with `503 X_NOT_CONFIGURED`, so nothing is broken — the credentials simply are not set yet.

To turn real posting on for a Render service:

1. Create the X app at [console.x.com](https://console.x.com) with **OAuth 2.0** enabled, app type **Web App, Automated App or Bot**.
2. Register the callback exactly as deployed, e.g. `https://cadence-tweets.onrender.com/api/x/callback`.
3. Request scopes `tweet.read tweet.write users.read offline.access`.
4. In the Render dashboard open the service → **Environment**, add `X_CLIENT_ID` and `X_CLIENT_SECRET` (optionally `X_REDIRECT_URI` if the callback differs from `${APP_URL}/api/x/callback`), and save. Render restarts the service automatically.
5. Recheck `curl -fsS https://<service>.onrender.com/api/config | grep xConfigured` → `true`, then connect X from **Settings → X account**.

Creating a Render deploy hook or adding environment variables needs a dashboard session or an API key with `services:write`; the read/deploy-only keys used for CI cannot set env vars.

---

## 8. Post-deploy verification checklist

```bash
BASE=https://app.example.com

# 1. API + DB + worker health
curl -fsS $BASE/api/health
# expect: ok:true, db:"postgres", worker.online:true, aiProvider:"openai", xConfigured:true

# 2. Public config (no secrets)
curl -fsS $BASE/api/config
# expect: demoEnabled:false, xConfigured:true, aiIsDemo:false

# 3. SPA + security headers
curl -fsSI $BASE/ | grep -iE "content-security-policy|x-frame-options|x-content-type-options"
# and open $BASE in a browser: landing page renders, /app/settings deep link works after login

# 4. Auth flow in the browser
#    - sign up, complete onboarding, confirm overview shows "Autopilot is running" or manual status
#    - schedule tab: next post time in your timezone
#    - settings: connect X (real OAuth) — verify username/avatar appear
#    - generate a draft, inspect/edit, approve, and confirm publication result or error surfaced

# 5. (Only after explicit go-ahead) real publish
#    - approve a simple text post and confirm the tweet appears at the returned https://x.com/<user>/status/<id>
```

Operational notes:

- **Logs**: API logs startup config (provider, X configured state, DB kind, scheduler mode). Worker logs non-empty tick summaries and errors. Avoid logging tokens or request bodies.
- **Rate limits**: in-memory per API process. Multiple replicas each have their own counters — use one replica or a shared limiter (Redis) for strict limits.
- **Scaling**: API replicas are stateless except for the cookie and in-memory limits; the database is the source of truth. Keep the worker count small; atomic claims prevent double publication.
- **Timezones**: scheduling checks `next_run_at` against server UTC; the user's timezone is used for display and onboarding/preview guidance. Ensure server clock sync (NTP).

---

## 9. Troubleshooting

| Symptom | Likely cause / fix |
| --- | --- |
| Boot error `TOKEN_ENCRYPTION_KEY is required/format` | Set a 64-hex-char or base64 32-byte key. Generate with the command above. |
| Dashboard says worker offline | Worker service not running or different `DATABASE_URL`; check worker logs. Embedded mode requires `EMBED_WORKER=true`. |
| `X_NOT_CONNECTED` on approve/autopilot | Connect X in Settings first, or enable demo mode + simulated X for local demos. |
| OAuth returns `x=error` | Callback URL mismatch, wrong client id/secret, missing scopes, or expired/invalid state. Re-open Connect to get a fresh state. |
| `publish_uncertain` failures | X may have created the post despite a 5xx/timeout. Check the X profile; retry from the UI only if it is not there. |
| `x_reconnect_required` | Token revoked/expired: click Connect X again, then retry the failed post. |
| `CRON_NOT_CONFIGURED` | Set `CRON_SECRET` on the API service. |
| Login works locally but not in production | Production cookies are `Secure`: serve over HTTPS and ensure `APP_URL` matches the public URL. |
| CORS/CSRF errors after custom domain | Set `APP_URL`/`WEB_ORIGIN` to the exact public origin (https, no trailing slash needed). |
| PGlite locked/corrupt locally | Only one local process may open the PGlite directory, and force-killing the dev server mid-write can corrupt it. Stop the other process, back up if needed, then delete the local dev directory `apps/api/data/pglite` to reset demo data. Production uses PostgreSQL. |

---

## 10. Launch permissions & credentials needed

Before making Cadence publicly reachable or publishing real X posts, confirm:

1. Explicit approval to deploy publicly and to post to X on the connected account.
2. A hosting target (Render/Railway/Fly/VPS) and PostgreSQL connection string.
3. A production `TOKEN_ENCRYPTION_KEY` and `CRON_SECRET`.
4. AI provider choice + API key.
5. X developer app Client ID/Secret, exact production callback URL, and API credits/plan.
6. Product decisions: keep demo mode on/off for public visitors, allowed signup domains if any, terms/privacy pages, and email verification/password reset before broad self-serve signup.

No secrets are stored in this repository.
