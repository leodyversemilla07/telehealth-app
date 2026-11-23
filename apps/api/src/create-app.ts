// App factory: assembles the Nest application (middleware, interceptors,
// filters, CORS, uploads gate, socket.io) WITHOUT listening. main.ts only
// boots it and calls listen(), so the whole wiring is exercisable from
// tests without opening a port (mirrors the reference crm create-app.ts).
import { existsSync, mkdirSync } from "node:fs"
import { join } from "node:path"
import { type INestApplication, Logger, ValidationPipe } from "@nestjs/common"
import { NestFactory, Reflector } from "@nestjs/core"
import compression from "compression"
import type { NextFunction, Request, Response } from "express"
import express from "express"
import helmet from "helmet"
import { Server as SocketIOServer } from "socket.io"
import { AppModule } from "./app.module"
import { AppService } from "./app.service"
import { auth } from "./auth/auth"
import { HttpExceptionFilter } from "./common/filters/http-exception.filter"
import { RequestIdInterceptor } from "./common/interceptors/request-id.interceptor"
import { Require2FaInterceptor } from "./common/interceptors/require-2fa.interceptor"
import { authorizeUploadsKey } from "./common/middleware/uploads-gate"
import { setupSwagger } from "./config/swagger.config"
import { SocketService } from "./notifications/socket.service"
import { PrismaService } from "./prisma/prisma.service"
import { RedisService } from "./redis/redis.service"
import { StorageService } from "./storage/storage.service"

export interface CreatedApp {
  app: INestApplication
  io: SocketIOServer
}

/**
 * The validation contract for every REST route.
 *
 * Exported so the e2e suites can install the exact same pipe the app
 * factory uses. An e2e app that skips validation silently accepts
 * malformed input the production app would reject (and, conversely, sees
 * raw query strings instead of the transformed values a real request gets).
 */
export function buildValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    transformOptions: { enableImplicitConversion: true },
  })
}

export async function createApp(): Promise<CreatedApp> {
  const logger = new Logger("Bootstrap")
  const app = await NestFactory.create(AppModule, {
    bodyParser: false,
    bufferLogs: true,
  })

  const expressApp = app.getHttpAdapter().getInstance()
  // Exactly one trusted reverse-proxy hop (nginx/Next rewrite). This lets
  // Express and Nest's REST throttler key requests by the real client instead
  // of placing every production user in the proxy's 127.0.0.1 bucket. The
  // public deployment must keep the API port private and expose it via nginx.
  expressApp.set("trust proxy", 1)

  // Root health check endpoint (ALB health check requires this at /, not /api)
  expressApp.get("/", (_req: Request, res: Response) => {
    res.json({ status: "ok", timestamp: new Date().toISOString() })
  })

  // Readiness check WITH database connectivity — used by Docker healthchecks,
  // compose dependency conditions and load balancers. `/` stays a cheap
  // liveness probe that never touches the database, so a slow or briefly
  // unavailable database cannot trigger a restart loop; `/health` reports 503
  // when the database is unreachable so traffic is withheld instead.
  const appService = app.get(AppService)
  expressApp.get("/health", async (_req: Request, res: Response) => {
    try {
      const health = await appService.getHealth()
      res.status(health.database.status === "healthy" ? 200 : 503).json(health)
    } catch {
      res.status(503).json({ status: "error" })
    }
  })

  // Enforce API route namespacing
  app.setGlobalPrefix("api")

  // Enable shutdown hooks to prevent database pool leaks on SIGTERM/SIGINT
  app.enableShutdownHooks()

  // JSON body parsing for the REST controllers.
  //
  // Nest's own parser is disabled (`bodyParser: false`) and the Better Auth
  // module only parses the body for its own routes — without this the REST
  // controllers (video join/end, the payment webhook) would receive an empty
  // body. The Better Auth base path is skipped: Better Auth reads the raw
  // request stream itself.
  //
  // The raw buffer is kept on the request (`req.rawBody`) because payment
  // webhooks are signed over the exact bytes the gateway sent.
  const AUTH_BASE_PATH = "/api/auth"
  const jsonBodyParser = express.json({
    limit: "2mb",
    verify: (req, _res, buffer) => {
      ;(req as Request & { rawBody?: Buffer }).rawBody = buffer
    },
  })
  expressApp.use((req: Request, res: Response, next: NextFunction) => {
    if (
      req.path === AUTH_BASE_PATH ||
      req.path.startsWith(`${AUTH_BASE_PATH}/`)
    ) {
      next()
      return
    }
    jsonBodyParser(req, res, next)
  })
  expressApp.use(express.urlencoded({ extended: true, limit: "2mb" }))

  // Security headers (CSP, HSTS, X-Frame-Options, X-Content-Type-Options, etc.)
  // The LiveKit client SDK connects straight to the LiveKit server, so its
  // explicit origin must appear in connect-src — no wildcard schemes.
  const livekitCspOrigin = (() => {
    try {
      return new URL(process.env.LIVEKIT_URL ?? "").origin
    } catch {
      return null
    }
  })()
  app.use(
    helmet({
      hsts: {
        maxAge: 31536000,
        includeSubDomains: true,
        preload: true,
      },
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", "data:", "https:"],
          connectSrc: [
            "'self'",
            ...(livekitCspOrigin ? [livekitCspOrigin] : []),
          ],
          fontSrc: ["'self'"],
          objectSrc: ["'none'"],
          frameSrc: ["'self'"],
        },
      },
    }),
  )

  // Compress JSON responses (tRPC batches, list endpoints, audit logs).
  //
  // The API is reached through the Next.js rewrite proxy, so the browser
  // sees whatever the API sends: without this middleware every list payload
  // travels uncompressed. `compression` skips already-compressed and
  // non-text responses (image/file downloads, SSE), and honours
  // `Cache-Control: no-store` responses by not buffering them.
  app.use(
    compression({
      threshold: 1024,
      filter: (req, res) => {
        // The uploads gate streams binaries; leave those untouched.
        if (req.path.startsWith("/uploads")) return false
        return compression.filter(req, res)
      },
    }),
  )

  // Apply standardized exception formatting globally
  app.useGlobalFilters(new HttpExceptionFilter())

  // Ensure uploads directory exists
  const uploadsDir = join(process.cwd(), "uploads")
  if (!existsSync(uploadsDir)) {
    mkdirSync(uploadsDir, { recursive: true })
  }

  // In production, uploaded files live in a PRIVATE S3 bucket. Stream them
  // through the API at the same /uploads/:key path so stored URLs stay stable
  // (DB values are unchanged) and objects never get a public URL.
  //
  // ORDER MATTERS: this middleware runs BEFORE express.static so the auth gate
  // applies to every non-avatar key in ALL storage modes. A public static
  // mount first would serve on-disk medical files (LocalStorage/dev) with no
  // authentication — the LocalStorage read below handles avatars fine, and
  // express.static remains mounted as a 404 fallback for legacy flat files.
  const storageService = app.get(StorageService)
  const prismaService = app.get(PrismaService)
  app.use(
    "/uploads/:key",
    async (req: Request, res: Response, next: NextFunction) => {
      const keyParam = req.params.key
      const key = Array.isArray(keyParam) ? keyParam[0] : keyParam
      // Keys are server-generated (avatar-<userId>-<timestamp>); block traversal anyway.
      if (!key || key.includes("..") || key.includes("/")) {
        res.status(400).end()
        return
      }
      // Avatar keys are public (served on public doctor cards). Anything else
      // requires a valid authenticated session AND ownership of the document:
      // the patient of the appointment, the assigned doctor, or an admin.
      // (Keys are unguessable, but a leaked URL must not grant any signed-in
      // user read access — mirror DocumentsService.assertAppointmentAccess.)
      let sessionUser: { id: string; role?: string | null } | undefined
      if (!key.startsWith("avatar-")) {
        const authHeader = req.headers.authorization
        const session = authHeader?.startsWith("Bearer ")
          ? await auth.api.getSession({
              headers: new Headers({ authorization: authHeader }),
            })
          : req.headers.cookie
            ? await auth.api.getSession({
                headers: new Headers({ cookie: req.headers.cookie }),
              })
            : null
        if (!session?.user) {
          res.status(401).end()
          return
        }
        sessionUser = session.user

        const decision = await authorizeUploadsKey(
          prismaService,
          sessionUser,
          key,
        )
        if (!decision.allow) {
          if (decision.reason === "not-found") {
            next() // unknown key → standard 404 handling
            return
          }
          res.status(403).end()
          return
        }
      }
      try {
        const file = await storageService.read(key)
        if (!file) {
          next() // not found → standard 404 handling
          return
        }
        res.setHeader("Content-Type", file.contentType)
        res.setHeader(
          "Cache-Control",
          key.startsWith("avatar-")
            ? "public, max-age=31536000, immutable"
            : "private, no-store",
        )
        res.send(file.data)
      } catch (err) {
        next(err)
      }
    },
  )
  // Last-resort DEV-ONLY fallback for files that predate the key scheme
  // (flat files under /uploads never matched by the :key route). It serves
  // bytes without any authentication, so it must never be mounted in
  // production — private objects there are streamed through the gated
  // /uploads/:key handler above.
  if (process.env.NODE_ENV !== "production") {
    app.use("/uploads", express.static(uploadsDir))
  }

  // ── Request ID Interceptor ────────────────────────────────────────────
  // Generates unique request IDs for end-to-end tracing and logging.
  app.useGlobalInterceptors(new RequestIdInterceptor())

  // ── REST 2FA Interceptor ─────────────────────────────────────────────
  // Mirrors the tRPC RolesMiddleware rule: privileged roles (DOCTOR/ADMIN)
  // must have 2FA enabled before hitting admin/privileged-only REST routes.
  app.useGlobalInterceptors(new Require2FaInterceptor(app.get(Reflector)))

  // API timestamps remain machine-readable ISO values. PHT is a display
  // concern handled by the web/mobile clients; tRPC preserves Date values
  // through its shared transformer instead of changing the declared types.

  // Restrict CORS origins with secure credential handshakes
  const rawCorsOrigins =
    process.env.CORS_ORIGIN ?? "http://localhost:3000,http://localhost:3001"
  const allowedOrigins = rawCorsOrigins.split(",").map((o) => o.trim())

  app.enableCors({
    origin: (
      origin: string | undefined,
      callback: (err: Error | null, allow?: boolean) => void,
    ) => {
      // Allow requests with no origin (like mobile apps, curl, or internal server-to-server)
      if (!origin) {
        callback(null, true)
        return
      }
      // Check exact match
      const isAllowed = allowedOrigins.some((allowed) => origin === allowed)
      if (isAllowed) {
        callback(null, true)
      } else {
        callback(new Error(`Origin "${origin}" not allowed by CORS`))
      }
    },
    credentials: true,
    methods: "GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS",
  })
  app.useGlobalPipes(buildValidationPipe())

  // Swagger / OpenAPI docs
  if (process.env.NODE_ENV !== "production") {
    setupSwagger(app)
  }

  const server = app.getHttpServer()

  // Set up socket.io directly on the Express HTTP server
  // This bypasses setGlobalPrefix("api") which would otherwise prefix /socket.io
  const socketCorsOrigins =
    process.env.CORS_ORIGIN ?? "http://localhost:3000,http://localhost:3001"
  const socketAllowedOrigins = socketCorsOrigins.split(",").map((o) => o.trim())

  const io = new SocketIOServer(server, {
    path: "/socket.io",
    cors: {
      origin: (origin, callback) => {
        if (!origin || socketAllowedOrigins.some((o) => origin === o)) {
          callback(null, true)
        } else {
          callback(new Error("Not allowed by CORS"))
        }
      },
      credentials: true,
    },
  })

  // Cross-instance rooms and broadcasts require Redis. With no REDIS_URL the
  // adapter stays in-process, which is appropriate only for a single API node.
  await app.get(RedisService).configureSocketIo(io)

  io.on("connection", async (socket) => {
    const token = socket.handshake.auth?.token as string | undefined
    const cookie = socket.handshake.headers.cookie

    let session: { user: { id: string } } | null = null
    if (token) {
      session = await auth.api.getSession({
        headers: new Headers({ authorization: `Bearer ${token}` }),
      })
    } else if (cookie) {
      session = await auth.api.getSession({
        headers: new Headers({ cookie }),
      })
    }

    if (!session?.user?.id) {
      socket.disconnect(true)
      return
    }

    socket.data.userId = session.user.id
    socket.join(session.user.id)
    logger.log(
      `[Socket] Client connected: ${socket.id} (user: ${session.user.id})`,
    )

    socket.on("disconnect", () => {
      logger.log(`[Socket] Client disconnected: ${socket.id}`)
    })

    socket.on("join", () => {
      socket.join(session?.user.id)
    })
  })

  // Make io accessible from other modules via SocketService
  const socketService = app.get(SocketService)
  socketService.setServer(io)

  return { app, io }
}
