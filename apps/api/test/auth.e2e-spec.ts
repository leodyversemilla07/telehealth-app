import type { INestApplication } from "@nestjs/common"
import { Test, type TestingModule } from "@nestjs/testing"
import {
  type ModelMock,
  queryLimit,
  queryOffset,
  queryWhere,
} from "@test/mocks/prisma8"
import request from "supertest"
import type { App } from "supertest/types"
import type { Mock } from "vitest"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { PrismaService } from "../src/prisma/prisma.service.js"
import { mockGetSession } from "./mocks/telehealth-auth"

/**
 * Full-AppModule e2e (mirrors crm/apps/api/test/auth.e2e.spec.ts):
 * boot the REAL module graph via Test.createTestingModule({ imports:
 * [AppModule] }) and drive it with supertest over actual HTTP. Env fallbacks
 * must be set BEFORE AppModule is imported (validation runs at import time).
 */
const fallback = (key: string, value: string) => {
  if (!process.env[key]) {
    process.env[key] = value
  }
}

fallback(
  "DATABASE_URL",
  "postgresql://postgres:postgres@localhost:5432/telehealth_test",
)
fallback("BETTER_AUTH_SECRET", "test-secret-0123456789abcdef0123456789abcdef")
fallback("BETTER_AUTH_URL", "http://localhost:3001")
fallback("API_URL", "http://localhost:3001")

describe("API (e2e) — full AppModule", () => {
  let app: INestApplication<App>
  let prisma: PrismaService

  beforeAll(async () => {
    const { AppModule } = await import("../src/app.module")
    // Imported dynamically too: create-app pulls in the Better Auth
    // instance, which reads the env at module scope — the fallbacks above
    // have to be in place first.

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile()

    app = moduleFixture.createNestApplication({ bodyParser: false })
    prisma = moduleFixture.get(PrismaService)
    await app.init()
  })

  afterAll(async () => {
    await app.close()
  })

  describe("health", () => {
    it("serves the health endpoint with database probe", async () => {
      const client = prisma as unknown as { db: { query: Mock } }
      client.db.query.mockResolvedValue([{ ok: 1 }])
      const res = await request(app.getHttpServer()).get("/").expect(200)

      expect(res.body).toMatchObject({ status: "ok" })
      expect(res.body.database).toMatchObject({ status: "healthy" })
      expect(typeof res.body.timestamp).toBe("string")
    })
  })

  describe("auth surface", () => {
    it("mounts the auth handler (probe used by the load balancer)", async () => {
      await request(app.getHttpServer()).get("/auth/ok").expect(200)
    })

    it("rejects an unauthenticated request to a guarded route (401)", async () => {
      mockGetSession.mockResolvedValueOnce(null)
      await request(app.getHttpServer())
        .get("/api/trpc/admin.listUsers?input=%7B%7D")
        .expect(401)
    })

    it("forbids a non-admin role on the admin area (403)", async () => {
      mockGetSession.mockResolvedValueOnce({
        user: { id: "patient-1", role: "PATIENT" },
      })
      await request(app.getHttpServer())
        .get("/api/trpc/admin.listUsers?input=%7B%7D")
        .expect(403)
    })

    it("lets an admin through and returns the paginated list", async () => {
      mockGetSession.mockResolvedValueOnce({
        // The tRPC admin procedures are ADMIN-only, so the privileged-role
        // rule also requires 2FA on the session (same rule as the retired
        // REST interceptor).
        user: { id: "admin-1", role: "ADMIN", twoFactorEnabled: true },
      })
      const users = prisma.orm.public.User as unknown as ModelMock
      users.all.mockResolvedValue([
        { id: "u1", name: "Ada", email: "ada@example.com" },
      ])
      users.aggregate
        .mockResolvedValueOnce({ count: 1 })
        .mockResolvedValueOnce([{ role: "ADMIN", count: 1 }])

      const res = await request(app.getHttpServer())
        .get("/api/trpc/admin.listUsers?input=%7B%7D")
        .expect(200)

      expect(res.body.result.data.items).toHaveLength(1)
      expect(res.body.result.data.total).toBe(1)
      expect(res.body.result.data.roleCounts).toEqual({
        PATIENT: 0,
        DOCTOR: 0,
        ADMIN: 1,
      })
    })

    it("forwards the admin list filters to the query layer", async () => {
      mockGetSession.mockResolvedValueOnce({
        user: { id: "admin-1", role: "ADMIN", twoFactorEnabled: true },
      })
      const users = prisma.orm.public.User as unknown as ModelMock
      users.all.mockResolvedValue([])
      users.aggregate
        .mockResolvedValueOnce({ count: 0 })
        .mockResolvedValueOnce([])

      await request(app.getHttpServer())
        .get("/api/trpc/admin.listUsers")
        .query({
          input: JSON.stringify({
            limit: 10,
            offset: 20,
            search: "ada",
            role: "ADMIN",
          }),
        })
        .expect(200)

      expect(queryLimit(users.all)).toBe(10)
      expect(queryOffset(users.all)).toBe(20)
      expect(queryWhere(users.all)).toEqual({
        AND: [
          {
            OR: expect.arrayContaining([{ email: { ilike: "%ada%" } }]),
          },
          { role: "ADMIN" },
        ],
      })
    })
  })

  describe("validation", () => {
    it("404s unknown routes", async () => {
      await request(app.getHttpServer())
        .get("/definitely-not-a-route")
        .expect(404)
    })
  })
})
