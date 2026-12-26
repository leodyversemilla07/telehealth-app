# Prisma ORM 8 (side by side with Prisma ORM 7)

This package keeps its Prisma 7 schema and migrations while Prisma 8 runs beside
it. Prisma 8 reads `prisma/schema.prisma` as its contract source through
`prisma7Schema(...)`, so each file has one owner:

| File | Purpose |
| --- | --- |
| `prisma/schema.prisma` | Prisma 7 schema — the contract source for both |
| `prisma7.config.ts` | Prisma 7 CLI config (`prisma7` binary) — owns migrations |
| `prisma.config.ts` | Prisma 8 CLI config (`prisma` binary) |
| `src/prisma/contract.json`, `src/prisma/contract.d.ts` | Emitted contract — commit both |
| `src/prisma/db.ts` | Prisma 8 client (`db`) — not imported by app code yet |

`@telehealth/env/load` loads `DATABASE_URL` from the workspace-root `.env`
(+ `.env.local`), the same way the Prisma 7 CLI and client do. PostgreSQL 15+
is required.

## Requirements

- **PostgreSQL 15 or newer**
- Node.js 22.18+ / 24.11+ / 26+
- TypeScript 5.9+ with `strict: true`

## Commands (from the repo root)

```bash
pnpm migrate        # prisma7 migrate deploy (Prisma 7 still owns migrations)
pnpm contract:emit  # Emit contract.json + contract.d.ts from schema.prisma
```

Package-local:

```bash
pnpm --filter @telehealth/db exec prisma7 generate
pnpm --filter @telehealth/db exec prisma7 migrate dev --name <change>
pnpm --filter @telehealth/db exec prisma contract emit
pnpm --filter @telehealth/db exec prisma db sign
```

## Transition loop while Prisma 7 still owns migrations

1. Edit `prisma/schema.prisma`; run `prisma7 migrate dev` as before.
2. Run `prisma contract emit` so the Prisma 8 contract reflects the change.
3. Move routes to the Prisma 8 client (`src/prisma/db.ts`) one at a time.

Once every consumer is on Prisma 8, follow phase 4 of the official guide:
`prisma db sign` against every existing database, plan the baseline migration,
retire `prisma/migrations` and the Prisma 7 tooling.

Reference: https://www.prisma.io/docs/guides/upgrade-prisma-orm/postgresql-incremental
