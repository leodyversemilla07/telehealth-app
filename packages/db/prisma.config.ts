// Prisma 8 CLI config. The native Prisma 8 contract lives beside the emitted
// artefacts and runtime client in src/prisma/ (application layout). Migration
// packages are stored under migrations/app/. `@telehealth/env/load` resolves
// DATABASE_URL from the workspace-root .env (+ .env.local), matching the rest
// of the workspace.
import "@telehealth/env/load"
import { defineConfig as ormConfig } from "@prisma/orm-postgres/config"
import { definePrismaConfig } from "prisma/config"

export default definePrismaConfig({
  orm: ormConfig({
    contract: "./src/prisma/contract.prisma",
    db: {
      connection: process.env.DATABASE_URL!,
    },
  }),
})
