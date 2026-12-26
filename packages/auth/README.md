# `@telehealth/auth`

Authentication utilities for the Telehealth App: the server-side Better Auth config (a factory), the client config, and password/security helpers.

## Server (`src/server.ts`)

`createAuth(deps)` builds the Better Auth instance used by the API. Key properties:

- Wired to the shared Prisma 8 client via `@prisma/orm-better-auth`'s `prismaAdapter` (`AuthPrisma` aliases the real `Db` type from `@telehealth/db`, so the adapter and hooks stay in lockstep with the emitted contract)
- Email/password sign-up with **required email verification**; password rules: 8–128 characters with upper, lower, number, and special characters
- Sessions expire after 7 days (`SESSION_EXPIRY_SECONDS`, default 604800) and rotate every 24 hours; `CORS_ORIGIN` supplies trusted origins
- Two-factor plugin with TOTP + backup codes (the plugin also uses the `twoFactor` Prisma model for secrets/backup codes)
- Social login: Google and Apple — enabled only when both `GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET` (or Apple equivalents) are set
- Base path `/api/auth`
- Account lockout: after 5 failed sign-ins, the account is locked for 15 minutes (`LOCKOUT_THRESHOLD` / `LOCKOUT_DURATION_MINUTES` in `password.ts`); lockout/ban state changes write security alerts, and sensitive actions write audit logs (via `deps.sendSecurityAlertEmail` / the audit-log `create`)
- Middleware helpers: `createAuthMiddleware`, `getSessionFromCtx`, and a trusted-client-IP extractor (last `x-forwarded-for` hop)

## Client (`src/client.ts`)

`createTelehealthAuthClient(baseURL)` — the Better Auth React client used by the web app, with the twoFactor plugin (`verifyTotp`, `verifyBackupCode`, `enable`, `disable`).

## Password & security (`src/password.ts`)

| Export                           | Behavior                                                                              |
| -------------------------------- | ------------------------------------------------------------------------------------- |
| `LOCKOUT_THRESHOLD`              | `5` — failed sign-ins before lockout                                                  |
| `LOCKOUT_DURATION_MINUTES`       | `15`                                                                                  |
| `validatePasswordComplexity(pw)` | Returns an error string or `null`; requires 8–128 chars, upper, lower, digit, special |
| `isLockedOut(lockoutUntil)`      | `true` while `lockoutUntil > now`                                                     |
| `getLockoutDuration()`           | `Date` now + 15 minutes                                                               |

## Exports

- `@telehealth/auth` — `createAuth` + types
- `@telehealth/auth/client` — `createTelehealthAuthClient`
- `@telehealth/auth/password` — lockout + complexity helpers

## Usage

```ts
import { createTelehealthAuthClient } from "@telehealth/auth/client"
```

Consumers: `apps/api` (server instance) and `apps/web` (browser client).
