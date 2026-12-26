# Operations Runbook — Telehealth App

How to deploy, operate, verify and recover the Telehealth MVP.

- **Stack:** Next.js 16 web (port 3000) → NestJS 12 API (port 3001) → PostgreSQL 16 + Redis 8 (optional for a single API instance)
- **Runtime:** Node.js 24+, pnpm 12.23.0
- **Processes:** built API (`pnpm --filter api start`) and built web server (`pnpm --filter web start`, or `apps/web/Procfile`)
- **Source of truth for configuration:** the repository-root `.env` (shared by the apps and the Prisma CLI)

---

## 1. Configuration

Copy the template and fill it in — both apps and the Prisma CLI read the same file:

```bash
cp .env.example .env
```

| Variable                                                  | Required         | Notes                                                                                                                                                                                                                                                                                                |
| --------------------------------------------------------- | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `BETTER_AUTH_SECRET`                                      | ✅               | ≥ 32 chars. Rotating it invalidates every session. Generate: `openssl rand -base64 48`                                                                                                                                                                                                               |
| `RESEND_API_KEY`                                          | ✅ in production | The API refuses to boot without it. Emails (verification, password reset) fail with a placeholder key                                                                                                                                                                                                |
| `DATABASE_URL`                                            | ✅               | PostgreSQL connection string, e.g. `postgresql://user:password@host:5432/telehealth`. The shared database client enables TLS automatically for any non-localhost host; a managed database must use TLS too (`?sslmode=require`, plus `DATABASE_SSL_CA` when the certificate is not publicly trusted) |
| `REDIS_URL`                                               | optional         | Unset → in-process rate limits, cache and Socket.IO adapter (single instance only)                                                                                                                                                                                                                   |
| `CORS_ORIGIN`                                             | ✅               | Comma-separated browser origins. Must contain the public web URL                                                                                                                                                                                                                                     |
| `COOKIE_DOMAIN`                                           | optional         | Set for cross-subdomain deployments (e.g. `.tele-health.app`)                                                                                                                                                                                                                                        |
| `LIVEKIT_URL` / `LIVEKIT_API_KEY` / `LIVEKIT_API_SECRET`  | optional         | Unset → video endpoints return `403 Video consultation is not configured`                                                                                                                                                                                                                            |
| `AI_PROVIDER` / `AI_BASE_URL` / `AI_API_KEY` / `AI_MODEL` | optional         | Unset → AI recommendations return `503`. The provider is configuration: `openai-compatible` (NVIDIA NIM, OpenAI, Azure OpenAI, OpenRouter, Groq, DeepSeek, Mistral, vLLM, Ollama, LiteLLM, …) or `anthropic`. A legacy `NIM_API_KEY` alone still selects NVIDIA NIM.                                 |
| `AWS_*` / `S3_BUCKET`                                     | optional         | Unset → medical documents are written to local disk under `apps/api/uploads` (**not** acceptable for production)                                                                                                                                                                                     |
| `VAPID_*`                                                 | optional         | Unset → web push disabled                                                                                                                                                                                                                                                                            |
| `THROTTLE_LIMIT`, `CANCELLATION_WINDOW_HOURS`             | optional         | Defaults: 30 requests / 60 s, 24 h cancellation window                                                                                                                                                                                                                                               |
| `PAYMENTS_PROVIDER`                                       | optional         | The payment gateway: `mock` (default) runs a local checkout page — development only; `paymongo` charges real money (GCash, Maya, cards); `stripe` charges real money (cards, wallets). The gateway is selected by configuration alone — the app is provider-agnostic.                                |
| `AI_ALLOWED_REGIONS` / `AI_PROVIDER_RESIDENCY`            | optional         | The countries patient data may be processed in. With `AI_ALLOWED_REGIONS` set, the API refuses to boot when the configured model provider processes data outside them; a self-hosted endpoint declares its own country with `AI_PROVIDER_RESIDENCY`.                                                 |
| `AI_REQUIRE_PHI_ELIGIBLE`                                 | optional         | `true` makes the API refuse to boot unless the configured model provider can sign an agreement covering health data.                                                                                                                                                                                 |
| `PAYMENTS_ALLOW_MOCK`                                     | optional         | Leave unset/false in production — otherwise the API refuses to boot, so a misconfigured deployment cannot silently charge nobody. Set `true` only for an explicit demo deployment without a gateway account.                                                                                         |
| `PAYMONGO_SECRET_KEY` / `PAYMONGO_WEBHOOK_SECRET`         | with PayMongo    | Gateway API key and the secret the webhook signature is verified with                                                                                                                                                                                                                                |
| `STRIPE_SECRET_KEY` / `STRIPE_WEBHOOK_SECRET`             | with Stripe      | Gateway API key and the secret the webhook signature is verified with                                                                                                                                                                                                                                |
| `PAYMENTS_CURRENCY`                                       | optional         | Currency the consultation fee is charged in (default `PHP`)                                                                                                                                                                                                                                          |
| `WEB_APP_URL`                                             | optional         | Return URL handed to the payment provider (default `http://localhost:3000`)                                                                                                                                                                                                                          |

Never commit `.env`. Pass configuration through the process environment or process manager; `NEXT_PUBLIC_*` values are inlined at build time because the browser bundles them.

---

## 2. Build

From the repository root:

```bash
pnpm install --frozen-lockfile
pnpm build
```

`pnpm build` compiles every workspace package, the NestJS API (`apps/api/dist`) and the Next.js web app (`apps/web/.next`). Set `API_URL` before building: Next.js evaluates `rewrites()` during the build, so the `/api/*` proxy target is baked into the routes manifest and must point at an API origin reachable from the web server (for example `http://127.0.0.1:3001` on a single host or an internal hostname).

---

## 3. Deploy (Node.js processes)

Run the built processes under a supervisor (systemd, pm2, a PaaS host, or another process manager) so they restart on failure:

```bash
pnpm migrate                # apply committed Prisma 8 migrations
pnpm --filter api start     # API on PORT (default 3001)
pnpm --filter web start     # web app on port 3000
```

`apps/web/Procfile` starts the web process with `next start --port $PORT` for PaaS-style hosts. Keep the API port private and expose the web tier and API through a reverse proxy.

Migrations are applied by the deployment step **before** the API starts; the API never migrates on boot, so two versions can never race the schema during a rolling deploy.

### Deploy order on an existing host

```bash
git pull
pnpm install --frozen-lockfile
pnpm build
pnpm migrate
# restart the API, then the web process, via your process manager
```

To deploy without downtime, apply the migration first (it must remain compatible with the currently running version), then replace the API and web processes one at a time behind a load balancer or reverse proxy.

### Seeded demo accounts

`pnpm seed` creates `admin@example.com` / `doctor@example.com` /
`alice@example.com` (+ `bob@example.com`) with the passwords documented in
`packages/db/prisma/seed.ts`. **Never seed a production database.**

---

## 4. Health checks & monitoring

| Endpoint            | Tier      | Meaning                                                                        |
| ------------------- | --------- | ------------------------------------------------------------------------------ |
| `GET /` (API)       | liveness  | Process is up. Never touches the database                                      |
| `GET /health` (API) | readiness | `200` when PostgreSQL answers `SELECT 1`, `503` otherwise. Includes DB latency |
| `GET /api` (API)    | readiness | Same payload as `/health` (Nest route)                                         |
| `GET /health` (web) | liveness  | Next.js process is up                                                          |

```bash
curl -fsS http://localhost:3001/health   # {"status":"ok",...,"database":{"status":"healthy","latencyMs":3}}
curl -fsS http://localhost:3000/health
```

Point process-manager liveness probes and load-balancer checks at the web tier's `GET /health` and the API's readiness endpoint. The API's `GET /health` returns `503` when the database is unreachable so traffic is withheld instead of failing requests.

The API emits structured JSON logs (pino) with a per-request `x-request-id` header — capture stdout/stderr through the process manager or platform log viewer and use that id to trace a request across the web and API tiers.

---

## 5. Database operations

```bash
# Apply pending migrations (idempotent)
pnpm migrate

# Create a backup (pg_dump accepts the PostgreSQL URI)
pg_dump "$DATABASE_URL" | gzip > backup-$(date +%F).sql.gz

# Restore a backup
gunzip -c backup-2026-11-28.sql.gz | psql "$DATABASE_URL"

# Inspect the schema state
psql "$DATABASE_URL" -c '\dt'
```

Managed PostgreSQL providers also offer automated snapshots and point-in-time recovery; confirm the restore path in staging before a launch.

The Prisma 8 contract source lives in `packages/db/src/prisma/contract.prisma`;
migration packages live in `packages/db/migrations/app/<timestamp>_<name>/`
(`migration.ts`, `ops.json`, `migration.json`) with contract snapshots in
`packages/db/migrations/snapshots/`.

**Adding a migration**

```bash
pnpm --filter @telehealth/db exec prisma contract emit
pnpm --filter @telehealth/db exec prisma migration plan --name add_something
```

If the plan contains placeholders (for example a backfill), fill them in
`migration.ts` and self-emit with `node packages/db/migrations/app/<dir>/migration.ts`.
Commit the generated migration package and contract snapshot — the deployment
applies committed migrations with `pnpm migrate` (`prisma db migrate`), never
the contract directly. For a local development database, `pnpm db:update`
reconciles the live schema with the contract without writing a migration.

---

## 6. Routine operations

| Task                        | Command / action                                                                                                                    |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Restart the API             | Restart the API process via your process manager (or `pnpm --filter api start`)                                                     |
| View logs                   | Read API and web process logs from the process manager or platform log viewer (`journalctl -u telehealth-api -f`, `pm2 logs`, etc.) |
| Scale the web tier          | Run multiple web processes behind a load balancer or reverse proxy                                                                  |
| Scale the API               | Run multiple API processes with `REDIS_URL` configured so rate limits, cache, Socket.IO rooms, and scheduler locks are shared       |
| Update the deployment       | `git pull && pnpm install --frozen-lockfile && pnpm build && pnpm migrate`, then restart the API and web processes                  |
| Stop the app                | Stop the API and web processes; PostgreSQL data remains intact                                                                      |
| Rotate `BETTER_AUTH_SECRET` | Update `.env`, restart the API — **all users are signed out**                                                                       |
| Inspect the database        | `psql "$DATABASE_URL"`                                                                                                              |

---

## 7. Incident triage

| Symptom                                   | First checks                                                     | Likely fix                                                                                                                                                                                                                     |
| ----------------------------------------- | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| API process restarts                      | API process logs (process manager / platform log viewer)         | Missing or invalid env var — the API fails fast on bad configuration                                                                                                                                                           |
| API healthy, web returns 502              | Web process logs                                                 | `API_URL` points at the wrong address or was not set before `pnpm build`; rebuild the web app with the correct `API_URL`                                                                                                       |
| `503` on `/health`                        | Database status (`pg_isready` / provider dashboard) and API logs | Database unreachable, wrong credentials, or TLS mismatch. SSL errors in the API log mean `DATABASE_URL` is missing `?sslmode=require` or `DATABASE_SSL_CA` is missing/wrong for the managed certificate                        |
| Login fails                               | API logs (`grep -i auth`)                                        | `BETTER_AUTH_URL` / `CORS_ORIGIN` / `COOKIE_DOMAIN` mismatch with the public URL                                                                                                                                               |
| Emails never arrive                       | API logs (`grep -i resend`)                                      | Invalid `RESEND_API_KEY` or unverified `EMAIL_FROM`                                                                                                                                                                            |
| Video join returns 403                    | API logs (`grep -i livekit`)                                     | `LIVEKIT_*` not configured                                                                                                                                                                                                     |
| Payments stay "pending"                   | API logs (`grep -i "payment webhook"`)                           | The provider cannot reach `POST /api/payments/webhook` (public URL + reverse-proxy route) or the webhook secret does not match the gateway dashboard                                                                           |
| Payment webhook returns 400               | API logs (`grep -i "webhook"`)                                   | The signature did not verify — check the provider's webhook secret and that the raw body is forwarded unchanged by the proxy. The log line names the gateway that rejected the delivery                                        |
| A payment is stuck after a gateway outage | Admin console → Payments → **Reconcile**                         | The gateway does not replay missed webhooks. `payments.reconcile` asks the gateway for the current state and applies it                                                                                                        |
| API restarts on boot                      | API logs (`grep -i payments`)                                    | The selected provider is missing its credentials (`PAYMENTS_PROVIDER=paymongo` needs both PayMongo secrets, `stripe` both Stripe secrets), and a test-mode provider is refused in production unless `PAYMENTS_ALLOW_MOCK=true` |
| Rate limits too aggressive                | API logs (`grep -i throttle`)                                    | Lower `THROTTLE_LIMIT`; configure `REDIS_URL` for multi-instance deployments                                                                                                                                                   |
| Disk filling up                           | Check the uploads directory (`apps/api/uploads`) and S3 settings | Uploads are stored locally when S3 is unconfigured — configure S3 or prune `uploads/`                                                                                                                                          |

**Rollback**

```bash
git log --oneline -5
git checkout <previous-good-sha>
pnpm install --frozen-lockfile
pnpm build
# restart the API and web processes via your process manager
```

Database migrations are forward-only, and Prisma 8 databases are never reset in
place. If a migration must be reverted, author a new migration that undoes it —
never edit an already-applied migration package or snapshot. Roll back code only
when the previous version remains compatible with the migrated schema.

---

## 8. Security checklist before a production launch

- [ ] `BETTER_AUTH_SECRET` is random, ≥ 32 chars, stored in a secret manager (not in git)
- [ ] `RESEND_API_KEY` is a live key and `EMAIL_FROM` is verified
- [ ] `CORS_ORIGIN` contains only the public web origin
- [ ] `COOKIE_DOMAIN` matches the deployment domain (or is empty for a single domain)
- [ ] The API port is **not** publicly exposed — only the web tier/reverse proxy is
- [ ] TLS terminates at the reverse proxy (the app sets HSTS and a strict CSP)
- [ ] `AWS_*`/`S3_BUCKET` are configured — otherwise medical documents land on local disk
- [ ] `REDIS_URL` is set for more than one API instance (rate limits, cache, Socket.IO)
- [ ] PostgreSQL has automated backups and the restore path has been tested
- [ ] `GET /health` returns `200` on the API and web processes, and the process manager reports them running
- [ ] The seeded demo accounts do not exist in the production database
- [ ] A real gateway is selected (`PAYMENTS_PROVIDER=paymongo` or `stripe`) with live secrets, and the webhook URL (`POST /api/payments/webhook/<provider>`) is registered in the gateway dashboard
- [ ] `PAYMENTS_ALLOW_MOCK` is unset/false (no test-mode payments) and the boot log names the active gateway
- [ ] The payment provider's refund policy has been reviewed with the business owner

---

## 9. Continuous validation

| Workflow | What it proves                                                                                                                             |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `ci`     | Format, lint, typecheck, unit tests, coverage gates, HTTP e2e, real-Postgres e2e, tRPC contract drift, production build, web bundle budget |
| `e2e`    | Playwright flows (sign-up, booking, consultation) against locally built servers with PostgreSQL and Redis                                  |

Run the equivalent checks locally before pushing:

```bash
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm --filter api test:e2e
pnpm build
pnpm --filter web test:e2e
```

After building and starting the API and web processes, verify readiness:

```bash
curl -fsS http://localhost:3001/health
curl -fsS http://localhost:3000/health
```
