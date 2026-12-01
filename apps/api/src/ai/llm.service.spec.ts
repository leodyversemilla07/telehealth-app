import { ServiceUnavailableException } from "@nestjs/common"
import { Test, type TestingModule } from "@nestjs/testing"
import { z } from "zod"
import { LlmProvidersService, LlmService } from "./llm.service"
import type {
  LlmCapabilities,
  LlmCompletion,
  LlmCompletionRequest,
  LlmProvider,
} from "./llm-provider"
import { LlmProviderError } from "./llm-provider"

const CAPABILITIES: LlmCapabilities = {
  structuredOutput: "json_schema",
  dataResidency: ["US"],
  phiEligible: false,
  zeroDataRetention: false,
  selfHosted: false,
}

const schema = z.object({
  severity: z.enum(["low", "moderate", "high", "urgent"]),
  specialties: z.array(z.string()).default([]),
})

class FakeProvider implements LlmProvider {
  readonly capabilities = CAPABILITIES
  readonly requests: LlmCompletionRequest[] = []

  constructor(
    readonly name: string,
    private readonly answer: (request: LlmCompletionRequest) => LlmCompletion,
  ) {}

  async complete(request: LlmCompletionRequest): Promise<LlmCompletion> {
    this.requests.push(request)
    return this.answer(request)
  }
}

function answerWith(
  payload: unknown,
): (r: LlmCompletionRequest) => LlmCompletion {
  return () => ({
    model: "fake-model",
    text: JSON.stringify(payload),
    json: payload,
    structuredOutput: "json_schema",
  })
}

describe("LlmService", () => {
  let service: LlmService
  let _providers: LlmProvidersService

  async function build(
    active: LlmProvider | null,
    fallbackIds: string[] = [],
    resolve?: (id: string) => LlmProvider,
  ) {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        LlmService,
        {
          provide: LlmProvidersService,
          useValue: {
            active: active ?? undefined,
            activeProviderId: active?.name ?? null,
            fallbackIds: () => fallbackIds,
            resolve:
              resolve ??
              ((id: string) => {
                throw new Error(`Unknown provider ${id}`)
              }),
            describe: () => [],
          },
        },
      ],
    }).compile()

    service = module.get<LlmService>(LlmService)
    _providers = module.get(LlmProvidersService)
    return service
  }

  it("answers with the JSON the provider returned", async () => {
    const provider = new FakeProvider(
      "primary",
      answerWith({
        severity: "low",
        specialties: ["General Practice"],
      }),
    )
    await build(provider)

    const result = await service.completeJson({
      user: "headache",
      schema,
    })

    expect(result).toEqual({
      severity: "low",
      specialties: ["General Practice"],
    })
  })

  it("strips identifiers before the text reaches a provider", async () => {
    const provider = new FakeProvider(
      "primary",
      answerWith({
        severity: "low",
        specialties: [],
      }),
    )
    await build(provider)

    await service.completeJson({
      user: "My name is Juan Dela Cruz, email juan@example.com, headache",
      schema,
    })

    const sent = provider.requests[0].user
    expect(sent).not.toContain("juan@example.com")
    expect(sent).not.toContain("Juan Dela Cruz")
    expect(sent).toContain("headache")
  })

  it("falls back to the next provider when the active one fails", async () => {
    const failing = new FakeProvider("primary", () => {
      throw new LlmProviderError("upstream down", "primary", 503)
    })
    const working = new FakeProvider(
      "fallback",
      answerWith({
        severity: "moderate",
        specialties: ["Cardiology"],
      }),
    )
    await build(failing, ["fallback"], () => working)

    const result = await service.completeJson({ user: "pain", schema })

    expect(result.severity).toBe("moderate")
    expect(failing.requests).toHaveLength(1)
    expect(working.requests).toHaveLength(1)
  })

  it("falls back when the answer does not match the schema", async () => {
    const wrongShape = new FakeProvider(
      "primary",
      answerWith({
        severity: "catastrophic",
        specialties: [],
      }),
    )
    const working = new FakeProvider(
      "fallback",
      answerWith({
        severity: "high",
        specialties: [],
      }),
    )
    await build(wrongShape, ["fallback"], () => working)

    const result = await service.completeJson({ user: "pain", schema })

    expect(result.severity).toBe("high")
    expect(working.requests).toHaveLength(1)
  })

  it("answers 503 when no provider is configured", async () => {
    await build(null)

    await expect(
      service.completeJson({ user: "pain", schema }),
    ).rejects.toThrow(ServiceUnavailableException)
  })

  it("answers 503 when every provider fails", async () => {
    const failing = new FakeProvider("primary", () => {
      throw new LlmProviderError("down", "primary", 500)
    })
    await build(failing)

    await expect(
      service.completeJson({ user: "pain", schema }),
    ).rejects.toThrow(ServiceUnavailableException)
  })

  it("ignores a fallback provider that cannot be built", async () => {
    const working = new FakeProvider(
      "primary",
      answerWith({
        severity: "low",
        specialties: [],
      }),
    )
    await build(working, ["not-configured"], () => {
      throw new Error("Unknown provider not-configured")
    })

    const result = await service.completeJson({ user: "pain", schema })
    expect(result.severity).toBe("low")
  })

  it("reports whether a provider is configured", async () => {
    await build(null)
    expect(service.isConfigured).toBe(false)

    await build(new FakeProvider("primary", answerWith({})))
    expect(service.isConfigured).toBe(true)
    expect(service.activeProviderId).toBe("primary")
  })
})
