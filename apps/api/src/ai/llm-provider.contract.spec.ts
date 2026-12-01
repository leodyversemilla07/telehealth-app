import { z as zod } from "zod"
import type { LlmProvider } from "./llm-provider"
import {
  createLlmProvider,
  envForProvider,
  getLlmProviderDefinition,
  LLM_PROVIDERS,
  listLlmProviderIds,
  requiredEnvForProvider,
  resolveConfiguredProviderId,
} from "./llm-providers"
import { AnthropicProvider } from "./providers/anthropic.provider"
import { MockLlmProvider } from "./providers/mock-llm.provider"
import { OpenAiCompatibleProvider } from "./providers/openai-compatible.provider"

/**
 * The provider contract.
 *
 * Every model provider must behave the same way from the app's point of
 * view: the symptom checker and the specialty classifier only rely on the
 * behaviour asserted here. A new provider is only accepted once it passes
 * this suite — that is what keeps the AI layer provider-agnostic.
 *
 * The suite runs against a stubbed `fetch`, so it needs no network and no
 * keys.
 */
interface ProviderFixture {
  id: string
  create: (env: NodeJS.ProcessEnv) => LlmProvider
  env: NodeJS.ProcessEnv
  /** The body the provider's endpoint receives. */
  requestBody: () => Record<string, unknown>
  /** The answer the provider's endpoint returns. */
  responseBody: (content: string) => unknown
}

const SYMPTOM_SCHEMA = zod.object({
  severity: zod.enum(["low", "moderate", "high", "urgent"]),
  specialties: zod.array(zod.string()).default([]),
})

const FIXTURES: ProviderFixture[] = [
  {
    id: "openai-compatible",
    create: (env) =>
      new OpenAiCompatibleProvider({
        baseUrl: "https://example.test/v1",
        apiKey: env.AI_API_KEY,
        model: env.AI_MODEL ?? "",
      }),
    env: { AI_API_KEY: "key-123", AI_MODEL: "model-a" },
    requestBody: () => ({
      model: "model-a",
      messages: [
        { role: "system", content: "be brief" },
        { role: "user", content: "headache" },
      ],
      response_format: { type: "json_schema" },
    }),
    responseBody: (content) => ({
      model: "model-a",
      choices: [{ message: { content } }],
    }),
  },
  {
    id: "anthropic",
    create: (env) =>
      new AnthropicProvider({
        apiKey: env.AI_API_KEY ?? "",
        model: env.AI_MODEL ?? "",
      }),
    env: { AI_API_KEY: "key-123", AI_MODEL: "model-a" },
    requestBody: () => ({
      model: "model-a",
      system: "be brief",
      messages: [{ role: "user", content: "headache" }],
    }),
    responseBody: (content) => ({
      model: "model-a",
      content: [{ type: "text", text: content }],
    }),
  },
]

describe("the LLM provider contract", () => {
  const originalFetch = global.fetch

  afterEach(() => {
    global.fetch = originalFetch
  })

  function stubFetch(fixture: ProviderFixture, content: string) {
    const calls: Array<{ url: string; init: RequestInit }> = []
    global.fetch = (async (url: string, init: RequestInit) => {
      calls.push({ url, init })
      return {
        ok: true,
        status: 200,
        json: async () => fixture.responseBody(content),
        text: async () => JSON.stringify(fixture.responseBody(content)),
      }
    }) as typeof fetch
    return calls
  }

  for (const fixture of FIXTURES) {
    describe(fixture.id, () => {
      it("returns the JSON the model produced", async () => {
        const provider = fixture.create(fixture.env)
        stubFetch(
          fixture,
          JSON.stringify({
            severity: "low",
            specialties: ["General Practice"],
          }),
        )

        const completion = await provider.complete({
          system: "be brief",
          user: "headache",
          schema: SYMPTOM_SCHEMA,
        })

        expect(completion.json).toEqual({
          severity: "low",
          specialties: ["General Practice"],
        })
        expect(completion.text).toContain("severity")
      })

      it("sends the system instruction, the user text and the model id", async () => {
        const provider = fixture.create(fixture.env)
        const calls = stubFetch(fixture, JSON.stringify({ severity: "low" }))

        await provider.complete({
          system: "be brief",
          user: "headache",
          schema: SYMPTOM_SCHEMA,
        })

        expect(calls).toHaveLength(1)
        const body = JSON.parse(String(calls[0].init.body))
        expect(body.model).toBe("model-a")
        expect(JSON.stringify(body)).toContain("headache")
        expect(JSON.stringify(body)).toContain("be brief")
      })

      it("extracts JSON out of a markdown code fence", async () => {
        const provider = fixture.create(fixture.env)
        stubFetch(
          fixture,
          '```json\n{"severity":"high","specialties":["Cardiology"]}\n```',
        )

        const completion = await provider.complete({
          user: "headache",
          schema: SYMPTOM_SCHEMA,
        })

        expect(completion.json).toEqual({
          severity: "high",
          specialties: ["Cardiology"],
        })
      })

      it("reports no JSON when the model answered with prose", async () => {
        const provider = fixture.create(fixture.env)
        stubFetch(fixture, "I am not able to help with that.")

        const completion = await provider.complete({
          user: "headache",
          schema: SYMPTOM_SCHEMA,
        })

        expect(completion.json).toBeNull()
      })

      it("raises a provider error when the endpoint fails", async () => {
        const provider = fixture.create(fixture.env)
        global.fetch = (async () => ({
          ok: false,
          status: 503,
          json: async () => ({}),
          text: async () => "upstream unavailable",
        })) as typeof fetch

        await expect(
          provider.complete({ user: "headache", schema: SYMPTOM_SCHEMA }),
        ).rejects.toThrow(/503/)
      })

      it("declares what the provider supports", () => {
        const provider = fixture.create(fixture.env)
        expect(provider.name).toBe(fixture.id)
        expect(provider.capabilities.structuredOutput).toBeDefined()
        expect(Array.isArray(provider.capabilities.dataResidency)).toBe(true)
        expect(typeof provider.capabilities.phiEligible).toBe("boolean")
      })
    })
  }

  it("keeps the mock provider inside the contract", async () => {
    const provider = new MockLlmProvider({
      response: { severity: "low", specialties: ["General Practice"] },
    })

    const completion = await provider.complete({
      user: "headache",
      schema: SYMPTOM_SCHEMA,
    })

    expect(completion.json).toEqual({
      severity: "low",
      specialties: ["General Practice"],
    })
    expect(provider.name).toBe("mock")
  })
})

describe("the provider registry", () => {
  it("registers every provider with a label and capabilities", () => {
    for (const id of listLlmProviderIds()) {
      const definition = getLlmProviderDefinition(id)
      expect(definition).toBeDefined()
      expect(definition?.label).toBeTruthy()
      expect(definition?.capabilities.structuredOutput).toBeDefined()
    }
  })

  it("refuses an unknown provider", () => {
    expect(() => createLlmProvider("does-not-exist", {})).toThrow(
      /Unknown AI provider/,
    )
  })

  it("refuses a provider whose configuration is missing", () => {
    expect(() => createLlmProvider("openai-compatible", {})).toThrow(/requires/)
  })

  it("builds an OpenAI-compatible provider from the environment", () => {
    const provider = createLlmProvider("openai-compatible", {
      AI_API_KEY: "key",
      AI_MODEL: "model-a",
      AI_BASE_URL: "https://example.test/v1",
    })
    expect(provider.name).toBe("openai-compatible")
  })

  it("lists the environment variables a provider needs", () => {
    expect(requiredEnvForProvider("openai-compatible")).toEqual([
      "AI_API_KEY",
      "AI_MODEL",
    ])
    expect(requiredEnvForProvider("mock")).toEqual([])
  })

  it("keeps every registered provider buildable", () => {
    for (const definition of Object.values(LLM_PROVIDERS)) {
      const env: NodeJS.ProcessEnv = {}
      for (const key of definition.requiredEnv) env[key] = "configured"
      expect(() => definition.create(env)).not.toThrow()
    }
  })
})

describe("the configured provider", () => {
  it("is off when nothing is configured", () => {
    expect(resolveConfiguredProviderId({})).toBeNull()
  })

  it("is off when the provider is explicitly switched off", () => {
    expect(resolveConfiguredProviderId({ AI_PROVIDER: "none" })).toBeNull()
  })

  it("follows the configured provider", () => {
    expect(resolveConfiguredProviderId({ AI_PROVIDER: "anthropic" })).toBe(
      "anthropic",
    )
  })

  it("keeps a legacy NVIDIA deployment working", () => {
    expect(resolveConfiguredProviderId({ NIM_API_KEY: "legacy" })).toBe(
      "openai-compatible",
    )

    const env = envForProvider("openai-compatible", { NIM_API_KEY: "legacy" })
    expect(env.AI_BASE_URL).toBe("https://integrate.api.nvidia.com/v1")
    expect(env.AI_API_KEY).toBe("legacy")
    expect(env.AI_MODEL).toBe("nvidia/nemotron-3-super-120b-a12b")
  })

  it("does not override an explicit configuration", () => {
    const env = envForProvider("openai-compatible", {
      NIM_API_KEY: "legacy",
      AI_BASE_URL: "https://my-endpoint.test/v1",
      AI_MODEL: "my-model",
      AI_API_KEY: "mine",
    })
    expect(env.AI_BASE_URL).toBe("https://my-endpoint.test/v1")
    expect(env.AI_MODEL).toBe("my-model")
    expect(env.AI_API_KEY).toBe("mine")
  })
})
