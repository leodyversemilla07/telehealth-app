# `@telehealth/env`

Single source for environment variables: loads the workspace-root `.env` (plus a `.env.local` override) into `process.env` **before any other consumer reads it**.

## Why it exists

Every app starts with `import "@telehealth/env/load"` — the `loadRootEnv()` side effect — so the root `.env` is populated before the first `process.env.X` read anywhere in the workspace (this matters, e.g., because Better Auth snapshots `NODE_ENV` at module-import time).

The loader:

- Merges `.env` and `.env.local` (`.env.local` wins) via `parseEnv`, then writes only variables that are **unset** in `process.env` — the real environment and per-process overrides always win.
- Walks up from the importer to the workspace root (a directory containing `pnpm-workspace.yaml`, or one with a `workspaces` field in `package.json`).
- Is idempotent — safe to call many times; missing files are skipped silently.

## API

- `loadRootEnv()` — from `@telehealth/env/load` (side-effect import for app entry points) or `@telehealth/env`
- `parseEnv(source)` — parse a `.env`-style source into `Record<string, string>`: supports `export` prefixes, quoted values with `\n`/`\r` escapes, and `#` comments

## Usage

```ts
import "@telehealth/env/load"
```

If you need the raw parsed values without mutating `process.env`:

```ts
import { parseEnv } from "@telehealth/env"

const values = parseEnv(readFileSync(".env", "utf8"))
```

The real set of variables lives in the root `.env.example`; each app documents its own in its README (the API additionally validates its schema in `apps/api/src/config/env.validation.ts`).

## Development

```bash
pnpm --filter @telehealth/env build     # tsc -p tsconfig.json
pnpm --filter @telehealth/env typecheck
```
