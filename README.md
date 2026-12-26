<div align="center">
  <img src="apps/web/public/logo.png" alt="Telehealth App logo" width="112" />
</div>

<h1 align="center">Telehealth App</h1>

<p align="center">
  Video consultations, appointments, medical records, and care coordination for patients, doctors, and administrators.
</p>

<p align="center">
  <a href="https://github.com/leodyversemilla07/telehealth-app/actions/workflows/ci.yml"><img src="https://github.com/leodyversemilla07/telehealth-app/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI" /></a>
  <a href="https://github.com/leodyversemilla07/telehealth-app/actions/workflows/e2e.yml"><img src="https://github.com/leodyversemilla07/telehealth-app/actions/workflows/e2e.yml/badge.svg?branch=main" alt="E2E" /></a>
  <img src="https://img.shields.io/badge/Node.js-%E2%89%A524-339933?logo=node.js&logoColor=white" alt="Node.js >= 24" />
  <img src="https://img.shields.io/badge/pnpm-12.23.0-F69220?logo=pnpm&logoColor=white" alt="pnpm 12.23.0" />
  <img src="https://img.shields.io/badge/TypeScript-6-3178C6?logo=typescript&logoColor=white" alt="TypeScript 6" />
  <img src="https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white" alt="PostgreSQL 16" />
</p>

> [!NOTE]
> This repository is an MVP built for the WC Launchpad Builder Round. It covers the full patient, doctor, and admin flows, but formal privacy, regulatory, and data-residency review is still required before a production launch.

## Overview

Telehealth App is a full-stack, role-based telehealth platform built for Philippine healthcare delivery. Patients can find licensed doctors, book and attend video consultations, message their care team, and review their records and prescriptions. Doctors manage availability, consultations, clinical notes, and prescriptions. Administrators approve doctor credentials, manage users, and review audit activity.

The monorepo is organized around a typed tRPC/REST API, a Next.js application, and shared packages for authentication, database access, environment loading, UI components, and common schemas.

## Features

### For patients

- Discover doctors by name, specialty, and availability
- Describe symptoms and get AI-assisted doctor recommendations
- Book, reschedule, and cancel appointments in Philippine Time (PHT)
- Give explicit, appointment-scoped consent to share health data with the selected doctor (versioned notice, recorded in the audit trail)
- Join LiveKit video consultations from the appointment
- Chat with doctors in real time
- View consultation history, medical records, and prescriptions
- Receive in-app, web push, and email notifications
- Manage profile, health information, privacy consent, and notification preferences
- Enable TOTP two-factor authentication and review security alerts

### For doctors

- Register with PRC license details and complete a professional profile
- Publish a public profile once approved by an administrator
- Manage weekly availability, slot durations, and time off
- Work through consultation queues and admit patients from the waiting room
- Record consultation notes and issue electronic prescriptions
- View patient consultation history and prior records
- Chat with patients and manage notification preferences

### For administrators

- Dashboard with platform activity and reports
- User management, including account status and role controls
- Doctor approval and PRC license verification
- Audit log review and security alert monitoring
- Daily PRC re-verification and data-retention jobs

### Platform

- Email/password authentication with required email verification
- TOTP two-factor authentication with backup codes
- Account lockout after repeated failed sign-ins
- Role-based access control and server-side route guards
- Rate limiting, CSRF protection, and HTTP-only session cookies
- Real-time notifications and chat over Socket.IO
- Private medical document upload with local or S3-backed storage
- Light and dark themes built on a shared design system

## Tech stack

| Area         | Technology                                                                                                                   |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| Frontend     | Next.js 16 (App Router, Turbopack), React 19, Tailwind CSS v4, Base UI, TanStack Query, Socket.IO client, LiveKit Components |
| Backend      | NestJS 12, Express 5, tRPC 11, Zod, Pino, Socket.IO                                                                          |
| Data         | PostgreSQL 16, Prisma ORM 8, Redis (optional for shared rate limits, cache, and Socket.IO rooms)                             |
| Auth         | Better Auth 1.7 — email/password, email verification, TOTP 2FA, account lockout, RBAC                                        |
| Integrations | LiveKit (video), Resend (email), a configurable model provider (AI recommendations), S3-compatible storage, Web Push (VAPID) |
| Tooling      | pnpm 12.23.0, Turborepo 2.11, Biome 2, TypeScript 6, Jest 30, Vitest 5, Playwright 1.65.1                                    |

## Architecture

```mermaid
flowchart LR
  Web["Next.js web<br/>apps/web"] -->|"tRPC + REST"| API["NestJS API<br/>apps/api"]
  API --> DB[("PostgreSQL 16")]
  API --> Redis[("Redis<br/>optional")]
  API --> LiveKit["LiveKit"]
  API --> Resend["Resend"]
  API --> LLM["Model provider<br/>(configurable)"]
  API --> Storage["Local uploads / S3"]
  API -->|"Socket.IO"| Web
```

The HTTP surface is intentionally hybrid:

- **tRPC** at `/api/trpc` for domain modules with shared Zod contracts and end-to-end types.
- **REST** at `/api/*` for authentication, video, chat, uploads, push, admin operations, and other streaming or third-party modules.

Both layers share the same NestJS DI container, services, and Better Auth session. The generated tRPC contract is committed and checked in CI to prevent client/server drift.

## Monorepo layout

```text
telehealth-app/
├── apps/
│   ├── api/                 # NestJS API — tRPC routers, REST controllers, jobs, integrations
│   └── web/                 # Next.js app — patient, doctor, and admin portals
├── packages/
│   ├── auth/                # Better Auth server/client config, password and lockout utilities
│   ├── db/                  # Prisma 8 contract, migrations, seed, shared DB client
│   ├── env/                 # Root .env loader and validation
│   ├── shared/              # Shared Zod schemas, types, and utilities
│   ├── typescript-config/   # Shared TypeScript configuration
│   └── ui/                  # Base UI + Tailwind component library
├── docs/                    # Software requirements and design system
├── .github/workflows/       # CI, E2E, and Dependabot auto-merge
├── turbo.json
└── pnpm-workspace.yaml
```

## Getting started

### Prerequisites

- **Node.js 24 or newer**
- **pnpm 12.23.0** (`corepack enable` is the simplest way to get the pinned version)
- **PostgreSQL 16** running locally or reachable over the network
- Optional: Redis, a LiveKit project, a Resend account and verified sender domain, a model provider key for the AI features, and an S3-compatible bucket

### 1. Install dependencies

```bash
git clone https://github.com/leodyversemilla07/telehealth-app.git
cd telehealth-app
corepack enable
pnpm install
```

### 2. Configure the environment

The workspace uses a **single root `.env`**; there are no per-app environment files. `.env.local` is merged on top of `.env` and takes precedence.

```bash
cp .env.example .env
```

Set at minimum:

```dotenv
DATABASE_URL="postgresql://user:password@localhost:5432/telehealth"
BETTER_AUTH_SECRET="<at least 32 characters>"
BETTER_AUTH_URL="http://localhost:3001"
CORS_ORIGIN="http://localhost:3000,http://localhost:3001"
API_URL="http://localhost:3001"
```

Generate a secret with:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

> [!IMPORTANT]
> `RESEND_API_KEY` is optional for booting the API, but email verification and password reset depend on it. Without a working Resend key, those emails fail and users cannot complete verification. LiveKit and NVIDIA NIM are also optional: video endpoints return `403` and AI recommendations return `503` until their credentials are configured.

### 3. Set up the database

```bash
pnpm migrate    # apply committed Prisma 8 migrations
pnpm seed       # seed demo data
```

While iterating on the schema locally, `pnpm db:update` reconciles a development database with the current contract without writing a migration file.

The seed script creates demo admin, doctor, and patient accounts. See `packages/db/prisma/seed.ts` for the credentials and seeded profiles.

### 4. Start developing

```bash
pnpm dev
```

| Service                  | URL                            |
| ------------------------ | ------------------------------ |
| Web app                  | http://localhost:3000          |
| API                      | http://localhost:3001          |
| Swagger (non-production) | http://localhost:3001/api/docs |

The web app proxies `/api/*` to `API_URL`, so browser requests stay same-origin by default.

## Environment variables

The full validated schema lives in `apps/api/src/config/env.validation.ts`. The most important variables are:

| Variable                                                                   | Required   | Purpose                                                                                              |
| -------------------------------------------------------------------------- | ---------- | ---------------------------------------------------------------------------------------------------- |
| `DATABASE_URL`                                                             | Yes        | PostgreSQL connection string                                                                         |
| `BETTER_AUTH_SECRET`                                                       | Yes        | Auth signing secret, minimum 32 characters                                                           |
| `BETTER_AUTH_URL`                                                          | No         | Public API base URL, defaults to `http://localhost:3001`                                             |
| `CORS_ORIGIN`                                                              | No         | Comma-separated allowed origins                                                                      |
| `API_URL`                                                                  | No         | API origin used by Next.js rewrites and server-side session checks                                   |
| `WEB_URL`                                                                  | No         | Web origin used by Playwright and cross-origin links                                                 |
| `NEXT_PUBLIC_API_URL`                                                      | No         | Client-side API URL; leave empty for same-origin rewrites                                            |
| `RESEND_API_KEY`                                                           | Production | Resend key for verification, reset, and notification emails                                          |
| `EMAIL_FROM`                                                               | No         | Verified sender address for outbound email                                                           |
| `REDIS_URL`                                                                | No         | Shared rate limits, cache, and Socket.IO adapter for multi-instance deployments                      |
| `LIVEKIT_URL` / `LIVEKIT_API_KEY` / `LIVEKIT_API_SECRET`                   | No         | Enables video consultations                                                                          |
| `AI_PROVIDER` / `AI_BASE_URL` / `AI_API_KEY` / `AI_MODEL`                  | No         | Enables AI symptom analysis and doctor recommendations (any OpenAI-compatible endpoint or Anthropic) |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY`                                   | No         | Web push notifications                                                                               |
| `AWS_REGION` / `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` / `S3_BUCKET` | No         | Switches uploads from local disk to private S3 storage                                               |
| `SESSION_EXPIRY_SECONDS`                                                   | No         | Session lifetime, defaults to 7 days                                                                 |
| `CANCELLATION_WINDOW_HOURS`                                                | No         | Minimum patient cancellation notice, defaults to 24                                                  |
| `THROTTLE_LIMIT`                                                           | No         | API requests per 60-second window, defaults to 30                                                    |
| `COOKIE_DOMAIN`                                                            | Production | Cookie domain for cross-subdomain sessions                                                           |

Data-retention windows for notifications, security alerts, and audit logs can also be overridden with the `RETENTION_*_DAYS` variables documented in `.env.example`.

## Available scripts

Run these from the repository root.

| Command                      | Description                                |
| ---------------------------- | ------------------------------------------ |
| `pnpm dev`                   | Start all apps in watch mode via Turborepo |
| `pnpm build`                 | Build every workspace package and app      |
| `pnpm start`                 | Start the built API                        |
| `pnpm lint`                  | Run Biome lint across the workspace        |
| `pnpm format`                | Format and fix with Biome                  |
| `pnpm format:check`          | Check formatting without writing           |
| `pnpm typecheck`             | Type-check all workspaces                  |
| `pnpm test`                  | Run all unit tests                         |
| `pnpm test:api`              | Run API unit tests                         |
| `pnpm test:web`              | Run web unit tests                         |
| `pnpm test:e2e`              | Run the web Playwright suite               |
| `pnpm migrate`               | Apply committed Prisma 8 migrations        |
| `pnpm db:update`             | Sync a dev database with the contract      |
| `pnpm db:seed` / `pnpm seed` | Seed demo data                             |
| `pnpm db:studio`             | Open Prisma Studio                         |
| `pnpm contract:emit`         | Regenerate the emitted contract artefacts  |

Scoped commands are also available, for example `pnpm --filter api test:e2e` and `pnpm --filter web test:cov`.

## API surface

### tRPC routers

Routers live beside their domain as `*.router.ts`, with Zod contracts in `*.contracts.ts`. Middleware handles throttling, logging, authentication, and role checks. Regenerate the committed client contract with `pnpm --filter api trpc:generate` after changing a router.

| Router            | Highlights                                                            |
| ----------------- | --------------------------------------------------------------------- |
| `admin`           | Dashboard, reports, user/doctor lists, approvals, roles, bans         |
| `appointments`    | Create, list, upcoming/history, update status, cancel, reschedule     |
| `auditLogs`       | Searchable, paginated audit trail                                     |
| `availability`    | Weekly schedule, time off, public available slots                     |
| `chat`            | Conversations, messages, contacts, read state                         |
| `consent`         | Consent records, withdrawal and export for an appointment             |
| `doctors`         | Public list and detail, registration, own profile                     |
| `documents`       | Documents scoped to an appointment                                    |
| `notifications`   | List, unread count, preferences, mark read                            |
| `patients`        | Current patient profile                                               |
| `payments`        | Checkout, own payments, refunds, provider registry and reconciliation |
| `push`            | VAPID key, subscription registration                                  |
| `recommendations` | AI symptom analysis and doctor recommendations                        |
| `records`         | Consultations, records, prescriptions, doctor and patient views       |
| `reviews`         | Create, list by doctor, own reviews                                   |
| `securityAlerts`  | User-facing security alerts                                           |
| `users`           | Profile, sessions, account deletion                                   |

### REST modules

REST covers the edge surface only — the routes that need a raw body, a
stream or a third-party signature. See `docs/SRS.md` Appendix B for the
full rule.

| Module                  | Description                                                   |
| ----------------------- | ------------------------------------------------------------- |
| `/api/auth/*`           | Better Auth sign-in, sign-up, verification, reset, 2FA, OAuth |
| `/api/documents/*`      | Multipart upload and authorized binary download               |
| `/api/users/me/avatar`  | Multipart avatar upload                                       |
| `/api/users/public`     | Public doctor directory (no PHI)                              |
| `/api/payments/webhook` | Payment provider webhooks (raw body + signature verification) |
| `/api/video/*`          | LiveKit consultation rooms and tokens                         |

API errors use a consistent shape: `{ error, code, details? }`.

## Database

The Prisma 8 contract, migrations, seed, and shared client live in `packages/db`:

- Contract: `packages/db/src/prisma/contract.prisma` (emits `contract.json` and `contract.d.ts` beside it)
- Migrations: `packages/db/migrations/app` with contract snapshots in `packages/db/migrations/snapshots`
- Shared client: `packages/db/src/prisma/db.ts`, re-exported through `@telehealth/db`

Create a new migration after editing the contract:

```bash
pnpm contract:emit
pnpm --filter @telehealth/db exec prisma migration plan --name <migration-name>
pnpm migrate
```

There are 21 models across five areas:

- **Auth:** `User`, `Session`, `Account`, `Verification`, `twoFactor`
- **Profiles:** `PatientProfile`, `DoctorProfile`, `AvailabilitySchedule`, `TimeOff`
- **Care:** `Appointment`, `Consultation`, `Prescription`, `MedicalDocument`
- **Communication:** `Notification`, `NotificationPreference`, `PushSubscription`, `ChatMessage`
- **Security and quality:** `ConsentLog`, `AuditLog`, `SecurityAlert`, `Review`

## Security

- Email verification is required before sign-in
- TOTP two-factor authentication with backup codes
- Account lockout after five failed sign-in attempts
- Password complexity checks: 8–128 characters with upper, lower, number, and special characters
- Seven-day sessions with 24-hour rotation, HTTP-only cookies, `SameSite=Lax`, and secure cookies in production
- Rate limiting on API and authentication routes
- Role-based access control plus Next.js server-side route guards
- Audit logs for sensitive actions, consent logs at registration and per consultation, and security alert emails
- Appointment-scoped consultation consent enforced server-side: booking is rejected unless the patient accepts the current data-sharing notice, and the grant is stored with the appointment
- PRC license verification with a daily re-verification job
- Scheduled retention purges for notifications, security alerts, and audit logs
- Upload validation by magic bytes, allowed types, and a 10 MB size limit

## Testing and CI

```bash
pnpm test                          # all unit tests
pnpm --filter api test:e2e         # API HTTP e2e with a mocked Prisma 8 runtime
pnpm --filter api test:e2e:db      # API e2e against real Postgres and Redis
pnpm --filter web test:e2e         # Playwright end-to-end suite
pnpm --filter api test:cov         # API coverage gate
pnpm --filter web test:cov         # web coverage gate
```

The `ci` workflow runs a frozen install, lockfile drift check, format check, lint, typecheck, unit tests, coverage gates, API e2e suites, tRPC contract drift check, and a full build. The `e2e` workflow boots the app against PostgreSQL and Redis and runs the Playwright suite. The `deploy` workflow builds both production Docker images, brings the compose stack up (migrations → API → web), seeds the database and runs the read-only smoke suite against the containerized app. Dependabot opens weekly npm minor/patch updates and monthly GitHub Actions updates, with auto-merge configured for eligible npm updates.

## Deployment

The repository ships a containerized deployment bundle: multi-stage Dockerfiles for both apps, a compose stack with PostgreSQL and Redis, health checks, and an operations runbook.

```bash
cp .env.docker.example .env      # then set BETTER_AUTH_SECRET and RESEND_API_KEY
docker compose up -d --build      # build, migrate, start api + web
docker compose run --rm seed      # optional: demo accounts
docker compose ps                 # health status
curl -fsS http://localhost:3001/health   # readiness (includes database latency)
```

- `apps/api/Dockerfile` — multi-stage; the runtime image carries only the production dependency closure.
- `apps/web/Dockerfile` — Next.js standalone output; the API URL is a build argument because the `/api/*` proxy is baked into the routes manifest.
- `docker-compose.yml` — PostgreSQL 16, Redis 8, a one-shot migration job, the API and the web tier, with health-based startup ordering.
- [`docs/OPERATIONS.md`](docs/OPERATIONS.md) — configuration, deploy/rollback, backups, incident triage and the pre-launch security checklist.

## Production notes

> [!WARNING]
> This MVP has not undergone formal regulatory, privacy, or security review. Do not use it with real patient data until those reviews, data-residency decisions, and production hardening are complete.
- Video requires `LIVEKIT_*`; without it the video endpoints return `403 Video consultation is not configured`.
- AI recommendations require a model provider (`AI_PROVIDER` plus its key and model); without one the endpoint returns `503`. Any OpenAI-compatible endpoint or Anthropic's Messages API works.
- Local file storage is the default in development. Set the `AWS_*` and `S3_BUCKET` variables to use private S3 storage.
- Redis is optional for a single API instance. Configure `REDIS_URL` before running multiple instances so rate limits, Socket.IO rooms, and scheduled-job locks are shared.
- Swagger is only served outside production.
- The deployment bundle (Dockerfiles + compose stack) is the supported deployment path; see [Deployment](#deployment) and the [operations runbook](docs/OPERATIONS.md). The web app and API can also be deployed independently, provided PostgreSQL, the root environment variables, and any optional integrations are available.

## Documentation

- [Software Requirements Specification](docs/SRS.md) — product scope, functional and non-functional requirements, data model, and API route map
- [Operations Runbook](docs/OPERATIONS.md) — deployment, configuration, health checks, backups, incident triage
- [Design System](docs/DESIGN-SYSTEM.md) — color tokens, semantic status colors, and component usage
- [API README](apps/api/README.md) — backend architecture, modules, environment details, and testing
- [Web README](apps/web/README.md) — frontend routes, features, and data fetching
- [Production Readiness Assessment](docs/PRODUCTION-READINESS.md) — formal-review status, verified security posture, and launch sequence
- [Formal review briefs](docs/reviews/README.md) — the privacy, regulatory, data-residency and accessibility reviews that must be completed before handling real patient data
- Package READMEs — [`@telehealth/env`](packages/env/README.md), [`@telehealth/db`](packages/db/README.md), [`@telehealth/shared`](packages/shared/README.md), [`@telehealth/ui`](packages/ui/README.md), [`@telehealth/auth`](packages/auth/README.md), [`@workspace/typescript-config`](packages/typescript-config/README.md)
