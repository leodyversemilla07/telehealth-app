# Production Readiness Assessment

_Last updated: 2026-11-30_

Assessment of the Telehealth App for production launch decisions. Everything
listed here is based on review of the code in this repository. Items in
Section 1 have owners/target dates assigned here — move them to the team's
issue tracker when creating the launch checklist.

## 1. Formal reviews (pre-launch requirements)

The app READMEs (root, `apps/api`, `apps/web`) state that formal privacy,
regulatory, data-residency, and accessibility reviews are still required
before production use with real patient data.

Each review has a briefing document in `docs/reviews/` that lists the
controls already verified in the code, the findings surfaced while
preparing the brief, and the questions only the reviewer can answer.

| Review                                                                | Who runs it          | Status         | Owner / target | Brief                                                |
| --------------------------------------------------------------------- | -------------------- | -------------- | -------------- | ---------------------------------------------------- |
| Privacy review (consent UX, retention, PII handling)                  | Legal/privacy office | ⬜ Not started | — / —          | [Privacy](./reviews/PRIVACY-REVIEW.md)               |
| Regulatory review (telehealth/medical licensing — e.g. PRC in PH)     | Compliance/legal     | ⬜ Not started | — / —          | [Regulatory](./reviews/REGULATORY-REVIEW.md)         |
| Data-residency decision (where patient data lives: PG, uploads)       | Ops/legal            | ⬜ Not started | — / —          | [Data residency](./reviews/DATA-RESIDENCY-REVIEW.md) |
| Accessibility review (WCAG 2.2 AA — required by `apps/web/README.md`) | Product/engineering  | ⬜ Not started | — / —          | [Accessibility](./reviews/ACCESSIBILITY-REVIEW.md)   |

These are formal human-expert reviews; the code-level controls assessed in
Section 2 provide a baseline, not a substitute.

The briefs already carry the findings that surfaced from the code review
on 2026-11-23. The ones most likely to change the launch date:

- **Prescription medication and dosage are written into the audit trail**
  (privacy finding P-1) — readable by any admin and retained for seven
  years.
- **Symptom data is sent to an external model provider** (data-residency
  finding D-1) — identifiers are stripped, but the symptoms are health
  data and the provider is offshore with no pinned region.
- **There is no consent to the remote consultation itself**, and no
  emergency or out-of-scope escalation path (regulatory findings R-1, R-2).
- **The password visibility toggle cannot be reached by keyboard**, and
  eleven form inputs have no programmatic label (accessibility findings
  A-1, A-3 — both Level A failures).

## 2. Current security posture (verified from code)

| Control                       | Evidence                                                                                                                                                                                                                                                                                                                                                                                                               | Notes                                                                                                                                                                       |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Account lockout               | `packages/auth/src/password.ts` (`LOCKOUT_THRESHOLD = 5`, `LOCKOUT_DURATION_MINUTES = 15`); `User` model (`failedLoginAttempts`, `lockoutUntil`, `banned`, `banExpires`, `banReason`); `apps/api/src/users/users-ban.spec.ts`                                                                                                                                                                                          | Failed logins are counted server-side and lock out after 5 attempts                                                                                                         |
| Password complexity           | `packages/auth/src/password.ts` (`validatePasswordComplexity` — 8–128 chars, upper/lower/digit/special); Better Auth `emailAndPassword` in `packages/auth/src/server.ts` (`minPasswordLength: 8`, `maxPasswordLength: 128`)                                                                                                                                                                                            | Password rules enforced at sign-up                                                                                                                                          |
| 2FA (TOTP + backup codes)     | `twoFactor()` plugin in `packages/auth/src/server.ts`; `twoFactor` Prisma model (`secret`, `backupCodes`, `verified`, `lockedUntil`); seeded fixed secrets in `packages/db/prisma/seed.ts` for e2e                                                                                                                                                                                                                     | DOCTOR and ADMIN roles must enable 2FA before protected endpoints (`RolesMiddleware` on tRPC, `Require2FaInterceptor` on REST)                                              |
| Session security              | `packages/auth/src/server.ts` (`session: { expiresIn: 604800, updateAge: 86400 }`; `advanced.defaultCookieAttributes` sets `sameSite: "lax"`, `secure` in production, domain via `COOKIE_DOMAIN` — lines 211–221); Better Auth cookie defaults (verified in `better-auth/dist/cookies/index.mjs`: `httpOnly`, `path: "/"`, `sameSite: "lax"`); `disableCSRFCheck: false` (line 213); `SESSION_EXPIRY_SECONDS` override | 7-day sessions, 24-hour token rotation                                                                                                                                      |
| Rate limiting                 | `apps/api/src/config/throttler.config.ts` (global 30/60s per IP; `THROTTLE_LIMIT` override); stricter limits on AI recommendations (10/min), chat send (30/min), avatar upload (5/hour)                                                                                                                                                                                                                                | Redis-backed when `REDIS_URL` is set; in-process otherwise                                                                                                                  |
| CSP / frame / MIME protection | `apps/api/src/create-app.ts` + api README Security section (Helmet, CSP on document routes, HSTS + frame denial in production, MIME-sniffing protection)                                                                                                                                                                                                                                                               |                                                                                                                                                                             |
| CSRF                          | Better Auth session cookies (default SameSite=Lax); `CORS_ORIGIN` trusted-origins allowlist (`packages/auth/src/server.ts`)                                                                                                                                                                                                                                                                                            |                                                                                                                                                                             |
| Concurrency                   | Exclusion constraints prevent overlapping appointments (`20260814120000_prevent_overlapping_appointments`) and time-offs (`20261102150000_prevent_overlapping_time_off`); composite indexes for hot paths (`20260811120000_add_composite_indexes`)                                                                                                                                                                     | Enforced in the database                                                                                                                                                    |
| Audit trail                   | `AuditLog` model; security alerts written on lockout/ban/suspicious-sign-in (`AuthPrisma` in `packages/auth/src/server.ts`); admin audit-log search + pagination (`auditLogs.list` tRPC procedure)                                                                                                                                                                                                                     | Retention purge: notifications 90d, security alerts 730d, audit logs 2,555d (`RETENTION_NOTIFICATIONS_DAYS`, `RETENTION_SECURITY_ALERTS_DAYS`, `RETENTION_AUDIT_LOGS_DAYS`) |
| Account deletion              | `users.deleteAccount` (tRPC) — deactivates the account, revokes auth/2FA/push/notification artifacts, redacts chat + filenames, pseudonymizes audit emails, retains clinical records (commit 3eb19ff)                                                                                                                                                                                                                  |                                                                                                                                                                             |
| Chat privacy                  | `ChatService.sendMessage` sanitizes content via `isomorphic-dompurify` (`apps/api/src/common/utils/sanitize.ts`); `ChatService.assertCanChat` restricts messaging to appointment participants                                                                                                                                                                                                                          |                                                                                                                                                                             |
| Public doctor data            | Field allowlist on public profiles; PRC credentials not exposed (api README, "Harden public doctor and AI data handling")                                                                                                                                                                                                                                                                                              |                                                                                                                                                                             |
| Uploads                       | `StorageService` (local or S3), magic-byte validation, allowed types, 10 MB cap (`apps/api/src/documents/documents.controller.ts`, `apps/api/src/storage/*`)                                                                                                                                                                                                                                                           |                                                                                                                                                                             |

## 3. Data residency

- **Database** — PostgreSQL 16. Self-hosted by default (`DATABASE_URL`), or a
  managed Postgres reachable via `DATABASE_URL`. TLS auto-enabled for
  non-localhost hosts or `sslmode=require`; `DATABASE_SSL_CA` supplies a PEM
  CA for managed certs (`packages/db/src/client.ts`).
- **Files** — local disk under `apps/api/uploads` by default; private S3-
  compatible bucket when `AWS_*` + `S3_BUCKET` are set
  (`apps/api/src/storage/s3.storage.ts`; objects are private, streamed by the
  API).

## 4. Recommended launch sequence

1. Complete the formal reviews in Section 1 (privacy, regulatory, data
   residency, accessibility, certification where required).
2. Final hardening review: deployment topology, reverse-proxy trust (API
   serves `trust proxy` for exactly one hop), incident response plan, support
   contact defined.
3. Staging deploy + smoke test (`apps/web/e2e/prod-smoke.spec.ts`) with real
   configurations.
4. Post-launch monitoring setup: health endpoints `GET /` (liveness) and
   `GET /api` (database connectivity + latency).

## 5. Engineering follow-ups (not launch blockers)

These are correctness and maintainability items, tracked here so they are
not lost. None of them blocks a launch.

| Item                                                                                                              | Why it matters                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Status         |
| ----------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------- |
| Shared Zod response contracts for the admin surface (`admin.listUsers`, `admin.listAllDoctors`, `auditLogs.list`) | The web used to hand-write the response shapes (`PagedUsers`, `PagedDoctors`, `PagedAuditLogs`) while the API returned un-annotated Prisma results, so nothing failed the build when the two drifted. The pagination bug fixed on 2026-11-23 was exactly that class of drift. The admin procedures now declare their inputs and response shapes as Zod contracts in the API (`admin.contracts.ts`, `audit-logs.contracts.ts`), so the web infers them. See SRS Appendix B.6. | ✅ Done        |
| Convert the remaining REST `class-validator` DTOs to Zod                                                          | Two validation paradigms coexist (REST uses `class-validator` for Swagger; tRPC uses Zod as the contract source of truth). Only the multipart document upload, the LiveKit token request and the pagination helper are still class-validator based. Keeping both is a deliberate, documented decision, not an oversight.                                                                                                                                                     | ⬜ Not started |
| Raise the web test-coverage thresholds toward API parity                                                          | The API enforces coverage gates; the web's thresholds are lower. The gap hides regressions in the admin pages that are now server-driven.                                                                                                                                                                                                                                                                                                                                    | ⬜ Not started |

## 6. How to track progress

Code-level controls in Section 2 are continuously enforced by CI
(`pnpm test`, coverage gates, API + web e2e suites). The formal reviews in
Section 1 are external activities — they are tracked as the checked-in
Section 1 table; move rows to your issue tracker when work starts on each.
The engineering items in Section 5 are tracked in the checked-in table
above.
