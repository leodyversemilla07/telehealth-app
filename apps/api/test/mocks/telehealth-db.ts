/**
 * Mock for @telehealth/db (the shared Prisma package).
 *
 * Exposes the Prisma 8 client surface used by the API: the chainable
 * `orm.public.*` models, `raw.sql`, `query`, `execute`, `transaction`, the
 * contract enums and error helpers. The real package constructs a Postgres
 * pool from DATABASE_URL, which tests must not do.
 */
export * from "./prisma8"

import { createPrisma8Mock } from "./prisma8"

export const db = createPrisma8Mock()
export const prisma = db
export const contract = db.contract
export const closeDb = jest.fn().mockResolvedValue(undefined)
