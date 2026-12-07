import { Logger } from "@nestjs/common"
import { z } from "zod"
import {
  envForProvider,
  getLlmProviderDefinition,
  listLlmProviderIds,
  requiredEnvForProvider as requiredEnvForLlmProvider,
  resolveConfiguredProviderId,
} from "../ai/llm-providers"
import {
  getPaymentProviderDefinition,
  listPaymentProviderIds,
  requiredEnvForProvider,
} from "../payments/payment-providers"

const logger = new Logger("Config")

/**
 * Container runtimes (Docker, Kubernetes, systemd) commonly pass optional
 * integrations as empty strings instead of omitting them. Treat an empty
 * (or whitespace-only) string as "not configured" so the schema behaves the
 * same for unset and empty values — otherwise a blank `LIVEKIT_API_KEY`
 * fails validation and the API refuses to boot.
 */
const emptyToUndefined = (value: unknown) =>
  typeof value === "string" && value.trim() === "" ? undefined : value

/** Optional string that treats a blank value as unset. */
const optionalString = (message?: string) =>
  z.preprocess(
    emptyToUndefined,
    message ? z.string().min(1, message).optional() : z.string().optional(),
  )

/** Optional URL that treats a blank value as unset. */
const optionalUrl = (message: string) =>
  z.preprocess(emptyToUndefined, z.string().url(message).optional())

/** Optional positive integer that treats a blank value as unset. */
const optionalPositiveInt = () =>
  z.preprocess(emptyToUndefined, z.coerce.number().int().positive().optional())

export const envSchema = z.object({
  // ── Database ──────────────────────────────────────────────────────────────
  DATABASE_URL: z
    .string({
      error: "DATABASE_URL is required",
    })
    .min(1, "DATABASE_URL must not be empty"),

  // ── Server ────────────────────────────────────────────────────────────────
  PORT: z.coerce.number().min(1).max(65535).default(3001),
  NODE_ENV: z
    .enum(["development", "production", "test"])
    .default("development"),

  // ── Raw overrides (read directly via process.env, validated here for
  //    fail-fast on bad values; the consumers apply their own defaults) ──────
  THROTTLE_LIMIT: optionalPositiveInt().describe(
    "optional override; throttler.config.ts defaults to 30",
  ),
  REDIS_URL: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z
      .string()
      .url("REDIS_URL must be a valid URL")
      .refine(
        (value) =>
          value.startsWith("redis://") || value.startsWith("rediss://"),
        "REDIS_URL must use redis:// or rediss://",
      )
      .optional(),
  ),
  CANCELLATION_WINDOW_HOURS: optionalPositiveInt().describe(
    "optional override; appointments.service.ts defaults to 24",
  ),

  // ── Better Auth ───────────────────────────────────────────────────────────
  BETTER_AUTH_SECRET: z
    .string({
      error: "BETTER_AUTH_SECRET is required",
    })
    .min(32, "BETTER_AUTH_SECRET must be at least 32 characters"),
  BETTER_AUTH_URL: z.string().optional().default("http://localhost:3001"),

  // ── Session cookie domain (production, cross-subdomain) ───────────────────
  COOKIE_DOMAIN: optionalString().describe(
    "session cookie domain in production (e.g. .tele-health.app)",
  ),

  // ── Social / OAuth login (optional; each provider only enabled when both
  //    credentials are present — see coherence check in validate()) ──────────
  GOOGLE_CLIENT_ID: optionalString(),
  GOOGLE_CLIENT_SECRET: optionalString(),
  GOOGLE_REDIRECT_URI: optionalUrl("GOOGLE_REDIRECT_URI must be a valid URL"),
  APPLE_CLIENT_ID: optionalString(),
  APPLE_CLIENT_SECRET: optionalString(),
  APPLE_REDIRECT_URI: optionalUrl("APPLE_REDIRECT_URI must be a valid URL"),

  // ── CORS ──────────────────────────────────────────────────────────────────
  CORS_ORIGIN: z
    .string()
    .optional()
    .default("http://localhost:3000,http://localhost:3001"),

  // ── Object Storage (S3-compatible, optional) ───────────────────────────────
  AWS_REGION: optionalString(),
  AWS_ACCESS_KEY_ID: optionalString(),
  AWS_SECRET_ACCESS_KEY: optionalString(),
  S3_BUCKET: optionalString(),

  // ── Email (Resend SDK — required in production) ──────────────────────────
  RESEND_API_KEY: z.preprocess(
    emptyToUndefined,
    z
      .string()
      .min(
        1,
        "RESEND_API_KEY is required for password resets and email verification",
      )
      .optional(),
  ),
  EMAIL_FROM: optionalString(),

  // ── LiveKit (optional; video endpoints return 403 when absent) ─────────────
  LIVEKIT_URL: z.preprocess(
    emptyToUndefined,
    z
      .string()
      .url("LIVEKIT_URL must be a valid URL")
      .optional()
      .default("wss://localhost:7881"),
  ),
  LIVEKIT_API_KEY: optionalString(
    "LIVEKIT_API_KEY is required for video consultations",
  ),
  LIVEKIT_API_SECRET: optionalString(
    "LIVEKIT_API_SECRET is required for video consultations",
  ),

  // ── Payments (optional; the local test provider is used when unconfigured) ─
  // The provider id is validated against the provider registry, so adding a
  // gateway does not mean touching this schema.
  PAYMENTS_PROVIDER: z
    .string()
    .default("mock")
    .describe(
      `payment gateway: ${listPaymentProviderIds().join(", ")} (mock = local test checkout)`,
    ),
  PAYMENTS_CURRENCY: z.string().min(3).max(3).default("PHP"),
  PAYMENTS_ALLOW_MOCK: z
    .enum(["true", "false"])
    .default("false")
    .describe(
      "allow the local test payment provider in production; only for demos",
    ),
  PAYMONGO_SECRET_KEY: optionalString(
    "PAYMONGO_SECRET_KEY is required when PAYMENTS_PROVIDER=paymongo",
  ),
  PAYMONGO_WEBHOOK_SECRET: optionalString(
    "PAYMONGO_WEBHOOK_SECRET is required to verify PayMongo webhooks",
  ),
  STRIPE_SECRET_KEY: optionalString(
    "STRIPE_SECRET_KEY is required when PAYMENTS_PROVIDER=stripe",
  ),
  STRIPE_WEBHOOK_SECRET: optionalString(
    "STRIPE_WEBHOOK_SECRET is required to verify Stripe webhooks",
  ),

  // ── Web app origin (used for payment return URLs) ────────────────────────
  WEB_APP_URL: optionalUrl("WEB_APP_URL must be a valid URL").default(
    "http://localhost:3000",
  ),

  // ── AI Recommendations (optional; the AI endpoints answer 503 when off) ──
  // The model provider is configuration, not code: any endpoint that speaks
  // the OpenAI chat API works (NVIDIA NIM, OpenAI, Azure OpenAI,
  // OpenRouter, Groq, DeepSeek, Mistral, vLLM, Ollama, LiteLLM, …), plus
  // Anthropic's Messages API.
  AI_PROVIDER: optionalString().describe(
    `model provider: ${listLlmProviderIds().join(", ")} (omit to switch the AI features off)`,
  ),
  AI_BASE_URL: optionalUrl(
    "AI_BASE_URL must be a valid URL (the OpenAI-compatible base URL, ending in /v1)",
  ),
  AI_API_KEY: optionalString(
    "AI_API_KEY is required when AI_PROVIDER is configured",
  ),
  AI_MODEL: optionalString(
    "AI_MODEL is required when AI_PROVIDER is configured",
  ),
  AI_FALLBACK_MODELS: optionalString().describe(
    "comma-separated model ids to try when the primary model fails",
  ),
  AI_FALLBACK_PROVIDERS: optionalString().describe(
    "comma-separated provider ids to try when the active provider fails",
  ),
  AI_ALLOWED_REGIONS: optionalString().describe(
    "comma-separated ISO country codes; the deployment refuses to start when the provider processes data outside them",
  ),
  AI_PROVIDER_RESIDENCY: optionalString().describe(
    "comma-separated ISO country codes where the configured endpoint runs (for self-hosted models)",
  ),
  AI_REQUIRE_PHI_ELIGIBLE: z
    .enum(["true", "false"])
    .default("false")
    .describe(
      "refuse to start unless the provider can sign an agreement covering health data",
    ),
  AI_STRUCTURED_OUTPUT: optionalString().describe(
    "how the provider constrains JSON: json_schema, json_object or prompt_only",
  ),
  AI_PROVIDER_PHI_ELIGIBLE: z
    .enum(["true", "false"])
    .optional()
    .describe(
      "declare that the configured provider is eligible for health data",
    ),
  AI_PROVIDER_ZERO_RETENTION: z
    .enum(["true", "false"])
    .optional()
    .describe(
      "declare that the configured provider offers zero data retention",
    ),
  AI_ALLOW_MOCK: z
    .enum(["true", "false"])
    .default("false")
    .describe("allow the local test model in production; only for demos"),
  AI_TIMEOUT_MS: optionalPositiveInt(),
  AI_EXTRA_HEADERS: optionalString().describe(
    "extra request headers, one 'Name: value' per line (e.g. an Azure OpenAI api-version)",
  ),
  // Legacy: a deployment that still carries only this key keeps working —
  // it is treated as an OpenAI-compatible endpoint pointing at NVIDIA NIM.
  NIM_API_KEY: optionalString(),

  // ── Web Push (VAPID) ─────────────────────────────────────────────────────
  // Generate once: node -e "const wp=require('web-push');const k=wp.generateVAPIDKeys();console.log(JSON.stringify(k))"
  VAPID_PUBLIC_KEY: optionalString(),
  VAPID_PRIVATE_KEY: optionalString(),
  VAPID_SUBJECT: z.preprocess(
    emptyToUndefined,
    z.string().optional().default("mailto:admin@telehealth.app"),
  ),

  // ── Session ──────────────────────────────────────────────────────────────
  SESSION_EXPIRY_SECONDS: z.coerce
    .number()
    .min(300)
    .max(2592000)
    .default(604800),

  // ── Data Retention (optional; defaults below) ──────────────────────────────
  RETENTION_NOTIFICATIONS_DAYS: z.coerce.number().min(1).default(90),
  RETENTION_SECURITY_ALERTS_DAYS: z.coerce.number().min(1).default(730),
  RETENTION_AUDIT_LOGS_DAYS: z.coerce.number().min(1).default(2555),

  // ── Local development: skip 2FA (never in production) ──────────────────────
  // Escape hatch so local sign-in has no TOTP challenge: the seed creates
  // privileged accounts without 2FA and the enforcement points (tRPC
  // RolesMiddleware, Require2FaInterceptor, admin/doctor web layouts, the
  // Playwright helper) read the same flag. validate() refuses it in production
  // and refuses a pair where only one of the two names is set — the layouts
  // are client components, so they need the NEXT_PUBLIC_ twin.
  AUTH_DISABLE_2FA: z
    .enum(["true", "false"])
    .default("false")
    .describe(
      "skip 2FA seeding and enforcement for local development only; refused in production",
    ),
})

export type Env = z.infer<typeof envSchema>

export function validate(config: Record<string, unknown>) {
  const result = envSchema.safeParse(config)
  if (!result.success) {
    logger.error("Invalid API Environment Configuration:")
    logger.error(JSON.stringify(result.error.format(), null, 2))
    throw new Error("Invalid API Environment Configuration")
  }

  const env = result.data

  // Enforce production-required vars
  if (env.NODE_ENV === "production") {
    const missing: string[] = []
    if (!env.RESEND_API_KEY) missing.push("RESEND_API_KEY")
    if (missing.length > 0) {
      throw new Error(
        `Missing required environment variables in production: ${missing.join(", ")}`,
      )
    }
  }

  // 2FA escape hatch: production must never run without the second factor.
  // The API gates read AUTH_DISABLE_2FA, while the admin/doctor web layouts
  // are client components and read NEXT_PUBLIC_AUTH_DISABLE_2FA — a half-set
  // pair would leave local dev half-broken (sign-in skips the challenge but
  // the layout bounces to setup, or the API keeps 403-ing privileged routes),
  // so fail fast on a mismatch instead.
  const twoFactorDisabled = env.AUTH_DISABLE_2FA === "true"
  const twoFactorDisabledClient = config.NEXT_PUBLIC_AUTH_DISABLE_2FA === "true"
  if (
    env.NODE_ENV === "production" &&
    (twoFactorDisabled || twoFactorDisabledClient)
  ) {
    throw new Error(
      "AUTH_DISABLE_2FA / NEXT_PUBLIC_AUTH_DISABLE_2FA must not be enabled in production",
    )
  }
  if (twoFactorDisabled !== twoFactorDisabledClient) {
    throw new Error(
      'AUTH_DISABLE_2FA and NEXT_PUBLIC_AUTH_DISABLE_2FA must be set together (both "true" or both unset)',
    )
  }

  // Payments coherence: a partially-configured gateway is silently ignored by
  // the payments module, so fail fast instead of shipping a provider that
  // never activates. The rules live with the providers themselves.
  const providerId = env.PAYMENTS_PROVIDER.toLowerCase()
  const providerDefinition = getPaymentProviderDefinition(providerId)
  if (!providerDefinition) {
    throw new Error(
      `Invalid payments configuration: unknown PAYMENTS_PROVIDER "${env.PAYMENTS_PROVIDER}" — available: ${listPaymentProviderIds().join(", ")}`,
    )
  }

  const missingPayments = requiredEnvForProvider(providerId).filter(
    (key) => !env[key as keyof typeof env],
  )
  if (missingPayments.length > 0) {
    throw new Error(
      `Invalid payments configuration: PAYMENTS_PROVIDER=${providerId} requires ${missingPayments.join(", ")}`,
    )
  }

  if (
    env.PAYMENTS_ALLOW_MOCK === "true" &&
    providerDefinition.capabilities.testMode === false
  ) {
    throw new Error(
      `Invalid payments configuration: PAYMENTS_ALLOW_MOCK=true only applies to a test-mode provider (PAYMENTS_PROVIDER=${providerId} is a real gateway)`,
    )
  }

  // AI coherence: the model provider is optional (the AI features answer
  // "not configured" when it is absent), but a half-configured provider must
  // not be silently ignored — that would leave the features answering 503
  // in production with no hint why.
  const llmProviderId = resolveConfiguredProviderId(
    env as unknown as NodeJS.ProcessEnv,
  )
  if (llmProviderId) {
    const llmDefinition = getLlmProviderDefinition(llmProviderId)
    if (!llmDefinition) {
      throw new Error(
        `Invalid AI configuration: unknown AI_PROVIDER "${llmProviderId}" — available: ${listLlmProviderIds().join(", ")}`,
      )
    }

    // The legacy NVIDIA settings are mapped onto the generic variables
    // first, so a deployment that only carries NIM_API_KEY still validates.
    const llmEnv = envForProvider(
      llmProviderId,
      env as unknown as NodeJS.ProcessEnv,
    )
    const missingLlm = requiredEnvForLlmProvider(llmProviderId).filter(
      (key) => !llmEnv[key],
    )
    if (missingLlm.length > 0) {
      throw new Error(
        `Invalid AI configuration: AI_PROVIDER=${llmProviderId} requires ${missingLlm.join(", ")}`,
      )
    }

    if (env.AI_ALLOW_MOCK === "true" && llmProviderId !== "mock") {
      throw new Error(
        `Invalid AI configuration: AI_ALLOW_MOCK=true only applies to the mock model (AI_PROVIDER=${llmProviderId} is a real provider)`,
      )
    }
  }

  // OAuth coherence: a partially-configured provider is silently ignored by
  // the auth config (both keys must be present), so fail fast on a bad setup
  // rather than shipping a provider that never activates.
  const brokenOAuth: string[] = []
  if (!!env.GOOGLE_CLIENT_ID !== !!env.GOOGLE_CLIENT_SECRET) {
    brokenOAuth.push("GOOGLE_CLIENT_ID/SECRET must be set together")
  }
  if (!!env.APPLE_CLIENT_ID !== !!env.APPLE_CLIENT_SECRET) {
    brokenOAuth.push("APPLE_CLIENT_ID/SECRET must be set together")
  }
  if (
    env.GOOGLE_REDIRECT_URI &&
    (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET)
  ) {
    brokenOAuth.push("GOOGLE_REDIRECT_URI set without full Google credentials")
  }
  if (
    env.APPLE_REDIRECT_URI &&
    (!env.APPLE_CLIENT_ID || !env.APPLE_CLIENT_SECRET)
  ) {
    brokenOAuth.push("APPLE_REDIRECT_URI set without full Apple credentials")
  }
  if (brokenOAuth.length > 0) {
    throw new Error(`Invalid OAuth configuration: ${brokenOAuth.join("; ")}`)
  }

  return env
}
