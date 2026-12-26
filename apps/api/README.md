<div align="center">
  <img src="../web/public/logo.png" alt="Telehealth App logo" width="112" />
</div>

<h1 align="center">Telehealth App API</h1>

<p align="center">
  NestJS backend for appointments, video consultations, medical records, real-time messaging, and role-based administration.
</p>

<p align="center">
  <a href="https://github.com/leodyversemilla07/telehealth-app/actions/workflows/ci.yml"><img src="https://github.com/leodyversemilla07/telehealth-app/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI" /></a>
  <a href="https://github.com/leodyversemilla07/telehealth-app/actions/workflows/e2e.yml"><img src="https://github.com/leodyversemilla07/telehealth-app/actions/workflows/e2e.yml/badge.svg?branch=main" alt="E2E" /></a>
  <img src="https://img.shields.io/badge/NestJS-12-E0234E?logo=nestjs&logoColor=white" alt="NestJS 12" />
  <img src="https://img.shields.io/badge/tRPC-11-2596BE?logo=trpc&logoColor=white" alt="tRPC 11" />
  <img src="https://img.shields.io/badge/PostgreSQL-16-4169E1?logo=postgresql&logoColor=white" alt="PostgreSQL 16" />
</p>

> [!NOTE]
> This API is the backend for the WC Launchpad Builder Round MVP. It covers the full patient, doctor, and admin flows, but formal privacy, regulatory, and data-residency review is still required before it handles real patient data.

## Overview

The API is a NestJS 12 application on Express 5. It owns authentication, role-based access control, appointment scheduling, availability, video consultation tokens, medical documents, clinical records, prescriptions, chat, notifications, AI-assisted specialty recommendations, consent tracking, audit logs, and administrative operations.

Two HTTP surfaces share one NestJS dependency-injection container, the same services, and the same Better Auth session:

- **tRPC** at `/api/trpc` for domain modules with shared Zod contracts and end-to-end types.
- **REST** at `/api/*` for the edge surface only: authentication, multipart uploads, binary downloads and third-party callbacks.

This is a deliberate migration state, not two separate applications. A service is written once and exposed through whichever boundary fits the module.

## Architecture

```mermaid
flowchart TB
  Web["Next.js web app"] -->|"tRPC /api/trpc"| TRPC["tRPC routers"]
  Web -->|"REST /api/*"| REST["REST controllers"]
  Web <-->|"Socket.IO /socket.io"| Socket["Socket.IO gateway"]

  TRPC --> Services["Domain services"]
  REST --> Services
  Socket --> Services

  Services --> Prisma["Prisma ORM 8"]
  Prisma --> PG[("PostgreSQL 16")]
  Services --> Redis[("Redis<br/>optional")]
  Services --> LiveKit["LiveKit"]
  Services --> Resend["Resend"]
  Services --> LLM["Model provider<br/>(configurable)"]
  Services --> Storage["Local uploads / S3"]
```

### Why both tRPC and REST?

| Surface | Best for                                                          | Examples                                                                                                                                                                             |
| ------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| tRPC    | Typed domain queries and mutations consumed by `apps/web`         | Admin, appointments, audit logs, availability, chat, consent, doctors, documents, notifications, patients, payments, push, recommendations, records, reviews, security alerts, users |
| REST    | Auth, file streaming, multipart uploads, third-party integrations | Better Auth, documents, user avatar/public directory, payment provider webhooks, video                                                                                               |

Both surfaces enforce the same authorization rules. tRPC procedures declare `meta.roles` and run `AuthMiddleware` plus `RolesMiddleware`; REST controllers use Better Auth's `@Roles` decorator and the global `Require2FaInterceptor`. Privileged roles (`DOCTOR`, `ADMIN`) must have 2FA enabled before reaching protected endpoints on either surface.

### Request lifecycle

1. `main.ts` loads the workspace-root environment **before any other import**, then calls `createApp()`.
2. `createApp()` installs Helmet, CORS, response compression, the global exception filter, request IDs, the 2FA interceptor, validation, Swagger (non-production), and Socket.IO.
3. REST requests pass through the global `/api` prefix and the throttler, which uses Redis when configured.
4. tRPC requests pass through throttle, logging, and domain-error middleware before the procedure's auth and role middleware.
5. Errors are normalized to `{ statusCode, timestamp, path, requestId, message, error, code, details? }`.

### Consultation payments

The consultation fee is the doctor's listed `pricePerVisit`; the client never
sends an amount (`F-PAY-01`). The payment layer is **provider-agnostic**
(`F-PAY-09`): the booking flow, the webhook handling and the admin console
work against one canonical contract, and the gateway is chosen by
configuration.

| Layer                                            | File(s)                         | Responsibility                                                                    |
| ------------------------------------------------ | ------------------------------- | --------------------------------------------------------------------------------- |
| Canonical contract                               | `payments/payment-provider.ts`  | Checkout, refund, `fetchPayment`, canonical webhook events, declared capabilities |
| Registry (the only place that knows gateway ids) | `payments/payment-providers.ts` | Provider ids, labels, required credentials, factories                             |
| Adapters                                         | `payments/providers/*.ts`       | One file per gateway: API shape, signature scheme, event translation              |
| Service                                          | `payments/payments.service.ts`  | Gateway-agnostic logic: amount, state transitions, idempotency, audit trail       |

| `PAYMENTS_PROVIDER` | Behaviour                                                                                                                                                                                                          |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `mock` (default)    | Local checkout page inside the app (`/patient/payments/checkout/[reference]`). No external calls. Refused in production unless `PAYMENTS_ALLOW_MOCK=true` (demo mode — the UI labels those payments as test mode). |
| `paymongo`          | PayMongo checkout sessions (GCash, Maya, cards) plus signed webhooks.                                                                                                                                              |
| `stripe`            | Stripe Checkout Sessions (cards, wallets) plus signed webhooks.                                                                                                                                                    |

Only the amount, a description and the patient's contact details are sent to
the provider — no clinical data (`F-PAY-07`). A payment is settled only by a
provider event; each adapter verifies the gateway's own signature over the
raw request bytes (`req.rawBody`) and translates the payload into a canonical
event (`paid`, `failed`, `refunded`, `pending`, `expired`). Events are applied
idempotently, because gateways retry deliveries (`F-PAY-03`, `F-PAY-04`,
`F-PAY-10`).

**Webhook routes**

| Route                                  | Gateway                                    |
| -------------------------------------- | ------------------------------------------ |
| `POST /api/payments/webhook`           | The active provider                        |
| `POST /api/payments/webhook/:provider` | A named provider (`paymongo`, `stripe`, …) |

The named route lets a deployment receive the webhooks of several gateways at
once (for example while migrating from PayMongo to Stripe). A webhook for an
unknown provider is rejected with `PAYMENT_PROVIDER_UNKNOWN`.

**Recovering a missed webhook.** Gateways rarely replay missed deliveries, so
an administrator can call `payments.reconcile` — the adapter re-fetches the
payment state (`fetchPayment`) and the service applies it.

**Capabilities, not names.** The service asks the active provider what it
supports (`refunds`, `webhooks`, `manualConfirmation`, `testMode`) instead of
comparing gateway ids. A gateway that cannot refund returns
`PAYMENT_REFUND_UNSUPPORTED`; the browser-side "confirm" procedure only exists
for providers that support manual confirmation.

Environment variables: `PAYMENTS_PROVIDER`, `PAYMENTS_ALLOW_MOCK`,
`PAYMENTS_CURRENCY` (default `PHP`), `PAYMONGO_SECRET_KEY`,
`PAYMONGO_WEBHOOK_SECRET`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`,
`WEB_APP_URL` (the return URLs sent to the gateway). The configuration
validation asks the registry which credentials the selected provider needs,
so adding a gateway does not mean touching the env schema.

A production deployment must use a real gateway and leave
`PAYMENTS_ALLOW_MOCK` unset — the API refuses to boot with the test provider
otherwise, so a misconfigured stack cannot silently charge nobody.

#### Adding a payment provider

1. Write an adapter in `apps/api/src/payments/providers/` that implements
   `PaymentProvider` (checkout, refund, `fetchPayment`, `parseWebhook`) and
   exports its capabilities.
2. Register it in `apps/api/src/payments/payment-providers.ts` with its id,
   label, required environment variables and factory.
3. Add the credentials to `env.validation.ts` as optional strings.

Nothing else changes: the service, the router, the webhook route and the web
client already work against the canonical contract. The adapter must pass the
shared contract suite `apps/api/src/payments/payment-provider.contract.spec.ts`.

### Response compression

JSON responses are compressed with gzip/brotli (`compression` middleware, 1 KB
threshold). Uploaded files served from `/uploads` are excluded so binaries are
not double-encoded. The browser talks to the API through the Next.js rewrite
proxy, so the browser sees exactly the encoding the API negotiated — no proxy
needs to re-compress the payload.

## Tech stack

| Area                         | Technology                                                                 |
| ---------------------------- | -------------------------------------------------------------------------- |
| Framework                    | NestJS 12, Express 5                                                       |
| Language                     | TypeScript 6                                                               |
| RPC                          | tRPC 11 via `nestjs-trpc`                                                  |
| Validation                   | Zod (tRPC contracts, REST bodies, environment)                             |
| Database                     | PostgreSQL 16, Prisma ORM 8                                                |
| Auth                         | Better Auth 1.7 — email/password, verification, TOTP 2FA, lockout, RBAC    |
| Real-time                    | Socket.IO with an optional Redis adapter                                   |
| Video                        | LiveKit server SDK                                                         |
| Email                        | Resend                                                                     |
| AI                           | Model-provider agnostic — any OpenAI-compatible chat endpoint or Anthropic |
| Storage                      | Local filesystem or private S3                                             |
| Cache, limits, and job locks | Redis (optional in development, required for multiple instances)           |
| Observability                | Pino, request IDs, health check                                            |
| Docs                         | Swagger / OpenAPI in non-production                                        |
| Testing                      | Jest 30, Supertest, real-Postgres e2e                                      |

## Project structure

```text
apps/api/
├── src/
│   ├── ai/                     # Model-provider contract, registry and adapters
│   ├── app.controller.ts       # GET /api health check with database latency
│   ├── app.module.ts           # Root module and global providers
│   ├── app.service.ts          # Health payload
│   ├── create-app.ts           # App factory: middleware, CORS, Socket.IO, uploads gate
│   ├── main.ts                 # Environment load + bootstrap
│   ├── admin/                  # User, doctor, dashboard, and report operations
│   ├── appointments/           # Booking lifecycle, reminders, tRPC router
│   ├── audit-logs/             # Audit trail queries
│   ├── auth/                   # Better Auth instance wired to Prisma and email
│   ├── availability/           # Weekly schedule, time off, public slots
│   ├── chat/                   # Conversation and message tRPC router
│   ├── common/                 # Filters, interceptors, middleware, cache, email, errors
│   ├── config/                 # Env schema, Swagger, throttler
│   ├── consent/                # Privacy consent records
│   ├── doctors/                # Registration, profiles, public search
│   ├── documents/              # Upload, listing, authorized streaming
│   ├── notifications/          # Notification CRUD, preferences, Socket.IO service
│   ├── patients/               # Patient profile
│   ├── prisma/                 # PrismaService over @telehealth/db
│   ├── push/                   # Web Push subscriptions
│   ├── recommendations/        # Model-driven specialty and symptom analysis
│   ├── records/                # Consultations, records, prescriptions
│   ├── redis/                  # Throttler storage, cache, Socket.IO adapter
│   ├── retention/              # Daily retention purge and PRC re-verification
│   ├── reviews/                # Doctor reviews and ratings
│   ├── security-alerts/        # User-facing security alerts
│   ├── storage/                # Local and S3 storage providers
│   ├── trpc/                   # tRPC module, middlewares, generated contract
│   ├── users/                  # Profile, avatar, sessions, account deletion
│   └── video/                  # LiveKit room tokens
├── test/                       # HTTP e2e and real-database e2e suites
└── uploads/                    # Local storage root (development)
```

Domain modules keep their tRPC router, Zod contracts, and service together. Only the edge modules — documents, users, video and payments — still carry a REST controller beside the tRPC procedure. The generated tRPC contract lives in `src/trpc/generated/server.ts` and is consumed by the web app through the `api/app-router` export.

## API surface

### tRPC — `/api/trpc`

Routers live beside their domain as `*.router.ts`. Zod contracts in `*.contracts.ts` are the single source of truth for inputs. Global middleware runs in this order: throttle → logging → domain error. Auth and role middleware are applied per procedure.

| Router            | Procedures                                                                                                                                                                                |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `admin`           | `dashboard`, `reports`, `listUsers`, `getUser`, `updateUser`, `banUser`, `unbanUser`, `setRole`, `listAllDoctors`, `approveDoctor`, `rejectDoctor`, `verifyDoctor`, `unverifyDoctor`      |
| `appointments`    | `create`, `findMine`, `findUpcoming`, `findHistory`, `findOne`, `updateStatus`, `cancel`, `reschedule`, `sendReminders` (admin)                                                           |
| `auditLogs`       | `list`                                                                                                                                                                                    |
| `availability`    | `setAvailability`, `getMyAvailability`, `addTimeOff`, `getTimeOff`, `deleteTimeOff`, `getAvailableSlots`, `getSchedule`                                                                   |
| `consent`         | `list`, `record`, `export` (JSON/CSV download), `revokeForAppointment`                                                                                                                    |
| `doctors`         | `list`, `byId`, `register`, `myProfile`, `updateMyProfile`                                                                                                                                |
| `documents`       | `byAppointment`                                                                                                                                                                           |
| `notifications`   | `list`, `unreadCount`, `preferences`, `updatePreferences`, `markAllRead`, `markAsRead`                                                                                                    |
| `patients`        | `me`, `updateMe`                                                                                                                                                                          |
| `payments`        | `createCheckout`, `myPayments`, `byId`, `activeProvider`, `list` (admin), `providers` (admin), `refund` (admin), `reconcile` (admin), `confirm` (providers with manual confirmation only) |
| `push`            | `vapidPublicKey`, `subscribe`, `unsubscribe`                                                                                                                                              |
| `records`         | `create`, `byAppointment`, `myRecords`, `myPrescriptions`, `doctorPatients`, `doctorPatientRecords`                                                                                       |
| `recommendations` | `recommend`, `checkSymptoms`                                                                                                                                                              |
| `reviews`         | `create`, `byDoctor`, `myReviews`, `hasReviewed`                                                                                                                                          |
| `securityAlerts`  | `list`, `markAllRead`                                                                                                                                                                     |
| `users`           | `me`, `updateMe`, `sessions`, `revokeSession`, `revokeOtherSessions`, `deleteAccount`                                                                                                     |

Public procedures include doctor search and detail, available slots, weekly schedules, and reviews by doctor. Everything else requires a session.

After changing a router, regenerate the committed contract:

```bash
pnpm --filter api trpc:generate
```

CI fails when the generated contract drifts from the routers.

### REST — `/api/*`

| Module          | Endpoints                                                                                                              |
| --------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Auth            | `/api/auth/*` — Better Auth sign-up, sign-in, verification, password reset, 2FA, session, OAuth                        |
| Users           | `POST /api/users/me/avatar` (multipart upload), `GET /api/users/public`                                                |
| Video           | `POST /api/video/join`, `POST /api/video/end`                                                                          |
| Chat            | tRPC `chat.*` (real-time delivery still runs over Socket.IO)                                                           |
| Documents       | `POST /api/documents` (multipart upload), `GET /api/documents/:id/file` (binary download)                              |
| Recommendations | tRPC `recommendations.*`                                                                                               |
| Consent         | tRPC `consent.*`                                                                                                       |
| Push            | tRPC `push.*`                                                                                                          |
| Security alerts | tRPC `securityAlerts.*`                                                                                                |
| Audit logs      | tRPC `auditLogs.list`                                                                                                  |
| Admin           | tRPC `admin.*` — dashboard, reports, user list/edit, ban/unban, role changes, doctor approval, rejection, verification |
| Payments        | `POST /api/payments/webhook` — webhook of the active provider (signature-verified, raw body)                           |
| Payments        | `POST /api/payments/webhook/:provider` — webhook of a named provider (e.g. `paymongo`, `stripe`)                       |
| Health          | `GET /` and `GET /api` — uptime, version, and database latency                                                         |

Deleting an account deactivates the user and removes direct identifiers from
the account and profile. Authentication, 2FA, push-subscription, notification,
and verification artifacts are revoked; chat text and document filenames are
redacted; and audit-log emails are pseudonymized. Clinical records required for
care, audit, and legal retention remain linked to the anonymized account.

Swagger is served at **http://localhost:3001/api/docs** outside production, with JSON and YAML at `/api/docs.json` and `/api/docs.yaml`.

## Authentication and authorization

Authentication is delegated to [Better Auth](https://www.better-auth.com/) in `packages/auth`, configured for the API in `src/auth/auth.ts`.

- Email/password sign-up with **required email verification**
- TOTP two-factor authentication with backup codes
- Account lockout after **5 failed sign-in attempts** for **15 minutes**
- Password rules: 8–128 characters, upper, lower, number, and special character
- Sessions expire after 7 days by default and rotate every 24 hours
- HTTP-only, `SameSite=Lax` cookies; `Secure` in production
- Optional Google and Apple OAuth, enabled only when both provider credentials are present
- Three roles: `PATIENT`, `DOCTOR`, `ADMIN`

Privileged roles must enable 2FA before using doctor or admin endpoints. This is enforced by `Require2FaInterceptor` for REST and `RolesMiddleware` for tRPC, so it cannot be bypassed by calling the other surface.

Additional safeguards:

- Global rate limit of **30 requests per 60 seconds per IP**, backed by Redis when configured
- Stricter limits on costly routes: AI recommendations (10/min), chat send (30/min), avatar upload (5/hour)
- Helmet CSP, HSTS, frame denial, and MIME sniffing protection
- Exact-match CORS allowlist with credentials
- Trusted proxy handling for one reverse-proxy hop
- Audit logs for sensitive actions and security-alert emails for suspicious sign-ins

## Database

The contract, migrations, seed, and shared Prisma client live in `packages/db`:

- Contract: `packages/db/src/prisma/contract.prisma`
- Migrations: `packages/db/migrations/app`
- Shared client: `packages/db/src/prisma/db.ts`, re-exported through `@telehealth/db`

There are 21 models across five areas:

- **Auth:** `User`, `Session`, `Account`, `Verification`, `twoFactor`
- **Profiles:** `PatientProfile`, `DoctorProfile`, `AvailabilitySchedule`, `TimeOff`
- **Care:** `Appointment`, `Consultation`, `Prescription`, `MedicalDocument`
- **Communication:** `Notification`, `NotificationPreference`, `PushSubscription`, `ChatMessage`
- **Security and quality:** `ConsentLog`, `AuditLog`, `SecurityAlert`, `Review`

Common database commands, from the repository root:

```bash
pnpm migrate        # apply committed Prisma 8 migrations
pnpm db:update      # reconcile a dev database with the contract (no migration file)
pnpm seed           # seed demo data only
pnpm db:studio      # Prisma Studio
```

The shared client uses `pg` (node-postgres) directly, which is compatible with PgBouncer-style connection poolers. TLS is enabled automatically for remote hosts or `sslmode=require`/`prefer`; `DATABASE_SSL_CA` can supply a PEM certificate for managed PostgreSQL.

## Background jobs

| Schedule       | Job                   | Behavior                                                                                                                  |
| -------------- | --------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Every hour     | Appointment reminders | Finds appointments in the next 24 hours and sends in-app and email reminders                                              |
| Daily at 02:00 | Retention purge       | Deletes read notifications after 90 days, read security alerts after 730 days, and audit logs after 2,555 days by default |
| Daily at 02:00 | PRC re-verification   | Flags doctors whose Philippine Regulation Commission license is expiring or expired                                       |

Retention windows can be overridden with `RETENTION_NOTIFICATIONS_DAYS`, `RETENTION_SECURITY_ALERTS_DAYS`, and `RETENTION_AUDIT_LOGS_DAYS`.

## File storage

`StorageService` selects a provider at runtime:

- **Local** (default): files live under `apps/api/uploads`. Avatar keys are public and cached immutably; every other key is streamed through the authenticated `/uploads/:key` handler after an ownership check.
- **S3**: set `AWS_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, and `S3_BUCKET`. Objects stay private and are streamed by the API; no public object URLs are issued.

Uploads are limited to JPEG, PNG, WebP, and PDF, validated by extension, declared MIME type, and magic bytes, with a **10 MB** maximum. The unauthenticated static `/uploads` fallback is mounted only outside production.

## Integrations

| Integration | Behavior when unconfigured                                                                |
| ----------- | ----------------------------------------------------------------------------------------- |
| LiveKit     | `POST /api/video/join` returns `403 Video consultation is not configured`                 |
| AI provider | Recommendation endpoints return `503`                                                     |
| Resend      | The API boots, but verification and reset emails fail                                     |
| Web Push    | The VAPID public key is `null` and push delivery is disabled                              |
| Redis       | In-process rate limits, cache, and Socket.IO adapter; suitable for a single instance only |

AI recommendations require the patient's `data_sharing` consent before symptoms
are sent to the model provider. Input is still minimized with best-effort PII
stripping, and symptom analysis is informational only, not a diagnosis. Public
doctor profiles use an explicit field allowlist and never expose license
credentials. Chat messages are sanitized with `isomorphic-dompurify` before
storage.

### Model providers

The model provider is configuration, not code. The app asks for JSON that
matches a schema it owns and validates the answer itself, so the provider can
be swapped without touching the feature code:

| Provider id         | Covers                                                                                                               | Required env             |
| ------------------- | -------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| `openai-compatible` | NVIDIA NIM, OpenAI, Azure OpenAI, OpenRouter, Groq, DeepSeek, Mistral, Together, Fireworks, vLLM, Ollama, LiteLLM, … | `AI_API_KEY`, `AI_MODEL` |
| `anthropic`         | Anthropic's Messages API                                                                                             | `AI_API_KEY`, `AI_MODEL` |
| `mock`              | A local model with no external call (development and demos; refused in production)                                   | —                        |

```bash
# Any OpenAI-compatible endpoint
AI_PROVIDER=openai-compatible
AI_BASE_URL=https://integrate.api.nvidia.com/v1
AI_API_KEY=…
AI_MODEL=nvidia/nemotron-3-super-120b-a12b
AI_FALLBACK_MODELS=qwen/qwen3.5-122b-a10b

# Anthropic
AI_PROVIDER=anthropic
AI_API_KEY=…
AI_MODEL=claude-sonnet-5
```

Two guards protect patient data at boot time:

- `AI_ALLOWED_REGIONS` (e.g. `PH,SG`) — the deployment refuses to start when
  the provider processes data outside those countries. A self-hosted endpoint
  declares its own country with `AI_PROVIDER_RESIDENCY`.
- `AI_REQUIRE_PHI_ELIGIBLE=true` — the deployment refuses to start unless the
  provider can sign an agreement covering health data.

A deployment that still carries only `NIM_API_KEY` keeps working: it is
treated as an OpenAI-compatible endpoint pointing at NVIDIA NIM with the
models this app used before.

Booking a consultation requires a separate, appointment-scoped
`consultation_data_sharing` consent: the client must send
`consultationDataSharingConsent: { granted: true, version }` with the current
notice version. The API rejects bookings without it
(`403 PRIVACY_CONSENT_REQUIRED`) and stores the grant in `consent_logs` with
`appointmentId` and `policyVersion` inside the same transaction as the
appointment. The account-wide `data_sharing` preference is never reused for
this purpose.

A patient can withdraw the consent of an upcoming appointment
(`consent.revokeForAppointment`): the revocation is stored as a
`granted = false` consent log against the same appointment and notice
version, and the appointment is cancelled in the same transaction (the
consultation cannot take place without the consent). Its pending payment is
closed as well. `consent.export` renders the patient's own consent history as
a JSON or CSV file.

The notice version lives in `packages/shared/src/constants/consent.ts`. Bump
it whenever the notice text or the authorized scope changes — older clients
must not silently reuse a stale consent:

```bash
pnpm consent:notice:check              # report stale references
pnpm consent:notice:bump --bump minor  # bump the version everywhere
```

## Environment variables

The API loads the workspace-root `.env` and `.env.local` through `@telehealth/env/load` as its first import. There are no per-app environment files. The full Zod schema is in `src/config/env.validation.ts`; invalid values fail the boot.

| Variable                                                                   | Required   | Default                                       | Purpose                                          |
| -------------------------------------------------------------------------- | ---------- | --------------------------------------------- | ------------------------------------------------ |
| `DATABASE_URL`                                                             | Yes        | —                                             | PostgreSQL connection string                     |
| `BETTER_AUTH_SECRET`                                                       | Yes        | —                                             | Auth signing secret, at least 32 characters      |
| `PORT`                                                                     | No         | `3001`                                        | API port                                         |
| `NODE_ENV`                                                                 | No         | `development`                                 | `development`, `production`, or `test`           |
| `BETTER_AUTH_URL`                                                          | No         | `http://localhost:3001`                       | Public API base URL                              |
| `CORS_ORIGIN`                                                              | No         | `http://localhost:3000,http://localhost:3001` | Comma-separated allowed origins                  |
| `COOKIE_DOMAIN`                                                            | Production | —                                             | Cross-subdomain session cookie domain            |
| `REDIS_URL`                                                                | No         | —                                             | Shared limits, cache, and Socket.IO adapter      |
| `THROTTLE_LIMIT`                                                           | No         | `30`                                          | Requests per 60-second window                    |
| `RESEND_API_KEY`                                                           | Production | —                                             | Verification, reset, reminder, and alert email   |
| `EMAIL_FROM`                                                               | No         | —                                             | Verified sender address                          |
| `SESSION_EXPIRY_SECONDS`                                                   | No         | `604800`                                      | Session lifetime                                 |
| `CANCELLATION_WINDOW_HOURS`                                                | No         | `24`                                          | Minimum patient cancellation notice              |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`                                | No         | —                                             | Enables Google OAuth when both are set           |
| `APPLE_CLIENT_ID` / `APPLE_CLIENT_SECRET`                                  | No         | —                                             | Enables Apple OAuth when both are set            |
| `LIVEKIT_URL` / `LIVEKIT_API_KEY` / `LIVEKIT_API_SECRET`                   | No         | —                                             | Video consultations                              |
| `PAYMENTS_PROVIDER`                                                        | No         | `mock`                                        | `mock`, `paymongo` or `stripe`                   |
| `PAYMENTS_ALLOW_MOCK`                                                      | No         | `false`                                       | Allow a test-mode provider in production (demos) |
| `PAYMENTS_CURRENCY`                                                        | No         | `PHP`                                         | Currency the consultation fee is charged in      |
| `PAYMONGO_SECRET_KEY` / `PAYMONGO_WEBHOOK_SECRET`                          | PayMongo   | —                                             | Gateway API key and webhook signing secret       |
| `STRIPE_SECRET_KEY` / `STRIPE_WEBHOOK_SECRET`                              | Stripe     | —                                             | Gateway API key and webhook signing secret       |
| `WEB_APP_URL`                                                              | No         | `http://localhost:3000`                       | Return URL sent to the payment provider          |
| `AI_PROVIDER` / `AI_BASE_URL` / `AI_API_KEY` / `AI_MODEL`                  | No         | —                                             | AI model provider                                |
| `AI_FALLBACK_MODELS` / `AI_FALLBACK_PROVIDERS`                             | No         | —                                             | Fallback chain for the AI provider               |
| `AI_ALLOWED_REGIONS` / `AI_PROVIDER_RESIDENCY` / `AI_REQUIRE_PHI_ELIGIBLE` | No         | —                                             | Data-residency and health-data guards            |
| `NIM_API_KEY`                                                              | No         | —                                             | Legacy alias for the NVIDIA NIM deployment       |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT`                 | No         | —                                             | Web Push                                         |
| `AWS_REGION` / `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` / `S3_BUCKET` | No         | —                                             | Private S3 storage                               |
| `RETENTION_NOTIFICATIONS_DAYS`                                             | No         | `90`                                          | Notification retention                           |
| `RETENTION_SECURITY_ALERTS_DAYS`                                           | No         | `730`                                         | Security alert retention                         |
| `RETENTION_AUDIT_LOGS_DAYS`                                                | No         | `2555`                                        | Audit log retention                              |

Generate a secret with:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

## Getting started

From the repository root:

```bash
pnpm install
cp .env.example .env   # then fill in DATABASE_URL and BETTER_AUTH_SECRET
pnpm migrate
pnpm seed
pnpm --filter api dev
```

The API listens on **http://localhost:3001** and reloads on changes. Run the web app in a second terminal with `pnpm --filter web dev`.

> [!IMPORTANT]
> The web app proxies `/api/*` to `API_URL`, so keep `API_URL=http://localhost:3001` and leave `NEXT_PUBLIC_API_URL` empty for the default same-origin setup.

## Scripts

Run these from `apps/api` or scope them with `pnpm --filter api <script>`.

| Script          | Description                                      |
| --------------- | ------------------------------------------------ |
| `dev`           | Start NestJS in watch mode                       |
| `build`         | Compile with Nest CLI and rewrite path aliases   |
| `start`         | Run the compiled `dist/main.js`                  |
| `start:prod`    | Production start                                 |
| `lint`          | Biome lint                                       |
| `format`        | Biome check and write                            |
| `format:check`  | Biome check without writing                      |
| `typecheck`     | `tsc --noEmit`                                   |
| `test`          | Jest unit and service tests                      |
| `test:watch`    | Jest in watch mode                               |
| `test:cov`      | Jest with coverage gates                         |
| `test:e2e`      | HTTP e2e with a mocked Prisma 8 client           |
| `test:e2e:db`   | Full-stack e2e against real PostgreSQL and Redis |
| `trpc:generate` | Regenerate the committed tRPC contract           |
| `trpc:watch`    | Regenerate the contract on router changes        |

## Testing

```bash
pnpm --filter api test        # unit and service specs
pnpm --filter api test:cov    # coverage report
pnpm --filter api test:e2e    # HTTP e2e, full AppModule, mocked Prisma
pnpm --filter api test:e2e:db # real PostgreSQL and Redis
```

- **Unit specs** cover services, guards, interceptors, middleware, and utilities.
- **HTTP e2e** boots the full `AppModule` without opening a port, then exercises routes with Supertest.
- **Database e2e** runs against real PostgreSQL and Redis to validate Prisma queries, transactions, and scheduling constraints.
- Coverage thresholds are enforced in Jest configuration so unrelated changes cannot lower the baseline.

The `ci` workflow runs formatting, linting, type-checking, unit tests, coverage, both e2e suites, a tRPC contract drift check, and a production build against PostgreSQL and Redis services.

## Operations

- **Health:** `GET /` is a lightweight liveness probe; `GET /health` is the readiness probe (database connectivity + latency, `503` when the database is unreachable) and `GET /api` returns the same payload.
- **Production process:** build with `pnpm build` and start with `pnpm --filter api start` (`node dist/main.js`). The process reads the root `.env`; apply migrations with `pnpm migrate` before starting — the API never migrates on boot. Keep the API port private behind a reverse proxy and run it under a process manager.
- **Logging:** Pino structured logs, with a request ID attached to every response as `X-Request-Id`.
- **Errors:** stable machine-readable `code` values from the shared error table, plus `details` for validation failures.
- **Rate limits:** `429` responses include `Retry-After` and `X-RateLimit-*` headers.
- **Swagger:** only mounted when `NODE_ENV !== "production"`.
- **Shutdown:** Nest shutdown hooks close the Prisma pool and Redis connections on `SIGTERM` and `SIGINT`.
- **Proxy:** `trust proxy` is set to exactly one hop. Keep the API port private and expose it through nginx or the platform proxy.
- **Scaling:** configure `REDIS_URL` before running more than one instance so rate limits, cache, and Socket.IO rooms are shared.

> [!WARNING]
> This MVP has not completed formal regulatory, privacy, or security review. Do not store real patient data until those reviews, data-residency decisions, and production hardening are complete.

## Documentation

- [Root README](../../README.md) — monorepo setup, scripts, and shared architecture
- [Operations Runbook](../../docs/OPERATIONS.md) — deployment, configuration, health checks, backups, incident triage
- [Web README](../web/README.md) — routes, data fetching, and frontend architecture
- [Software Requirements Specification](../../docs/SRS.md) — product scope, requirements, data model, and route map
- [Design System](../../docs/DESIGN-SYSTEM.md) — color tokens and component usage
- [Prisma contract](../../packages/db/src/prisma/contract.prisma) — database models and relations
