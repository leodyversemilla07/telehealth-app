/**
 * Mock for @/prisma/prisma.service — avoids importing the real Prisma runtime
 * and its generated contract code that Jest can't resolve.
 *
 * Usage in jest moduleNameMapper:
 *   "^@/prisma/prisma\\.service$": "<rootDir>/../test/mocks/prisma.service.ts"
 */
import { createPrisma8Mock } from "./prisma8"

export class PrismaService {
  readonly client = createPrisma8Mock()
  readonly db = this.client
  readonly contract = this.client.contract
  readonly orm = this.client.orm
  readonly sql = this.client.sql
  readonly raw = this.client.raw
  readonly transaction = this.client.transaction
  readonly query = this.client.query
  readonly execute = this.client.execute
  readonly closeDb = this.client.close
}
