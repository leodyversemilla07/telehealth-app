// Prisma 8 client for the database package. It owns a pg Pool so the runtime
// keeps the same TLS behaviour the old Prisma 7 driver adapter provided
// (DATABASE_SSL_CA, sslmode=require|prefer, TLS for remote non-localhost hosts).
import "@telehealth/env/load"
import postgres from "@prisma/orm-postgres/runtime"
import { contractFromJson } from "@prisma/orm-postgres/static"
import { Pool } from "pg"
import type { Contract } from "./contract.d.js"
import contractJson from "./contract.json"

export const contract = contractFromJson<Contract>(contractJson)

const databaseUrl = process.env.DATABASE_URL
if (!databaseUrl) {
  throw new Error("DATABASE_URL environment variable is required")
}

// RDS requires TLS (pg_hba rejects "no encryption"). Prisma's CLI enables
// SSL automatically for remote hosts, so mirror that here: enable TLS for any
// non-localhost host (or ?sslmode=require|prefer).
const url = new URL(databaseUrl)
const sslMode = url.searchParams.get("sslmode")
const isRemote = !["localhost", "127.0.0.1"].includes(url.hostname)
const ssl =
  sslMode === "require" ||
  sslMode === "prefer" ||
  (sslMode === null && isRemote)
const databaseCa = process.env.DATABASE_SSL_CA?.replace(/\\n/g, "\n")

const pool = new Pool({
  connectionString: databaseUrl,
  ...(ssl
    ? {
        ssl: {
          rejectUnauthorized: true,
          ...(databaseCa ? { ca: databaseCa } : {}),
        },
      }
    : {}),
})

/**
 * Single shared Prisma 8 client for the process. The pg Pool above is owned by
 * this module and reused by every query; do not call `closeDb()` in request
 * handlers, only in short-lived scripts / app shutdown.
 */
export const db = postgres({ contract, pg: pool })

export const prisma = db

export type Db = typeof db

/** Close the Prisma runtime and the owned pg pool. Idempotent. */
let closed = false
export async function closeDb(): Promise<void> {
  if (closed) return
  closed = true
  await db.close()
  await pool.end()
}
