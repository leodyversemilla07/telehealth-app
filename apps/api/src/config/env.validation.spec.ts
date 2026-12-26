import { envSchema, validate } from "./env.validation"

const baseDev = {
  DATABASE_URL: "postgresql://u:p@localhost:5432/db",
  BETTER_AUTH_SECRET: "s".repeat(40),
  NODE_ENV: "development",
}

describe("env.validation", () => {
  it("accepts COOKIE_DOMAIN and leaves it optional", () => {
    const ok = envSchema.safeParse(baseDev)
    expect(ok.success).toBe(true)
    expect(ok.success && ok.data.COOKIE_DOMAIN).toBeUndefined()

    const withDomain = envSchema.safeParse({
      ...baseDev,
      COOKIE_DOMAIN: ".tele-health.app",
    })
    expect(withDomain.success).toBe(true)
  })

  it("treats blank optional integration values as unconfigured", () => {
    const ok = envSchema.safeParse({
      ...baseDev,
      RESEND_API_KEY: "",
      LIVEKIT_URL: "",
    })

    expect(ok.success).toBe(true)
    if (ok.success) {
      expect(ok.data.RESEND_API_KEY).toBeUndefined()
      expect(ok.data.LIVEKIT_URL).toBe("wss://localhost:7881")
    }
  })

  it("treats every blank optional variable as unconfigured (runtime envs)", () => {
    // Deployment environments and process managers pass unset optional
    // integrations as empty strings. None of them may fail validation or
    // change the behaviour of the app.
    const ok = envSchema.safeParse({
      ...baseDev,
      LIVEKIT_API_KEY: "",
      LIVEKIT_API_SECRET: "",
      NIM_API_KEY: "",
      AWS_REGION: "",
      AWS_ACCESS_KEY_ID: "",
      AWS_SECRET_ACCESS_KEY: "",
      S3_BUCKET: "",
      VAPID_PUBLIC_KEY: "",
      VAPID_PRIVATE_KEY: "",
      VAPID_SUBJECT: "",
      EMAIL_FROM: "",
      COOKIE_DOMAIN: "",
      GOOGLE_CLIENT_ID: "",
      GOOGLE_CLIENT_SECRET: "",
      GOOGLE_REDIRECT_URI: "",
      APPLE_CLIENT_ID: "",
      APPLE_CLIENT_SECRET: "",
      APPLE_REDIRECT_URI: "",
      THROTTLE_LIMIT: "",
      CANCELLATION_WINDOW_HOURS: "",
    })

    expect(ok.success).toBe(true)
    if (ok.success) {
      expect(ok.data.LIVEKIT_API_KEY).toBeUndefined()
      expect(ok.data.LIVEKIT_API_SECRET).toBeUndefined()
      expect(ok.data.NIM_API_KEY).toBeUndefined()
      expect(ok.data.S3_BUCKET).toBeUndefined()
      expect(ok.data.VAPID_SUBJECT).toBe("mailto:admin@telehealth.app")
      expect(ok.data.THROTTLE_LIMIT).toBeUndefined()
      expect(ok.data.CANCELLATION_WINDOW_HOURS).toBeUndefined()
    }
  })

  it("still rejects a blank production-required key", () => {
    expect(() =>
      validate({
        ...baseDev,
        NODE_ENV: "production",
        RESEND_API_KEY: "",
      }),
    ).toThrow(/Missing required environment variables in production/)
  })

  it("accepts Redis URLs and normalizes a blank URL", () => {
    const blank = envSchema.safeParse({ ...baseDev, REDIS_URL: "" })
    expect(blank.success).toBe(true)
    expect(blank.success && blank.data.REDIS_URL).toBeUndefined()

    const configured = envSchema.safeParse({
      ...baseDev,
      REDIS_URL: "rediss://default:secret@redis.example.com:6380",
    })
    expect(configured.success).toBe(true)
  })

  it("rejects a non-Redis REDIS_URL", () => {
    const result = envSchema.safeParse({
      ...baseDev,
      REDIS_URL: "https://redis.example.com",
    })
    expect(result.success).toBe(false)
  })

  it("accepts a fully-configured OAuth provider", () => {
    const ok = envSchema.safeParse({
      ...baseDev,
      COOKIE_DOMAIN: ".tele-health.app",
      GOOGLE_CLIENT_ID: "google-id",
      GOOGLE_CLIENT_SECRET: "google-secret",
      GOOGLE_REDIRECT_URI:
        "https://api.tele-health.app/api/auth/callback/google",
      APPLE_CLIENT_ID: "com.app",
      APPLE_CLIENT_SECRET: "apple-secret",
    })
    expect(ok.success).toBe(true)
  })

  it("rejects a provider with only a client id (coherence)", () => {
    expect(() =>
      validate({ ...baseDev, GOOGLE_CLIENT_ID: "google-id" }),
    ).toThrow(/Invalid OAuth configuration/)
  })

  it("rejects a redirect URI set without full provider credentials", () => {
    expect(() =>
      validate({
        ...baseDev,
        GOOGLE_REDIRECT_URI:
          "https://api.tele-health.app/api/auth/callback/google",
      }),
    ).toThrow(/GOOGLE_REDIRECT_URI set without full Google credentials/)
  })

  it("still enforces production-required vars", () => {
    expect(() => validate({ ...baseDev, NODE_ENV: "production" })).toThrow(
      /Missing required environment variables in production/,
    )
  })

  it("defaults to the mock payment provider with the mock refused in production", () => {
    const ok = envSchema.safeParse(baseDev)
    expect(ok.success).toBe(true)
    if (ok.success) {
      expect(ok.data.PAYMENTS_PROVIDER).toBe("mock")
      expect(ok.data.PAYMENTS_CURRENCY).toBe("PHP")
      expect(ok.data.PAYMENTS_ALLOW_MOCK).toBe("false")
    }
  })

  it("rejects PayMongo without both gateway secrets (coherence)", () => {
    expect(() =>
      validate({ ...baseDev, PAYMENTS_PROVIDER: "paymongo" }),
    ).toThrow(/PAYMENTS_PROVIDER=paymongo requires/)

    expect(() =>
      validate({
        ...baseDev,
        PAYMENTS_PROVIDER: "paymongo",
        PAYMONGO_SECRET_KEY: "sk_test",
      }),
    ).toThrow(/PAYMONGO_WEBHOOK_SECRET/)
  })

  it("accepts a fully-configured PayMongo setup", () => {
    const ok = envSchema.safeParse({
      ...baseDev,
      PAYMENTS_PROVIDER: "paymongo",
      PAYMONGO_SECRET_KEY: "sk_test",
      PAYMONGO_WEBHOOK_SECRET: "whsec_test",
    })
    expect(ok.success).toBe(true)
  })

  it("rejects PAYMENTS_ALLOW_MOCK for a real gateway (coherence)", () => {
    expect(() =>
      validate({
        ...baseDev,
        PAYMENTS_PROVIDER: "paymongo",
        PAYMONGO_SECRET_KEY: "sk_test",
        PAYMONGO_WEBHOOK_SECRET: "whsec_test",
        PAYMENTS_ALLOW_MOCK: "true",
      }),
    ).toThrow(/PAYMENTS_ALLOW_MOCK=true only applies to a test-mode provider/)
  })

  it("rejects an unknown payment provider", () => {
    expect(() =>
      validate({ ...baseDev, PAYMENTS_PROVIDER: "not-a-gateway" }),
    ).toThrow(/unknown PAYMENTS_PROVIDER/)
  })

  it("requires the credentials of the selected provider", () => {
    expect(() => validate({ ...baseDev, PAYMENTS_PROVIDER: "stripe" })).toThrow(
      /PAYMENTS_PROVIDER=stripe requires STRIPE_SECRET_KEY/,
    )

    expect(() =>
      validate({
        ...baseDev,
        PAYMENTS_PROVIDER: "stripe",
        STRIPE_SECRET_KEY: "sk_test",
        STRIPE_WEBHOOK_SECRET: "whsec_test",
      }),
    ).not.toThrow()
  })

  it("allows the mock provider in production only when explicitly enabled", () => {
    const ok = envSchema.safeParse({
      ...baseDev,
      NODE_ENV: "production",
      RESEND_API_KEY: "re_test",
      PAYMENTS_ALLOW_MOCK: "true",
    })
    expect(ok.success).toBe(true)
  })

  it("keeps the AI features optional", () => {
    const ok = envSchema.safeParse({ ...baseDev })
    expect(ok.success).toBe(true)
    expect(ok.success && ok.data.AI_PROVIDER).toBeUndefined()
  })

  it("rejects an unknown AI provider", () => {
    expect(() =>
      validate({ ...baseDev, AI_PROVIDER: "not-a-provider" }),
    ).toThrow(/unknown AI_PROVIDER/)
  })

  it("requires the credentials of the selected AI provider", () => {
    expect(() =>
      validate({ ...baseDev, AI_PROVIDER: "openai-compatible" }),
    ).toThrow(/AI_PROVIDER=openai-compatible requires AI_API_KEY, AI_MODEL/)

    expect(() =>
      validate({
        ...baseDev,
        AI_PROVIDER: "openai-compatible",
        AI_API_KEY: "key",
        AI_MODEL: "model-a",
      }),
    ).not.toThrow()
  })

  it("accepts a legacy NVIDIA-only deployment", () => {
    expect(() => validate({ ...baseDev, NIM_API_KEY: "legacy" })).not.toThrow()
  })

  it("rejects AI_ALLOW_MOCK for a real provider", () => {
    expect(() =>
      validate({
        ...baseDev,
        AI_PROVIDER: "openai-compatible",
        AI_API_KEY: "key",
        AI_MODEL: "model-a",
        AI_ALLOW_MOCK: "true",
      }),
    ).toThrow(/AI_ALLOW_MOCK=true only applies to the mock model/)
  })

  it("disables 2FA only when AUTH_DISABLE_2FA=true (default: enforced)", () => {
    const ok = envSchema.safeParse(baseDev)
    expect(ok.success && ok.data.AUTH_DISABLE_2FA).toBe("false")

    expect(() =>
      validate({
        ...baseDev,
        AUTH_DISABLE_2FA: "true",
        NEXT_PUBLIC_AUTH_DISABLE_2FA: "true",
      }),
    ).not.toThrow()
  })

  it("refuses AUTH_DISABLE_2FA in production", () => {
    expect(() =>
      validate({
        ...baseDev,
        NODE_ENV: "production",
        RESEND_API_KEY: "re_test",
        AUTH_DISABLE_2FA: "true",
        NEXT_PUBLIC_AUTH_DISABLE_2FA: "true",
      }),
    ).toThrow(/must not be enabled in production/)

    // The web-only twin is refused too — it is inlined into the browser
    // bundle, so it must never reach a production build either.
    expect(() =>
      validate({
        ...baseDev,
        NODE_ENV: "production",
        RESEND_API_KEY: "re_test",
        NEXT_PUBLIC_AUTH_DISABLE_2FA: "true",
      }),
    ).toThrow(/must not be enabled in production/)
  })

  it("requires the API and web 2FA flags to be set together", () => {
    expect(() => validate({ ...baseDev, AUTH_DISABLE_2FA: "true" })).toThrow(
      /must be set together/,
    )
    expect(() =>
      validate({ ...baseDev, NEXT_PUBLIC_AUTH_DISABLE_2FA: "true" }),
    ).toThrow(/must be set together/)
  })
})
