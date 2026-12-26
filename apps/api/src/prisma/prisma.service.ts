import { Injectable, type OnModuleDestroy } from "@nestjs/common"
import { closeDb, db } from "@telehealth/db"

/**
 * NestJS wrapper around the shared Prisma 8 client singleton (`@telehealth/db`).
 *
 * The client is created once at module scope in @telehealth/db; this service
 * simply exposes its facets (orm, sql, raw, query, execute, transaction) so
 * Nest providers inject one stable object. No second pool is created.
 */
@Injectable()
export class PrismaService implements OnModuleDestroy {
  readonly db = db
  readonly client = db
  readonly contract = db.contract
  readonly orm = db.orm
  readonly sql = db.sql
  readonly raw = db.raw
  readonly transaction = db.transaction.bind(db)
  readonly query = db.query.bind(db)
  readonly execute = db.execute.bind(db)

  async onModuleDestroy() {
    await closeDb()
  }
}
