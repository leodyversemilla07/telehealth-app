# `@telehealth/db`

Single source of truth for the Telehealth App database: the Prisma schema, migrations, the seed script, and the shared Prisma client. Consumers get one export:

```ts
import { prisma } from "@telehealth/db"
```

## Schema

`packages/db/prisma/schema.prisma` — **21 models across 5 areas**, plus 6 enums:

- **Auth:** `User`, `Session`, `Account`, `Verification`, `twoFactor`
- **Profiles:** `PatientProfile`, `DoctorProfile`, `AvailabilitySchedule`, `TimeOff`
- **Care:** `Appointment`, `Consultation`, `Prescription`, `MedicalDocument`
- **Communication:** `Notification`, `NotificationPreference`, `PushSubscription`, `ChatMessage`
- **Security & quality:** `ConsentLog`, `AuditLog`, `SecurityAlert`, `Review`

Notables:

- Database-level exclusion constraints prevent overlapping appointments and overlapping time-offs (`20260612190000_add_appointment_exclusion_constraint` + `20261102150000_prevent_overlapping_time_off`)
- Composite indexes on the hot availability/reminder paths and on conversation listing
- Appointments carry `call_metadata` and `reminder_sent_at`; `Consultation` supports `patientNotes`/`doctorNotes`/`diagnosis`/`plan`

## Migrations

Applied with the Prisma 7 CLI (`prisma7`, kept side by side with Prisma 8 during the migration; from the repo root):

```bash
pnpm migrate        # prisma7 migrate deploy
pnpm db:reset       # migrate reset --force + seed
pnpm seed           # demo data only
pnpm db:studio      # Prisma Studio
```

Prisma 8 is installed side by side: `prisma.config.ts` reads `prisma/schema.prisma`
through `prisma7Schema`, `prisma7.config.ts` holds the Prisma 7 config, and
`pnpm contract:emit` regenerates `src/prisma/contract.{json,d.ts}`. Prisma 7 keeps
owning schema migrations until the handoff (`prisma db sign`).

There are **24 migrations** in `packages/db/prisma/migrations/`:

- `20260525135453_init`
- `20260525154754_add_appointments`
- `20260526000000_rename_provider_to_doctor`
- `20260527000000_add_patient_health_fields`
- `20260529070342_add_chat_messages`
- `20260529083242_add_reviews`
- `20260529135802_switch_to_uuid`
- `20260529140313_add_lockout_fields`
- `20260529210655_add_push_subscriptions`
- `20260612190000_add_appointment_exclusion_constraint`
- `20260612193000_add_performance_indexes`
- `20260729090937_add_name_fields`
- `20260801132807_add_appointment_call_metadata`
- `20260802133101_add_doctor_verification`
- `20260803120000_add_appointment_reminder_sent_at`
- `20260803130000_add_medical_documents`
- `20260806120000_add_two_factor`
- `20260806130000_fix_two_factor_columns`
- `20260806140000_add_two_factor_locked_until`
- `20260811120000_add_composite_indexes`
- `20260813160000_remove_email_notification_preference`
- `20260814120000_prevent_overlapping_appointments`
- `20260814130000_persist_signup_privacy_consent`
- `20261102150000_prevent_overlapping_time_off`

## Seed

`packages/db/prisma/seed.ts` refuses to run in production and creates demo accounts:

- Admin: `admin@example.com` / `Admin123!`
- Doctor: `doctor@example.com` / `Doctor123!`
- Patients: `alice@example.com` / `Patient123!`, `bob@example.com` / `Patient123!`

It also seeds the fixed TOTP secret (`JBSWY3DPEHPK3PXP`) shared by the privileged accounts so the Playwright e2e suite can complete the 2FA challenge.

## Shared client

`packages/db/src/client.ts` — the singleton `prisma` instance:

- Imports `@telehealth/env/load` first, then reads `DATABASE_URL` (throws if missing)
- Uses `@prisma/adapter-pg` with a config object (not a `pg.Pool` — avoids a version-mismatch bug: the adapter bundles its own `pg`)
- TLS: `sslmode=require`/`prefer` or auto-enable for non-localhost hosts; `DATABASE_SSL_CA` supplies a PEM CA for managed Postgres (e.g. RDS)
- Re-exported through `@telehealth/db` so consumers never import the generated path directly

## Scripts (from the repo root)

| Script           | Description                          |
| ---------------- | ------------------------------------ |
| `pnpm migrate`   | `prisma7 migrate deploy`             |
| `pnpm db:reset`  | `migrate reset --force` + seed       |
| `pnpm seed`      | Demo data only                       |
| `pnpm db:studio` | Prisma Studio                        |
| `pnpm contract:emit` | Emit the Prisma 8 contract       |

Package-local scripts (via `pnpm --filter @telehealth/db ...`): `generate` (Prisma 7), `contract:emit` (Prisma 8), `migrate`, `migrate:dev`, `studio`, `seed`, `typecheck`, `build`.
