/**
 * Auto-mock for PrismaService — prevents Jest from resolving
 * the real PrismaService (which imports ESM packages).
 */
import { Injectable } from "@nestjs/common"
import { createPrisma8Mock } from "@test/mocks/prisma8"

@Injectable()
export class PrismaService {
  readonly client = createPrisma8Mock()
  readonly db = this.client
  readonly contract = this.client.contract
  readonly orm = this.client.orm
  readonly sql = this.client.sql
  readonly raw = this.client.raw
  readonly transaction = this.client.transaction
  readonly query = this.client.query.mockResolvedValue([{ ok: 1 }])
  readonly execute = this.client.execute
}
