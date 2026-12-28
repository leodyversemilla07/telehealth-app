import { Logger } from "@nestjs/common"
import {
  type Express,
  type NextFunction,
  type Request,
  type Response,
} from "express"
import type { Mock } from "vitest"
import { vi } from "vitest"

// ── Module-level doubles (mock-prefixed so vi.mock factories close over them) ──
const mockRouteHandlers: Array<{
  path: string
  handler: (req: Request, res: Response) => void
}> = []
const mockMiddleware: unknown[][] = []
const hoistedMocks = vi.hoisted(() => ({
  mockSocketHandlers: {} as Record<string, (socket: unknown) => void>,
  mockHelmetOpts: [] as unknown[],
  mockGetSession: vi.fn(),
  mockCreate: vi.fn(),
}))
const mockCorsOrigins: Array<
  (
    origin: string | undefined,
    cb: (e: Error | null, ok?: boolean) => void,
  ) => void
> = []

const mockHttpServer = { __mockServer: true }
const mockGetHealth = vi.fn()
const mockStorageRead = vi.fn()
const mockSocketSetServer = vi.fn()
const mockRedisConfigureSocketIo = vi.fn().mockResolvedValue(false)
const mockMedicalDocumentFindFirst = vi.fn()

const mockExpress = {
  set: vi.fn() as unknown as Express["set"],
  get: ((path: string, handler: (req: Request, res: Response) => void) => {
    mockRouteHandlers.push({ path, handler })
    return mockExpress
  }) as unknown as Express["get"],
  use: vi.fn() as unknown as Express["use"],
} as Express

const mockApp = {
  getHttpAdapter: () => ({ getInstance: () => mockExpress }),
  setGlobalPrefix: vi.fn(),
  enableShutdownHooks: vi.fn(),
  getHttpServer: () => mockHttpServer,
  use: vi.fn((...args: unknown[]) => {
    mockMiddleware.push(args)
  }),
  useGlobalFilters: vi.fn(),
  useGlobalInterceptors: vi.fn(),
  enableCors: vi.fn(
    (opts: {
      origin: (
        o: string | undefined,
        cb: (e: Error | null, ok?: boolean) => void,
      ) => void
    }) => {
      mockCorsOrigins.push(opts.origin)
    },
  ),
  useGlobalPipes: vi.fn(),
  get: vi.fn((token: unknown) => {
    const name = (token as { name?: string } | undefined)?.name
    if (name === "SocketService") return { setServer: mockSocketSetServer }
    if (name === "RedisService") {
      return { configureSocketIo: mockRedisConfigureSocketIo }
    }
    if (name === "StorageService") return { read: mockStorageRead }
    if (name === "PrismaService") {
      const query: Record<string, unknown> = {}
      query.where = vi.fn(() => query)
      query.include = vi.fn(() => query)
      query.first = mockMedicalDocumentFindFirst
      return {
        orm: { public: { MedicalDocument: query } },
      }
    }
    if (name === "AppService") {
      return { getHealth: mockGetHealth }
    }
    return undefined
  }),
  listen: vi.fn().mockResolvedValue(undefined),
}

hoistedMocks.mockCreate.mockResolvedValue(mockApp)

// ── Vitest hoists vi.mock factories above imports ──
vi.mock("@nestjs/core", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@nestjs/core")>()
  return {
    ...actual,
    NestFactory: { ...actual.NestFactory, create: hoistedMocks.mockCreate },
  }
})
vi.mock("@telehealth/env/load", () => ({}))
vi.mock("./app.module", () => ({ AppModule: {} }))
vi.mock("./auth/auth", () => ({
  auth: { api: { getSession: hoistedMocks.mockGetSession } },
}))
vi.mock("./config/swagger.config", () => ({ setupSwagger: vi.fn() }))
vi.mock("./notifications/socket.service", () => ({
  SocketService: class {},
}))
vi.mock("./redis/redis.service", () => ({
  RedisService: class {},
}))
vi.mock("./storage/storage.service", () => ({
  StorageService: class {},
}))
vi.mock("socket.io", () => ({
  Server: class {
    on(event: string, handler: (socket: unknown) => void) {
      hoistedMocks.mockSocketHandlers[event] = handler
    }
  },
}))
vi.mock("helmet", () => ({
  __esModule: true,
  default: (opts: unknown) => {
    hoistedMocks.mockHelmetOpts.push(opts)
    return vi.fn()
  },
}))

import { auth } from "./auth/auth"
import { setupSwagger } from "./config/swagger.config"
import { createApp } from "./create-app"

const { mockSocketHandlers, mockHelmetOpts, mockCreate } = hoistedMocks

// createApp() pulls the full module graph (incl. the real generated Prisma
// client via PrismaService) inside the per-test beforeEach. Give the suite
// extra time for the module graph to initialize on a cold transform cache.
vi.setConfig({ testTimeout: 20_000 })

// ── helpers ────────────────────────────────────────────────────────────────

async function bootAndFlush() {
  // createApp() is explicit per test — no import-time side effect to isolate.
  await createApp()
  // The factory's promise chain settles across microtasks + a macrotask tick.
  await new Promise((resolve) => setTimeout(resolve, 0))
  await new Promise((resolve) => setImmediate(resolve))
}

function makeRes() {
  return {
    status: vi.fn().mockReturnThis(),
    json: vi.fn(),
    setHeader: vi.fn(),
    send: vi.fn(),
    end: vi.fn(),
  }
}

function makeReq(overrides: Record<string, unknown> = {}) {
  return {
    params: {},
    headers: {},
    ...overrides,
  } as unknown as Request
}

function makeSocket(partial: { token?: string; cookie?: string } = {}) {
  const socket = {
    handshake: {
      auth: partial.token ? { token: partial.token } : {},
      headers: {},
    },
    data: {} as Record<string, unknown>,
    on: vi.fn(),
    join: vi.fn(),
    disconnect: vi.fn(),
  }
  if (partial.cookie) {
    socket.handshake.headers.cookie = partial.cookie
  }
  return socket
}

function uploadsHandler(): (
  req: Request,
  res: Response,
  next: NextFunction,
) => Promise<void> {
  const found = mockMiddleware.find((args) => args[0] === "/uploads/:key")
  return found?.[1] as (
    req: Request,
    res: Response,
    next: NextFunction,
  ) => Promise<void>
}

const originalEnv: Record<string, string | undefined> = {
  NODE_ENV: process.env.NODE_ENV,
  PORT: process.env.PORT,
  LIVEKIT_URL: process.env.LIVEKIT_URL,
  CORS_ORIGIN: process.env.CORS_ORIGIN,
}

// ── spec ───────────────────────────────────────────────────────────────────

describe("main bootstrap", () => {
  beforeAll(() => {
    vi.spyOn(Logger.prototype, "log").mockImplementation(() => undefined)
  })

  afterAll(() => {
    vi.restoreAllMocks()
    for (const [key, value] of Object.entries(originalEnv)) {
      if (value === undefined) {
        delete process.env[key]
      } else {
        process.env[key] = value
      }
    }
  })

  beforeEach(async () => {
    process.env.NODE_ENV = "development"
    process.env.PORT = "3101"
    delete process.env.LIVEKIT_URL
    vi.clearAllMocks()
    mockMiddleware.length = 0
    mockRouteHandlers.length = 0
    mockHelmetOpts.length = 0
    mockCorsOrigins.length = 0
    delete mockSocketHandlers.connection
    // Non-avatar upload keys must resolve to a document the session user owns
    // (patient/doctor/admin) — default to the bearer/cookie user being the
    // patient so the auth-gate tests can focus on the middleware flow.
    mockMedicalDocumentFindFirst.mockResolvedValue({
      appointment: { patientId: "u1", doctor: { userId: "doc-1" } },
    })
    mockGetHealth.mockResolvedValue({
      status: "ok",
      database: { status: "healthy", latencyMs: 3 },
    })
    await bootAndFlush()
  })

  it("creates the Nest app without a body parser but with buffered logs", () => {
    expect(mockCreate).toHaveBeenCalledWith(expect.anything(), {
      bodyParser: false,
      bufferLogs: true,
    })
  })

  it("registers the health route at / for ALB checks", () => {
    const res = makeRes()
    const route = mockRouteHandlers.find((r) => r.path === "/")
    route?.handler({} as Request, res as unknown as Response)
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ status: "ok" }),
    )
  })

  it("registers a readiness route at /health that reports database health", async () => {
    const res = makeRes()
    const route = mockRouteHandlers.find((r) => r.path === "/health")
    expect(route).toBeDefined()
    await route?.handler({} as Request, res as unknown as Response)
    expect(res.status).toHaveBeenCalledWith(200)
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({
        status: "ok",
        database: expect.objectContaining({ status: "healthy" }),
      }),
    )
  })

  it("answers 503 on /health when the database is unreachable", async () => {
    mockGetHealth.mockResolvedValue({
      status: "ok",
      database: { status: "unhealthy", latencyMs: null },
    })
    const res = makeRes()
    const route = mockRouteHandlers.find((r) => r.path === "/health")
    await route?.handler({} as Request, res as unknown as Response)
    expect(res.status).toHaveBeenCalledWith(503)
  })

  it("registers global prefix, shutdown hooks, filters and interceptors", () => {
    expect(mockApp.setGlobalPrefix).toHaveBeenCalledWith("api")
    expect(mockApp.enableShutdownHooks).toHaveBeenCalled()
    expect(mockApp.useGlobalFilters).toHaveBeenCalledTimes(1)
    expect(mockApp.useGlobalInterceptors).toHaveBeenCalledTimes(2)
    // REST bodies are validated by the Zod pipe on the route itself, so
    // there is no global class-validator pipe any more.
    expect(mockApp.useGlobalPipes).not.toHaveBeenCalled()
  })

  it("mounts the response compression middleware", () => {
    // The API sits behind the Next.js rewrite proxy, so the browser gets
    // whatever the API sends: JSON payloads must be compressed here.
    const compressionMiddleware = mockMiddleware.find(
      (args) => typeof args[0] === "function" && args[0].name === "compression",
    )
    expect(compressionMiddleware).toBeDefined()
  })

  it("serves local uploads statically and mounts the streaming middleware", () => {
    expect(mockMiddleware.some((args) => args[0] === "/uploads")).toBe(true)
    expect(mockMiddleware.some((args) => args[0] === "/uploads/:key")).toBe(
      true,
    )
  })

  it("enables CORS for no-origin and allowed origins, rejects others", () => {
    const origin = mockCorsOrigins[0]
    const cb = vi.fn()
    origin(undefined, cb)
    expect(cb).toHaveBeenCalledWith(null, true)
    origin("http://localhost:3001", cb)
    expect(cb).toHaveBeenCalledWith(null, true)
    origin("http://evil.example.com", cb)
    expect(cb).toHaveBeenCalledWith(expect.any(Error))
  })

  it("applies helmet with HSTS preload and safe CSP defaults", () => {
    const opts = mockHelmetOpts[0] as {
      hsts: { preload: boolean; includeSubDomains: boolean }
      contentSecurityPolicy: { directives: { connectSrc: string[] } }
    }
    expect(opts.hsts.preload).toBe(true)
    expect(opts.hsts.includeSubDomains).toBe(true)
    expect(opts.contentSecurityPolicy.directives.connectSrc).toEqual(["'self'"])
  })

  it("adds the LiveKit origin to connect-src when LIVEKIT_URL is set", async () => {
    mockHelmetOpts.length = 0
    process.env.LIVEKIT_URL = "https://livekit.example.com"
    await bootAndFlush()
    const opts = mockHelmetOpts[0] as {
      contentSecurityPolicy: { directives: { connectSrc: string[] } }
    }
    expect(opts.contentSecurityPolicy.directives.connectSrc).toContain(
      "https://livekit.example.com",
    )
  })

  it("tolerates an invalid LIVEKIT_URL", async () => {
    mockHelmetOpts.length = 0
    process.env.LIVEKIT_URL = "not a valid url"
    await bootAndFlush()
    const opts = mockHelmetOpts[0] as {
      contentSecurityPolicy: { directives: { connectSrc: string[] } }
    }
    expect(opts.contentSecurityPolicy.directives.connectSrc).toEqual(["'self'"])
  })

  it("skips Swagger in production", async () => {
    vi.clearAllMocks()
    process.env.NODE_ENV = "production"
    await bootAndFlush()
    expect(setupSwagger).not.toHaveBeenCalled()
  })

  it("main.ts boots createApp() and listens on the configured PORT", async () => {
    vi.clearAllMocks()
    vi.resetModules()
    await import("./main")
    await new Promise((resolve) => setTimeout(resolve, 0))
    await new Promise((resolve) => setImmediate(resolve))
    expect(mockCreate).toHaveBeenCalled()
    expect(mockApp.listen).toHaveBeenCalledWith("3101")
  })

  // ── /uploads/:key streaming middleware ───────────────────────────────────

  it("rejects keys with traversal", async () => {
    const res = makeRes()
    await uploadsHandler()(
      makeReq({ params: { key: "../etc/passwd" } }),
      res as unknown as Response,
      vi.fn() as never,
    )
    expect(res.status).toHaveBeenCalledWith(400)
    expect(res.end).toHaveBeenCalled()
  })

  it("rejects keys containing slashes", async () => {
    const res = makeRes()
    await uploadsHandler()(
      makeReq({ params: { key: "a/b" } }),
      res as unknown as Response,
      vi.fn() as never,
    )
    expect(res.status).toHaveBeenCalledWith(400)
  })

  it("streams public avatar keys without a session", async () => {
    mockStorageRead.mockResolvedValue({
      data: Buffer.from("bytes"),
      contentType: "image/jpeg",
    })
    const res = makeRes()
    await uploadsHandler()(
      makeReq({ params: { key: "avatar-u-1.jpg" } }),
      res as unknown as Response,
      vi.fn() as never,
    )
    expect(res.setHeader).toHaveBeenCalledWith("Content-Type", "image/jpeg")
    expect(res.send).toHaveBeenCalledWith(Buffer.from("bytes"))
  })

  it("401s non-avatar keys without credentials", async () => {
    ;(auth.api.getSession as Mock).mockResolvedValue(null)
    const res = makeRes()
    await uploadsHandler()(
      makeReq({ params: { key: "report-1.pdf" } }),
      res as unknown as Response,
      vi.fn() as never,
    )
    expect(res.status).toHaveBeenCalledWith(401)
    expect(res.end).toHaveBeenCalled()
  })

  it("authenticates non-avatar keys via bearer token", async () => {
    ;(auth.api.getSession as Mock).mockResolvedValue({
      user: { id: "u1" },
    })
    mockStorageRead.mockResolvedValue({
      data: Buffer.from("private"),
      contentType: "application/pdf",
    })
    const res = makeRes()
    await uploadsHandler()(
      makeReq({
        params: { key: "report-1.pdf" },
        headers: { authorization: "Bearer tok123" },
      }),
      res as unknown as Response,
      vi.fn() as never,
    )
    expect(res.send).toHaveBeenCalledWith(Buffer.from("private"))
  })

  it("authenticates non-avatar keys via session cookie", async () => {
    ;(auth.api.getSession as Mock).mockResolvedValue({
      user: { id: "u1" },
    })
    mockStorageRead.mockResolvedValue({
      data: Buffer.from("private"),
      contentType: "application/pdf",
    })
    const res = makeRes()
    await uploadsHandler()(
      makeReq({
        params: { key: "report-1.pdf" },
        headers: { cookie: "session=abc; Path=/" },
      }),
      res as unknown as Response,
      vi.fn() as never,
    )
    expect(res.send).toHaveBeenCalledWith(Buffer.from("private"))
  })

  it("403s non-avatar keys when the session user is not the document owner", async () => {
    ;(auth.api.getSession as Mock).mockResolvedValue({
      user: { id: "stranger-9" },
    })
    mockMedicalDocumentFindFirst.mockResolvedValue({
      appointment: { patientId: "u1", doctor: { userId: "doc-1" } },
    })
    const res = makeRes()
    await uploadsHandler()(
      makeReq({
        params: { key: "report-1.pdf" },
        headers: { cookie: "session=abc; Path=/" },
      }),
      res as unknown as Response,
      vi.fn() as never,
    )
    expect(res.status).toHaveBeenCalledWith(403)
    // The storage layer must not be hit for forbidden keys
    expect(mockStorageRead).not.toHaveBeenCalled()
  })

  it("falls through to 404 handling for unknown keys (no key-validity leak)", async () => {
    ;(auth.api.getSession as Mock).mockResolvedValue({
      user: { id: "u1" },
    })
    mockMedicalDocumentFindFirst.mockResolvedValue(null)
    const next = vi.fn()
    await uploadsHandler()(
      makeReq({
        params: { key: "does-not-exist.pdf" },
        headers: { cookie: "session=abc; Path=/" },
      }),
      makeRes() as unknown as Response,
      next as never,
    )
    expect(next).toHaveBeenCalled()
    expect(mockStorageRead).not.toHaveBeenCalled()
  })

  it("falls through to the 404 path when the object is missing", async () => {
    mockStorageRead.mockResolvedValue(null)
    const next = vi.fn()
    const res = makeRes()
    await uploadsHandler()(
      makeReq({ params: { key: "avatar-u-1.jpg" } }),
      res as unknown as Response,
      next as never,
    )
    expect(next).toHaveBeenCalled()
    expect(res.send).not.toHaveBeenCalled()
  })

  it("forwards storage errors to the error middleware", async () => {
    mockStorageRead.mockRejectedValue(new Error("s3 down"))
    const next = vi.fn()
    const res = makeRes()
    await uploadsHandler()(
      makeReq({ params: { key: "avatar-u-1.jpg" } }),
      res as unknown as Response,
      next as never,
    )
    expect(next).toHaveBeenCalledWith(new Error("s3 down"))
  })

  // ── socket.io wiring ─────────────────────────────────────────────────────

  it("wires Socket.IO to Redis and shares it with SocketService", () => {
    expect(typeof mockSocketHandlers.connection).toBe("function")
    expect(mockRedisConfigureSocketIo).toHaveBeenCalled()
    expect(mockSocketSetServer).toHaveBeenCalled()
  })

  it("disconnects sockets without a session", () => {
    ;(auth.api.getSession as Mock).mockResolvedValue(null)
    mockSocketHandlers.connection(makeSocket())
    const socket = makeSocket()
    mockSocketHandlers.connection(socket)
    expect(socket.disconnect).toHaveBeenCalledWith(true)
  })

  it("joins sockets authenticated via bearer token", async () => {
    ;(auth.api.getSession as Mock).mockResolvedValue({
      user: { id: "user-tok" },
    })
    const socket = makeSocket({ token: "tok123" })
    await mockSocketHandlers.connection(socket)
    expect(socket.data.userId).toBe("user-tok")
    expect(socket.join).toHaveBeenCalledWith("user-tok")
    expect(socket.on).toHaveBeenCalledWith("disconnect", expect.any(Function))
    expect(socket.on).toHaveBeenCalledWith("join", expect.any(Function))
  })

  it("authenticates via session cookie when no token is present", async () => {
    ;(auth.api.getSession as Mock).mockResolvedValue({
      user: { id: "user-cookie" },
    })
    const socket = makeSocket({ cookie: "session=abc; Path=/" })
    await mockSocketHandlers.connection(socket)
    expect(socket.data.userId).toBe("user-cookie")
    expect(socket.join).toHaveBeenCalledWith("user-cookie")
  })
})
