# syntax=docker/dockerfile:1.7
#
# Telehealth Web — production image (Next.js 16, standalone output).
#
# Build from the REPOSITORY ROOT (the pnpm workspace must be complete):
#   docker build -f apps/web/Dockerfile -t telehealth-web .
#
# API_URL is a BUILD argument on purpose: Next evaluates `rewrites()` while
# building, so the `/api/*` proxy target is baked into the routes manifest.
# Keep it pointing at the API's address inside the deployment network
# (e.g. http://api:3001) — it is never exposed to the browser.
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
# The Prisma schema engine is a native binary linked against OpenSSL; the
# slim base image ships neither the `openssl` binary nor the detection
# Prisma uses to pick its engine build.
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
#   - packages/db:     the root postinstall generates the Prisma client
COPY apps/api/scripts apps/api/scripts
COPY packages/env/src packages/env/src
COPY packages/env/tsconfig.json packages/env/tsconfig.json
COPY packages/db/prisma packages/db/prisma
COPY packages/db/prisma.config.ts packages/db/prisma.config.ts
COPY packages/db/tsconfig.json packages/db/tsconfig.json

RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile

# ─────────────────────────────────────────────────────────── builder ──
FROM deps AS builder
ARG API_URL=http://api:3001
ARG NEXT_PUBLIC_API_URL=""
ENV API_URL=$API_URL
ENV NEXT_PUBLIC_API_URL=$NEXT_PUBLIC_API_URL
ENV NODE_ENV=production

COPY apps ./apps
COPY packages ./packages

RUN pnpm --filter @telehealth/env build \
 && pnpm --filter @telehealth/db build \
 && pnpm --filter @telehealth/auth build \
 && pnpm --filter @workspace/shared build \
 && pnpm --filter web build

# ─────────────────────────────────────────────────────────── runtime ──
FROM base AS runtime
ENV NODE_ENV=production
ENV PORT=3000
ENV HOSTNAME=0.0.0.0

WORKDIR /app
# .next/standalone contains apps/web/server.js plus the traced runtime
# dependencies (outputFileTracingRoot = workspace root in next.config.mjs).
COPY --from=builder --chown=node:node /app/apps/web/.next/standalone ./
COPY --from=builder --chown=node:node /app/apps/web/.next/static ./apps/web/.next/static
COPY --from=builder --chown=node:node /app/apps/web/public ./apps/web/public

USER node
EXPOSE 3000

# Liveness only — the API container owns the database readiness signal.
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "apps/web/server.js"]
