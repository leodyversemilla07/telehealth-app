# syntax=docker/dockerfile:1.7
#
# Telehealth API — production image (NestJS + Prisma ORM 8).
#
# Build from the REPOSITORY ROOT (the pnpm workspace must be complete):
#   docker build -f apps/api/Dockerfile -t telehealth-api .
#
# Stages
#   deps     — workspace manifests only, so the (slow) install layer is
#              cached until a manifest or the lockfile changes
#   builder  — full source, compiles the workspace packages and the API,
#              then produces a self-contained production deployment of the
#              api package (pnpm deploy: prod deps + workspace deps injected)
#   migrator — builder image + Prisma CLI, used for `db migrate`/seed
#   runtime  — the deployed artifact only; no compilers, no dev dependencies
#
ARG NODE_VERSION=24
ARG PNPM_VERSION=12.23.0

# ────────────────────────────────────────────────────────────── base ──
FROM node:${NODE_VERSION}-bookworm-slim AS base
ENV PNPM_HOME=/pnpm
ENV PATH="$PNPM_HOME:$PATH"
ENV CI=true
RUN corepack enable && corepack prepare pnpm@${PNPM_VERSION} --activate
WORKDIR /app

# ───────────────────────────────────────────────────────── toolchain ──
# OpenSSL + CA certificates for TLS connections to managed PostgreSQL and the
# Prisma CLI/migration toolchain.
FROM base AS toolchain
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/*

# ────────────────────────────────────────────────────────────── deps ──
FROM toolchain AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/auth/package.json packages/auth/package.json
COPY packages/db/package.json packages/db/package.json
COPY packages/env/package.json packages/env/package.json
COPY packages/shared/package.json packages/shared/package.json
COPY packages/ui/package.json packages/ui/package.json
COPY packages/typescript-config packages/typescript-config

# Lifecycle scripts run during install and therefore need these sources to
# already exist in the layer:
#   - apps/api/scripts: the api postinstall (chmod of the nestjs-trpc binary)
#   - packages/env:    the root postinstall builds it (tsc)
#   - packages/db:     the root postinstall emits the Prisma 8 contract
COPY apps/api/scripts apps/api/scripts
COPY packages/env/src packages/env/src
COPY packages/env/tsconfig.json packages/env/tsconfig.json
COPY packages/db/prisma packages/db/prisma
COPY packages/db/src/prisma packages/db/src/prisma
COPY packages/db/prisma.config.ts packages/db/prisma.config.ts
COPY packages/db/tsconfig.json packages/db/tsconfig.json

RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile

# ─────────────────────────────────────────────────────────── builder ──
FROM deps AS builder
COPY apps ./apps
COPY packages ./packages

# Build every workspace package the API consumes, then the API itself, then
# assemble the production deployment (prod-only dependency closure).
RUN pnpm --filter @telehealth/env build \
 && pnpm --filter @telehealth/db build \
 && pnpm --filter @telehealth/auth build \
 && pnpm --filter @workspace/shared build \
 && pnpm --filter api build \
 && pnpm deploy --filter api --prod /out

# ────────────────────────────────────────────────────────── migrator ──
# Same image as the builder (it carries the Prisma CLI, the contract and the
# migrations) but with a one-shot command: schema changes are applied by an
# explicit job, never by the API container on boot.
FROM builder AS migrator
ENV NODE_ENV=production
CMD ["pnpm", "--filter", "@telehealth/db", "run", "migrate"]

# ─────────────────────────────────────────────────────────── runtime ──
FROM base AS runtime
ENV NODE_ENV=production
ENV PORT=3001
RUN apt-get update \
 && apt-get install -y --no-install-recommends curl ca-certificates \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY --from=builder --chown=node:node /out ./

# Local file storage (dev/staging) writes here; in production uploads go to
# S3, but the directory must exist and be writable by the unprivileged user.
RUN mkdir -p /app/uploads && chown -R node:node /app/uploads

USER node
EXPOSE 3001

# Readiness (database connectivity) — see docs/OPERATIONS.md.
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD curl -fsS "http://127.0.0.1:${PORT}/health" || exit 1

# NODE_ENV=production, PORT and DATABASE_URL come from the environment
# (docker compose / orchestrator) — never baked into the image.
CMD ["node", "dist/main.js"]
