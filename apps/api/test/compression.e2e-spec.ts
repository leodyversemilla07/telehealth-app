import { request as httpRequest, type IncomingHttpHeaders } from "node:http"
import { afterAll, beforeAll, describe, expect, it } from "@jest/globals"
import type { INestApplication } from "@nestjs/common"

/**
 * Response-compression e2e.
 *
 * The API is reached through the Next.js rewrite proxy, so the browser gets
 * whatever the API sends. Without compression every list payload travels
 * uncompressed (19 KB for a 40-doctor page became 2.4 KB with Brotli).
 *
 * The assertions use raw HTTP instead of supertest because superagent
 * transparently unzips the response and drops the content-encoding header.
 */

const fallback = (key: string, value: string) => {
  if (!process.env[key]) {
    process.env[key] = value
  }
}

fallback(
  "DATABASE_URL",
  "postgresql://postgres:postgres@localhost:5432/telehealth_test?schema=public",
)
fallback("BETTER_AUTH_SECRET", "test-secret-0123456789abcdef0123456789abcdef")
fallback("BETTER_AUTH_URL", "http://localhost:3001")
fallback("API_URL", "http://localhost:3001")

type RawResponse = {
  status: number
  headers: IncomingHttpHeaders
  body: Buffer
}

describe("API (e2e) — response compression", () => {
  let app: INestApplication
  let port: number

  const fetchRaw = (
    path: string,
    acceptEncoding: string,
  ): Promise<RawResponse> =>
    new Promise((resolve, reject) => {
      const req = httpRequest(
        {
          host: "127.0.0.1",
          port,
          path,
          headers: { "accept-encoding": acceptEncoding },
        },
        (res) => {
          const chunks: Buffer[] = []
          res.on("data", (chunk: Buffer) => chunks.push(chunk))
          res.on("end", () => {
            resolve({
              status: res.statusCode ?? 0,
              headers: res.headers,
              body: Buffer.concat(chunks),
            })
          })
        },
      )
      req.on("error", reject)
      req.end()
    })

  beforeAll(async () => {
    const { createApp } = await import("../src/create-app")
    const created = await createApp()
    app = created.app

    // A deterministic payload above the 1 KB compression threshold.
    const expressApp = app.getHttpAdapter().getInstance()
    expressApp.get(
      "/__test__/payload",
      (_req: unknown, res: { json: (v: unknown) => void }) => {
        res.json({
          items: Array.from({ length: 200 }, (_, index) => ({
            id: `doctor-${index}`,
            name: `Dr. Test ${index}`,
            bio: "Experienced general practitioner with over ten years of practice.",
          })),
        })
      },
    )
    expressApp.get(
      "/__test__/small",
      (_req: unknown, res: { json: (v: unknown) => void }) => {
        res.json({ ok: true })
      },
    )

    await app.listen(0)
    const address = app.getHttpServer().address()
    port = typeof address === "object" && address ? address.port : 0
  })

  afterAll(async () => {
    await app.close()
  })

  it("compresses large JSON responses when the client accepts gzip", async () => {
    const response = await fetchRaw("/__test__/payload", "gzip")

    expect(response.status).toBe(200)
    expect(response.headers["content-encoding"]).toBe("gzip")
    // The compressed body is smaller than the payload it encodes.
    expect(response.body.length).toBeLessThan(10_000)
  })

  it("serves the same payload uncompressed when the client does not accept it", async () => {
    const response = await fetchRaw("/__test__/payload", "identity")

    expect(response.status).toBe(200)
    expect(response.headers["content-encoding"]).toBeUndefined()
    expect(response.body.length).toBeGreaterThan(10_000)
  })

  it("leaves small responses uncompressed (below the 1 KB threshold)", async () => {
    const response = await fetchRaw("/__test__/small", "gzip")

    expect(response.status).toBe(200)
    expect(response.headers["content-encoding"]).toBeUndefined()
  })
})
