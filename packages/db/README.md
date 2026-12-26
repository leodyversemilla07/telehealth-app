# `@telehealth/db`

Single source of truth for the Telehealth App database: the native Prisma 8 contract, migrations, seed script, and the shared Prisma 8 client. Consumers get one export:

```ts
import { prisma } from "@telehealth/db"
```

## Contract

`packages/db/src/prisma/contract.prisma` — **21 models across 5 areas**, plus 6 enums:

- **Auth:** `User`, `Session`, `Account`, `Verification`, `twoFactor`
- **Profiles:** `PatientProfile`, `DoctorProfile`, `AvailabilitySchedule`, `TimeOff`
- **Care:** `Appointment`, `Consultation`, `Prescription`, `MedicalDocument`
- **Communication:** `Notification`, `NotificationPreference`, `PushSubscription`, `ChatMessage`
- **Security & quality:** `ConsentLog`, `AuditLog`, `SecurityAlert`, `Review`

`pnpm contract:emit` emits `contract.json` and `contract.d.ts` beside the contract source; never edit those emitted artefacts directly.

Notables:

- `btree_gist` and PostgreSQL exclusion constraints prevent overlapping appointments and overlapping time-offs. These custom objects are not expressible in the contract, so they live in the initial migration package as `rawSql` steps with pre/post-checks (`packages/db/migrations/app/20261226T1525_init/migration.ts`).
- Composite indexes on the hot availability/reminder paths and on conversation listing
- Appointments carry `call_metadata` and `reminder_sent_at`; `Consultation` supports `patientNotes`/`doctorNotes`/`diagnosis`/`plan`

Prisma 8 requires PostgreSQL 15 or newer.

## Migrations

Prisma 8 migration packages live in `packages/db/migrations/app/<timestamp>_<slug>/` (`migration.ts`, `ops.json`, `migration.json`), with content-addressed contract snapshots in `packages/db/migrations/snapshots/<hash>/`.

From the repository root:

```bash
pnpm migrate        # prisma db migrate: apply committed migrations
pnpm db:update      # prisma db update: reconcile a dev database with the contract (no migration file)
pnpm seed           # demo data only
pnpm db:studio      # Prisma Studio
```

**Adding a migration** after editing the contract:

```bash
pnpm contract:emit
pnpm --filter @telehealth/db exec prisma migration plan --name <snake_slug>
pnpm migrate
```

If the planned `migration.ts` contains placeholders (for example a data transform or backfill), fill them in and self-emit the package with `node packages/db/migrations/app/<dir>/migration.ts`. Commit the migration package and its snapshot. Prisma 8 never resets databases in place; shared and production databases change only through committed migrations.

## Seed

`packages/db/prisma/seed.ts` refuses to run in production and creates demo accounts:

- Admin: `admin@example.com` / `Admin123!`
- Doctor: `doctor@example.com` / `Doctor123!`
- Patients: `alice@example.com` / `Patient123!`, `bob@example.com` / `Patient123!`

It also seeds the fixed TOTP secret (`JBSWY3DPEHPK3PXP`) shared by the privileged accounts so the Playwright e2e suite can complete the 2FA challenge.

## Shared client

`packages/db/src/prisma/db.ts` — the shared `prisma`/`db` instance:

- Imports `@telehealth/env/load`, then requires `DATABASE_URL`
- Owns a `pg` `Pool` and passes it to the Prisma 8 runtime (`postgres({ contract, pg: pool })`)
- TLS: `sslmode=require`/`prefer`, or enabled automatically for non-localhost hosts; `DATABASE_SSL_CA` supplies a PEM CA for managed Postgres (e.g. RDS)
- Exports `closeDb()` (idempotent) for short-lived scripts and application shutdown
- Re-exported through `@telehealth/db` together with enums, row types, `BigNumber`, query combinators, and error classes so consumers never import generated paths directly

## Scripts (from the repo root)

| Script               | Description                                      |
| -------------------- | ------------------------------------------------ |
| `pnpm migrate`       | Apply committed migrations (`prisma db migrate`) |
| `pnpm db:update`     | Reconcile a dev database (`prisma db update`)    |
| `pnpm seed`          | Demo data only                                   |
| `pnpm db:studio`     | Prisma Studio                                    |
| `pnpm contract:emit` | Emit the Prisma 8 contract artefacts             |

Package-local scripts (via `pnpm --filter @telehealth/db ...`): `generate` / `contract:emit` (`prisma contract emit`), `migrate` (`prisma db migrate`), `migrate:dev` (`prisma db update`), `studio`, `seed`, `typecheck`, `build`.
