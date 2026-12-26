# Operations Runbook — Telehealth App

How to deploy, operate, verify and recover the Telehealth MVP.

- **Stack:** Next.js 16 web (port 3000) → NestJS 12 API (port 3001) → PostgreSQL 16 + Redis 8
- **Artifacts:** two production images (`telehealth-web`, `telehealth-api`) built from the repository root
- **Source of truth for configuration:** the repository-root `.env` (shared by the apps and by compose)

---

## 1. Configuration

Copy the template and fill it in — the apps and compose read the same file:

```bash
cp .env.docker.example .env
```

| Variable                                                  | Required         | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                |
| --------------------------------------------------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `BETTER_AUTH_SECRET`                                      | ✅               | ≥ 32 chars. Rotating it invalidates every session. Generate: `openssl rand -base64 48`                                                                                                                                                                                                                                                                                                                                               |
| `RESEND_API_KEY`                                          | ✅ in production | The API refuses to boot without it. Emails (verification, password reset) fail with a placeholder key                                                                                                                                                                                                                                                                                                                                |
| `DATABASE_URL`                                            | ✅               | Compose builds it from `POSTGRES_*`; set it explicitly when running outside compose. The shared database client enables TLS automatically for any non-localhost host — the compose stack therefore uses `?sslmode=disable` because PostgreSQL is reached over the private compose network. A managed database must **not** disable TLS: use `?sslmode=require` (plus `DATABASE_SSL_CA` when the certificate is not publicly trusted) |
| `REDIS_URL`                                               | optional         | Unset → in-process rate limits, cache and Socket.IO adapter (single instance only)                                                                                                                                                                                                                                                                                                                                                   |
| `CORS_ORIGIN`                                             | ✅               | Comma-separated browser origins. Must contain the public web URL                                                                                                                                                                                                                                                                                                                                                                     |
| `COOKIE_DOMAIN`                                           | optional         | Set for cross-subdomain deployments (e.g. `.tele-health.app`)                                                                                                                                                                                                                                                                                                                                                                        |
| `LIVEKIT_URL` / `LIVEKIT_API_KEY` / `LIVEKIT_API_SECRET`  | optional         | Unset → video endpoints return `403 Video consultation is not configured`                                                                                                                                                                                                                                                                                                                                                            |
| `AI_PROVIDER` / `AI_BASE_URL` / `AI_API_KEY` / `AI_MODEL` | optional         | Unset → AI recommendations return `503`. The provider is configuration: `openai-compatible` (NVIDIA NIM, OpenAI, Azure OpenAI, OpenRouter, Groq, DeepSeek, Mistral, vLLM, Ollama, LiteLLM, …) or `anthropic`. A legacy `NIM_API_KEY` alone still selects NVIDIA NIM.                                                                                                                                                                 |
| `AWS_*` / `S3_BUCKET`                                     | optional         | Unset → medical documents are written to the API container's local disk (**not** acceptable for production)                                                                                                                                                                                                                                                                                                                          |
| `VAPID_*`                                                 | optional         | Unset → web push disabled                                                                                                                                                                                                                                                                                                                                                                                                            |
| `THROTTLE_LIMIT`, `CANCELLATION_WINDOW_HOURS`             | optional         | Defaults: 30 requests / 60 s, 24 h cancellation window                                                                                                                                                                                                                                                                                                                                                                               |
| `PAYMENTS_PROVIDER`                                       | optional         | The payment gateway: `mock` (default) runs a local checkout page — development only; `paymongo` charges real money (GCash, Maya, cards); `stripe` charges real money (cards, wallets). The gateway is selected by configuration alone — the app is provider-agnostic.                                                                                                                                                                |
| `AI_ALLOWED_REGIONS` / `AI_PROVIDER_RESIDENCY`            | optional         | The countries patient data may be processed in. With `AI_ALLOWED_REGIONS` set, the API refuses to boot when the configured model provider processes data outside them; a self-hosted endpoint declares its own country with `AI_PROVIDER_RESIDENCY`.                                                                                                                                                                                 |
| `AI_REQUIRE_PHI_ELIGIBLE`                                 | optional         | `true` makes the API refuse to boot unless the configured model provider can sign an agreement covering health data.                                                                                                                                                                                                                                                                                                                 |
| `PAYMENTS_ALLOW_MOCK`                                     | optional         | The compose bundle sets it to `true` so the demo stack boots without a gateway account. **A real deployment must leave it unset/false** — otherwise the API refuses to boot, so a misconfigured stack cannot silently charge nobody                                                                                                                                                                                                  |
| `PAYMONGO_SECRET_KEY` / `PAYMONGO_WEBHOOK_SECRET`         | with PayMongo    | Gateway API key and the secret the webhook signature is verified with                                                                                                                                                                                                                                                                                                                                                                |
| `STRIPE_SECRET_KEY` / `STRIPE_WEBHOOK_SECRET`             | with Stripe      | Gateway API key and the secret the webhook signature is verified with                                                                                                                                                                                                                                                                                                                                                                |
| `PAYMENTS_CURRENCY`                                       | optional         | Currency the consultation fee is charged in (default `PHP`)                                                                                                                                                                                                                                                                                                                                                                          |
| `WEB_APP_URL`                                             | optional         | Return URL handed to the payment provider (default `http://localhost:3000`)                                                                                                                                                                                                                                                                                                                                                          |

**Never** bake secrets into an image. The Dockerfiles take configuration from the runtime environment only; `NEXT_PUBLIC_*` values are build-time because the browser inlines them.

---

## 2. Build the images

```bash
docker compose build            # both images
docker compose build api        # single service
```

Equivalent raw commands (build context is always the repository root):

```bash
docker build -f apps/api/Dockerfile -t telehealth-api .
docker build -f apps/web/Dockerfile -t telehealth-web .
```

Both images are multi-stage: the final API image contains only the production
dependency closure (`pnpm deploy --prod`), the web image only the Next.js
standalone server. Both run as the unprivileged `node` user.

---

## 3. Deploy (single host / docker compose)

```bash
docker compose up -d --build    # build + start (migrations run first)
docker compose run --rm seed    # optional: demo accounts
docker compose ps               # health status
docker compose logs -f api
```

Compose applies the schema through the dedicated `migrate` job **before** the
API starts; the API never migrates on boot, so two versions can never race the
schema during a rolling deploy.

### Deploy order on an existing host

```bash
git pull
docker compose build
docker compose up -d            # migrate → api → web
```

To deploy without downtime, run the migration first, then replace the API and
web containers one at a time (`docker compose up -d api` → `docker compose up -d web`).

### Seeded demo accounts

`docker compose run --rm seed` creates `admin@example.com` / `doctor@example.com` /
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

Both images declare a `HEALTHCHECK`, so `docker compose ps` shows `healthy`
once the container is serving. The web tier depends on the API's readiness, so
traffic is only routed to a web container whose API can reach the database.

Log format: the API emits structured JSON (pino) with a per-request `x-request-id`
header — use that id to trace a request across the web and API tiers.

---

## 5. Database operations

```bash
# Apply pending migrations (idempotent)
docker compose run --rm migrate

# Create a backup
docker compose exec -T postgres pg_dump -U telehealth -d telehealth | gzip > backup-$(date +%F).sql.gz

# Restore a backup
gunzip -c backup-2026-11-28.sql.gz | docker compose exec -T postgres psql -U telehealth -d telehealth

# Inspect the schema state
docker compose exec postgres psql -U telehealth -d telehealth -c '\dt'
```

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
applies committed migrations with `prisma db migrate`, never the contract
directly. For a local development database, `pnpm db:update` reconciles the
live schema with the contract without writing a migration.

---

## 6. Routine operations

| Task                        | Command                                                                                                              |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Restart the API             | `docker compose restart api`                                                                                         |
| View logs                   | `docker compose logs -f api` / `docker compose logs -f web`                                                          |
| Scale the web tier          | `docker compose up -d --scale web=2` (requires a load balancer; Socket.IO needs the Redis adapter, which is enabled) |
| Update the stack            | `git pull && docker compose up -d --build`                                                                           |
| Stop (keep data)            | `docker compose down`                                                                                                |
| Stop and wipe data          | `docker compose down -v` ⚠️ destroys the database                                                                    |
| Rotate `BETTER_AUTH_SECRET` | update `.env`, `docker compose up -d api` — **all users are signed out**                                             |
| Inspect the database        | `docker compose exec postgres psql -U telehealth -d telehealth`                                                      |

---

## 7. Incident triage

| Symptom                                   | First checks                                                          | Likely fix                                                                                                                                                                                                                     |
| ----------------------------------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| API container restarts                    | `docker compose logs api`                                             | Missing/invalid env var — the API fails fast on bad configuration                                                                                                                                                              |
| API healthy, web 502                      | `docker compose logs web`                                             | `API_URL` build arg points at the wrong address; the rewrites are baked at build time                                                                                                                                          |
| `503` on `/health`                        | `docker compose exec postgres pg_isready -U telehealth -d telehealth` | Database unreachable — check the postgres container and its volume. SSL errors in the API log mean the database URL is missing `?sslmode=disable` (compose) or requires TLS (`sslmode=require`)                                |
| Login fails                               | `docker compose logs api \| grep -i auth`                             | `BETTER_AUTH_URL`/`CORS_ORIGIN`/`COOKIE_DOMAIN` mismatch with the public URL                                                                                                                                                   |
| Emails never arrive                       | `docker compose logs api \| grep -i resend`                           | Invalid `RESEND_API_KEY` or unverified `EMAIL_FROM`                                                                                                                                                                            |
| Video join returns 403                    | `docker compose logs api \| grep -i livekit`                          | `LIVEKIT_*` not configured                                                                                                                                                                                                     |
| Payments stay "pending"                   | `docker compose logs api \| grep -i "payment webhook"`                | The provider cannot reach `POST /api/payments/webhook` (public URL + reverse-proxy route) or the webhook secret does not match the gateway dashboard                                                                           |
| Payment webhook returns 400               | `docker compose logs api \| grep -i "webhook"`                        | The signature did not verify — check the provider's webhook secret and that the raw body is forwarded unchanged by the proxy. The log line names the gateway that rejected the delivery                                        |
| A payment is stuck after a gateway outage | Admin console → Payments → **Reconcile**                              | The gateway does not replay missed webhooks. `payments.reconcile` asks the gateway for the current state and applies it                                                                                                        |
| API restarts on boot                      | `docker compose logs api \| grep -i payments`                         | The selected provider is missing its credentials (`PAYMENTS_PROVIDER=paymongo` needs both PayMongo secrets, `stripe` both Stripe secrets), and a test-mode provider is refused in production unless `PAYMENTS_ALLOW_MOCK=true` |
| Rate limits too aggressive                | `docker compose logs api \| grep -i throttle`                         | Lower `THROTTLE_LIMIT`; ensure Redis is configured for multi-instance deployments                                                                                                                                              |
| Disk filling up                           | `docker system df`                                                    | Uploads are stored locally when S3 is unconfigured — configure S3 or prune `uploads/`                                                                                                                                          |

**Rollback**

```bash
git log --oneline -5
git checkout <previous-good-sha>
docker compose up -d --build
```

Database migrations are forward-only, and Prisma 8 databases are never reset in
place. If a migration must be reverted, author a new migration that undoes it —
never edit an already-applied migration package or snapshot.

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
- [ ] Postgres has automated backups and the restore path has been tested
- [ ] `docker compose ps` shows every service `healthy`
- [ ] The seeded demo accounts do not exist in the production database
- [ ] A real gateway is selected (`PAYMENTS_PROVIDER=paymongo` or `stripe`) with live secrets, and the webhook URL (`POST /api/payments/webhook/<provider>`) is registered in the gateway dashboard
- [ ] `PAYMENTS_ALLOW_MOCK` is unset/false (no test-mode payments) and the boot log names the active gateway
- [ ] The payment provider's refund policy has been reviewed with the business owner

---

## 9. Continuous validation

| Workflow | What it proves                                                                                                                                           |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ci`     | Format, lint, typecheck, unit tests, coverage gates, HTTP e2e, real-Postgres e2e, tRPC contract drift, production build                                  |
| `e2e`    | Playwright flows (sign-up, booking, consultation) against locally built servers                                                                          |
| `deploy` | The Docker images build, the compose stack boots, migrations apply, the seeded database works and the containerized app passes the read-only smoke suite |

Run the deployment bundle locally before pushing:

```bash
docker compose up -d --build && docker compose ps
curl -fsS http://localhost:3001/health
```
