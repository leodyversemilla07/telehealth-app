import { Test, type TestingModule } from "@nestjs/testing"
import {
  createPrisma8Mock,
  type Prisma8Mock,
  queryLimit,
  queryOffset,
  queryOrderBy,
  querySelect,
  queryWhere,
  whereArgs,
} from "@test/mocks/prisma8"
import type { Mock } from "vitest"
import { PrismaService } from "../prisma/prisma.service"
import { AuditLogsService } from "./audit-logs.service"

/**
 * Evaluate the raw `where` callbacks for one field. `queryWhere` normalizes
 * `Date` values to `{}`, so this helper preserves the exact instant values.
 */
function evaluateFieldWhereCallbacks(
  terminalMock: Mock,
  field: string,
): unknown[] {
  const fieldProxy = new Proxy(
    {},
    {
      get(_target, prop) {
        if (prop !== field) return undefined
        return new Proxy(
          {},
          {
            get(_opTarget, op) {
              if (typeof op !== "string") return undefined
              return (value: unknown) => ({ [field]: { [op]: value } })
            },
          },
        )
      },
    },
  )

  return (whereArgs(terminalMock) as Array<(log: unknown) => unknown>).map(
    (predicate) => predicate(fieldProxy),
  )
}

describe("AuditLogsService", () => {
  let service: AuditLogsService
  let prisma: Prisma8Mock

  beforeEach(async () => {
    const prismaMock = createPrisma8Mock()
    prisma = prismaMock

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuditLogsService,
        {
          provide: PrismaService,
          useValue: prismaMock as unknown as PrismaService,
        },
      ],
    }).compile()

    service = module.get<AuditLogsService>(AuditLogsService)
  })

  describe("createLog", () => {
    it("should skip DB lookups when both emails are provided", async () => {
      prisma.orm.public.AuditLog.create.mockResolvedValue({ id: "log-1" })

      const result = await service.createLog(
        "u1",
        "User Login",
        "u2",
        "reason",
        "actor@test.com",
        "target@test.com",
      )

      expect(result).toEqual({ id: "log-1" })
      expect(prisma.orm.public.User.first).not.toHaveBeenCalled()
      expect(prisma.orm.public.AuditLog.create).toHaveBeenCalledWith({
        action: "User Login",
        actorId: "u1",
        actorEmail: "actor@test.com",
        targetId: "u2",
        targetEmail: "target@test.com",
        reason: "reason",
      })
    })

    it("should resolve the actor email from the database when omitted", async () => {
      prisma.orm.public.User.first.mockResolvedValue({
        email: "resolved@test.com",
      })
      prisma.orm.public.AuditLog.create.mockResolvedValue({ id: "log-2" })

      await service.createLog("u1", "User Logout", undefined, undefined)

      expect(prisma.orm.public.User.first).toHaveBeenCalledTimes(1)
      expect(queryWhere(prisma.orm.public.User.first)).toEqual({ id: "u1" })
      expect(querySelect(prisma.orm.public.User.first)).toEqual(["email"])
      expect(prisma.orm.public.AuditLog.create).toHaveBeenCalledWith(
        expect.objectContaining({ actorEmail: "resolved@test.com" }),
      )
    })

    it("should resolve the target email when targetId is given", async () => {
      prisma.orm.public.User.first
        .mockResolvedValueOnce({ email: "actor@test.com" })
        .mockResolvedValueOnce({ email: "target@test.com" })
      prisma.orm.public.AuditLog.create.mockResolvedValue({ id: "log-3" })

      await service.createLog("u1", "Ban User", "u2", "policy")

      expect(prisma.orm.public.User.first).toHaveBeenCalledTimes(2)
      expect(queryWhere(prisma.orm.public.User.first, 0)).toEqual({
        id: "u1",
      })
      expect(querySelect(prisma.orm.public.User.first, 0)).toEqual(["email"])
      expect(queryWhere(prisma.orm.public.User.first, 1)).toEqual({
        id: "u2",
      })
      expect(querySelect(prisma.orm.public.User.first, 1)).toEqual(["email"])
      expect(prisma.orm.public.AuditLog.create).toHaveBeenCalledWith({
        action: "Ban User",
        actorId: "u1",
        actorEmail: "actor@test.com",
        targetId: "u2",
        targetEmail: "target@test.com",
        reason: "policy",
      })
    })

    it("should default unknown emails and null fields", async () => {
      prisma.orm.public.User.first.mockResolvedValue(null)
      prisma.orm.public.AuditLog.create.mockResolvedValue({ id: "log-4" })

      await service.createLog("missing-user", "Some Action")

      expect(prisma.orm.public.AuditLog.create).toHaveBeenCalledWith({
        action: "Some Action",
        actorId: "missing-user",
        actorEmail: "unknown@system",
        targetId: null,
        targetEmail: null,
        reason: null,
      })
    })
  })

  describe("getLogs", () => {
    it("should return items, total, limit and offset", async () => {
      const items = [{ id: "a1" }, { id: "a2" }]
      prisma.orm.public.AuditLog.all.mockResolvedValue(items)
      prisma.orm.public.AuditLog.aggregate.mockResolvedValue({ count: 7 })

      const result = await service.getLogs(2, 10)

      expect(result).toEqual({ items, total: 7, limit: 2, offset: 10 })
      expect(prisma.transaction).toHaveBeenCalledTimes(1)
      expect(queryWhere(prisma.orm.public.AuditLog.all)).toEqual({})
      expect(queryOrderBy(prisma.orm.public.AuditLog.all)).toEqual({
        timestamp: "desc",
      })
      expect(queryLimit(prisma.orm.public.AuditLog.all)).toBe(2)
      expect(queryOffset(prisma.orm.public.AuditLog.all)).toBe(10)
      expect(queryWhere(prisma.orm.public.AuditLog.aggregate)).toEqual({})
    })

    it("should apply default pagination when omitted", async () => {
      prisma.orm.public.AuditLog.all.mockResolvedValue([])
      prisma.orm.public.AuditLog.aggregate.mockResolvedValue({ count: 0 })

      const result = await service.getLogs()

      expect(result).toEqual({ items: [], total: 0, limit: 50, offset: 0 })
      expect(queryWhere(prisma.orm.public.AuditLog.all)).toEqual({})
      expect(queryOrderBy(prisma.orm.public.AuditLog.all)).toEqual({
        timestamp: "desc",
      })
      expect(queryLimit(prisma.orm.public.AuditLog.all)).toBe(50)
      expect(queryOffset(prisma.orm.public.AuditLog.all)).toBe(0)
    })

    it("should filter by a case-insensitive search term", async () => {
      prisma.orm.public.AuditLog.all.mockResolvedValue([])
      prisma.orm.public.AuditLog.aggregate.mockResolvedValue({ count: 0 })

      await service.getLogs(50, 0, { search: "ban" })

      const expectedWhere = {
        OR: [
          { action: { ilike: "%ban%" } },
          { actorEmail: { ilike: "%ban%" } },
          { targetEmail: { ilike: "%ban%" } },
          { reason: { ilike: "%ban%" } },
        ],
      }
      expect(queryWhere(prisma.orm.public.AuditLog.all)).toEqual(expectedWhere)
      expect(queryWhere(prisma.orm.public.AuditLog.aggregate)).toEqual(
        expectedWhere,
      )
    })

    it("should translate the PHT day range into UTC instants", async () => {
      prisma.orm.public.AuditLog.all.mockResolvedValue([])
      prisma.orm.public.AuditLog.aggregate.mockResolvedValue({ count: 0 })

      await service.getLogs(50, 0, {
        from: "2026-11-22",
        to: "2026-11-22",
      })

      // 2026-11-22 00:00 PHT = 2026-11-21T16:00:00Z; the day ends at
      // 2026-11-23 00:00 PHT = 2026-11-22T16:00:00Z (exclusive).
      expect(
        evaluateFieldWhereCallbacks(
          prisma.orm.public.AuditLog.all,
          "timestamp",
        ),
      ).toEqual([
        { timestamp: { gte: new Date("2026-11-21T16:00:00.000Z") } },
        { timestamp: { lt: new Date("2026-11-22T16:00:00.000Z") } },
      ])
      expect(
        evaluateFieldWhereCallbacks(
          prisma.orm.public.AuditLog.aggregate,
          "timestamp",
        ),
      ).toEqual([
        { timestamp: { gte: new Date("2026-11-21T16:00:00.000Z") } },
        { timestamp: { lt: new Date("2026-11-22T16:00:00.000Z") } },
      ])
      expect(queryWhere(prisma.orm.public.AuditLog.all)).toEqual({
        timestamp: { gte: expect.any(Object), lt: expect.any(Object) },
      })
      expect(queryWhere(prisma.orm.public.AuditLog.aggregate)).toEqual({
        timestamp: { gte: expect.any(Object), lt: expect.any(Object) },
      })
    })

    it("should ignore a blank search term", async () => {
      prisma.orm.public.AuditLog.all.mockResolvedValue([])
      prisma.orm.public.AuditLog.aggregate.mockResolvedValue({ count: 0 })

      await service.getLogs(50, 0, { search: "   " })

      expect(queryWhere(prisma.orm.public.AuditLog.all)).toEqual({})
      expect(queryWhere(prisma.orm.public.AuditLog.aggregate)).toEqual({})
    })
  })
})
