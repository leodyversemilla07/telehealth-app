import { Test } from "@nestjs/testing"
import { LlmModule } from "./llm.module"

/**
 * The boot guards.
 *
 * The AI layer is the one part of the app that sends patient data to a
 * third party, so the deployment must be able to refuse a provider it does
 * not want — and it must do that at boot, not at the first consultation.
 */
describe("the LLM module guards", () => {
  const originalEnv = { ...process.env }

  afterEach(() => {
    process.env = { ...originalEnv }
  })

  async function boot(env: Record<string, string | undefined>) {
    for (const [key, value] of Object.entries(env)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
    return Test.createTestingModule({ imports: [LlmModule] }).compile()
  }

  const base = {
    AI_PROVIDER: "openai-compatible",
    AI_API_KEY: "key",
    AI_MODEL: "model-a",
    AI_BASE_URL: "https://example.test/v1",
    NODE_ENV: "development",
  }

  it("boots with a configured provider", async () => {
    await expect(boot(base)).resolves.toBeDefined()
  })

  it("boots without any provider (the AI features stay switched off)", async () => {
    await expect(
      boot({
        AI_PROVIDER: undefined,
        AI_API_KEY: undefined,
        AI_MODEL: undefined,
      }),
    ).resolves.toBeDefined()
  })

  it("refuses an unknown provider", async () => {
    await expect(
      boot({ ...base, AI_PROVIDER: "not-a-provider" }),
    ).rejects.toThrow(/Unknown AI_PROVIDER/)
  })

  it("refuses a provider whose credentials are missing", async () => {
    await expect(boot({ ...base, AI_API_KEY: undefined })).rejects.toThrow(
      /requires AI_API_KEY/,
    )
  })

  it("refuses a provider that processes data outside the allowed regions", async () => {
    await expect(
      boot({ ...base, AI_ALLOWED_REGIONS: "PH,SG" }),
    ).rejects.toThrow(/outside AI_ALLOWED_REGIONS/)
  })

  it("accepts a provider inside the allowed regions", async () => {
    await expect(
      boot({ ...base, AI_ALLOWED_REGIONS: "US,PH" }),
    ).resolves.toBeDefined()
  })

  it("accepts a self-hosted provider that declares its own country", async () => {
    await expect(
      boot({
        ...base,
        AI_ALLOWED_REGIONS: "PH",
        AI_PROVIDER_RESIDENCY: "PH",
      }),
    ).resolves.toBeDefined()
  })

  it("refuses a provider that cannot sign an agreement covering health data", async () => {
    await expect(
      boot({ ...base, AI_REQUIRE_PHI_ELIGIBLE: "true" }),
    ).rejects.toThrow(/cannot sign an agreement covering health data/)
  })

  it("accepts a health-data eligible provider", async () => {
    await expect(
      boot({
        ...base,
        AI_PROVIDER: "anthropic",
        AI_REQUIRE_PHI_ELIGIBLE: "true",
      }),
    ).resolves.toBeDefined()
  })

  it("refuses the local mock model in production", async () => {
    await expect(
      boot({
        AI_PROVIDER: "mock",
        NODE_ENV: "production",
        AI_ALLOW_MOCK: "false",
      }),
    ).rejects.toThrow(/not allowed in production/)
  })

  it("allows the local mock model in production when it is opted into", async () => {
    await expect(
      boot({
        AI_PROVIDER: "mock",
        NODE_ENV: "production",
        AI_ALLOW_MOCK: "true",
      }),
    ).resolves.toBeDefined()
  })
})
