import { createHmac } from "node:crypto"
import { request as httpRequest, type IncomingHttpHeaders } from "node:http"
import { afterAll, beforeAll, describe, expect, it } from "@jest/globals"
import type { INestApplication } from "@nestjs/common"

/**
 * Payment-webhook e2e.
 *
 * The webhook endpoint is the only way a payment becomes PAID in a real
 * deployment, so it must (a) reject unsigned payloads and (b) accept a
 * correctly signed one. The PayMongo provider is wired here (instead of the
 * mock) so the signature verification is exercised end to end.
 */

const WEBHOOK_SECRET = "whsec-e2e-secret"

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
process.env.PAYMENTS_PROVIDER = "paymongo"
process.env.PAYMONGO_SECRET_KEY = "sk_test_e2e"
process.env.PAYMONGO_WEBHOOK_SECRET = WEBHOOK_SECRET

type RawResponse = {
  status: number
  headers: IncomingHttpHeaders
  body: Buffer
}

describe("API (e2e) — payment webhook", () => {
  let app: INestApplication
  let port: number

  const post = (
    path: string,
    body: string,
    headers: Record<string, string> = {},
  ): Promise<RawResponse> =>
    new Promise((resolve, reject) => {
      const req = httpRequest(
        {
          host: "127.0.0.1",
          port,
          path,
          method: "POST",
          headers: {
            "content-type": "application/json",
            "content-length": Buffer.byteLength(body),
            ...headers,
          },
        },
        (res) => {
          const chunks: Buffer[] = []
          res.on("data", (chunk: Buffer) => chunks.push(chunk))
          res.on("end", () =>
            resolve({
              status: res.statusCode ?? 0,
              headers: res.headers,
              body: Buffer.concat(chunks),
            }),
          )
        },
      )
      req.on("error", reject)
      req.end(body)
    })

  beforeAll(async () => {
    const { createApp } = await import("../src/create-app")
    const created = await createApp()
    app = created.app
    await app.listen(0)
    const address = app.getHttpServer().address()
    port = typeof address === "object" && address ? address.port : 0
  })

  afterAll(async () => {
    await app?.close()
  })

  it("rejects a webhook without a signature", async () => {
    const body = JSON.stringify({
      data: {
        type: "checkout_session.payment.paid",
        attributes: { metadata: { reference: "pay_unknown" } },
      },
    })

    const response = await post("/api/payments/webhook", body)
    expect(response.status).toBe(400)
    expect(response.body.toString()).toMatch(/signature is missing/i)
  })

  it("rejects a webhook with an invalid signature", async () => {
    const body = JSON.stringify({
      data: {
        type: "checkout_session.payment.paid",
        attributes: { metadata: { reference: "pay_unknown" } },
      },
    })

    const response = await post("/api/payments/webhook", body, {
      "x-pm-signature": "invalid-signature",
    })
    expect(response.status).toBe(400)
    expect(response.body.toString()).toMatch(/signature is invalid/i)
  })

  it("accepts a correctly signed webhook and reports the applied events", async () => {
    const body = JSON.stringify({
      data: {
        id: "evt_1",
        type: "checkout_session.payment.paid",
        attributes: {
          data: {
            id: "chk_1",
            attributes: { metadata: { reference: "pay_e2e_reference" } },
          },
        },
      },
    })
    const signature = createHmac("sha256", WEBHOOK_SECRET)
      .update(body, "utf8")
      .digest("base64")

    const response = await post("/api/payments/webhook", body, {
      "x-pm-signature": signature,
    })

    expect(response.status).toBe(200)
    const payload = JSON.parse(response.body.toString())
    expect(payload.received).toBe(1)
    // The reference does not exist in the database — the event is ignored, but
    // the webhook itself was accepted (the gateway must not retry forever).
    expect(payload.results[0]).toMatchObject({
      reference: "pay_e2e_reference",
      applied: false,
    })
  })
})
