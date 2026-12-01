import { Test, type TestingModule } from "@nestjs/testing"
import { LlmProvidersService } from "./llm.service"
import type { LlmProvider } from "./llm-provider"

const CAPABILITIES = {
  structuredOutput: "json_schema" as const,
  dataResidency: ["US"],
  phiEligible: false,
  zeroDataRetention: false,
  selfHosted: false,
}

function fakeProvider(name: string): LlmProvider {
  return {
    name,
    capabilities: CAPABILITIES,
    complete: jest.fn(),
  }
}

describe("LlmProvidersService", () => {
  let service: LlmProvidersService

  async function build(
    active: LlmProvider | null,
    activeId: string | null,
    fallbackIds: string[] = [],
  ) {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        LlmProvidersService,
        { provide: "LLM_ACTIVE_PROVIDER", useValue: active },
        { provide: "LLM_ACTIVE_PROVIDER_ID", useValue: activeId },
        { provide: "LLM_FALLBACK_PROVIDER_IDS", useValue: fallbackIds },
      ],
    }).compile()

    service = module.get<LlmProvidersService>(LlmProvidersService)
    return service
  }

  it("exposes the active provider", async () => {
    const provider = fakeProvider("primary")
    await build(provider, "primary")

    expect(service.active).toBe(provider)
    expect(service.activeProviderId).toBe("primary")
  })

  it("has no active provider when the AI features are switched off", async () => {
    await build(null, null)

    expect(service.active).toBeNull()
    expect(service.activeProviderId).toBeNull()
  })

  it("returns the active provider when it is resolved by id", async () => {
    const provider = fakeProvider("openai-compatible")
    await build(provider, "openai-compatible")

    expect(service.resolve("openai-compatible")).toBe(provider)
    expect(service.resolve("OPENAI-COMPATIBLE")).toBe(provider)
  })

  it("fails loudly when an unknown provider is resolved", async () => {
    await build(null, null)

    expect(() => service.resolve("not-a-provider")).toThrow(
      /Unknown AI provider/,
    )
  })

  it("lists the fallback providers in the configured order", async () => {
    await build(null, null, ["anthropic", "openai-compatible"])

    expect(service.fallbackIds()).toEqual(["anthropic", "openai-compatible"])
  })

  it("describes every known provider and marks the active one", async () => {
    const provider = fakeProvider("openai-compatible")
    await build(provider, "openai-compatible")

    const described = service.describe()
    expect(described.length).toBeGreaterThan(1)
    expect(described.find((p) => p.id === "openai-compatible")?.active).toBe(
      true,
    )
    expect(described.find((p) => p.id === "anthropic")?.active).toBe(false)
    expect(
      described.find((p) => p.id === "anthropic")?.capabilities.phiEligible,
    ).toBe(true)
  })
})
