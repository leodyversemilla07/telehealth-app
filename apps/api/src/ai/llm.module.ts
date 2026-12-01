import { Logger, Module, type OnModuleInit } from "@nestjs/common"
import { LlmProvidersService, LlmService } from "./llm.service"
import type { LlmProvider } from "./llm-provider"
import {
  createLlmProvider,
  envForProvider,
  getLlmProviderDefinition,
  listLlmProviderIds,
  resolveConfiguredProviderId,
} from "./llm-providers"

/**
 * The AI module.
 *
 * The model provider is chosen by configuration and resolved through the
 * provider registry (`llm-providers.ts`), so this module contains no
 * provider-specific code:
 *
 * - `openai-compatible` (default when only the legacy `NIM_API_KEY` is set)
 *   — NVIDIA NIM, OpenAI, Azure OpenAI, OpenRouter, Groq, DeepSeek,
 *   Mistral, Together, Fireworks, vLLM, Ollama, LiteLLM and any other
 *   endpoint that speaks the OpenAI chat API.
 * - `anthropic` — Anthropic's Messages API.
 * - `mock` — a local model with no external call; refused in production
 *   unless the operator explicitly opts in, because a stub must never
 *   answer a patient with invented medical advice.
 *
 * The module also enforces the two guards that matter for health data:
 * a provider that processes data outside the allowed countries, or that
 * cannot sign an agreement covering health data, makes the deployment
 * refuse to start rather than quietly sending patient data abroad.
 */
@Module({
  providers: [
    LlmService,
    LlmProvidersService,
    {
      // The provider credentials are configuration, not injectable services —
      // build the provider from the environment through the registry.
      provide: "LLM_ACTIVE_PROVIDER",
      useFactory: (): LlmProvider | null => {
        const id = resolveConfiguredProviderId(process.env)
        if (!id) return null

        const definition = getLlmProviderDefinition(id)
        if (!definition) {
          throw new Error(
            `Unknown AI_PROVIDER "${id}" — available: ${listLlmProviderIds().join(", ")}`,
          )
        }

        const isProduction = process.env.NODE_ENV === "production"
        const allowMockInProduction =
          (process.env.AI_ALLOW_MOCK ?? "false").toLowerCase() === "true"

        if (
          definition.capabilities.selfHosted &&
          id === "mock" &&
          isProduction &&
          !allowMockInProduction
        ) {
          // A production deployment must answer patients with a real model;
          // the stub would return invented medical guidance.
          throw new Error(
            `AI_PROVIDER=${id} is not allowed in production — configure a real model provider (or set AI_ALLOW_MOCK=true for a demo deployment)`,
          )
        }

        const env = envForProvider(id, process.env)
        const provider = createLlmProvider(id, env)

        assertResidencyAllowed(id, provider)
        assertHealthDataAllowed(id, provider)

        return provider
      },
    },
    {
      provide: "LLM_ACTIVE_PROVIDER_ID",
      useFactory: () => resolveConfiguredProviderId(process.env),
    },
    {
      provide: "LLM_FALLBACK_PROVIDER_IDS",
      useFactory: () =>
        (process.env.AI_FALLBACK_PROVIDERS ?? "")
          .split(",")
          .map((id) => id.trim().toLowerCase())
          .filter((id) => id.length > 0),
    },
  ],
  exports: [LlmService, LlmProvidersService],
})
export class LlmModule implements OnModuleInit {
  private readonly logger = new Logger(LlmModule.name)

  constructor(private readonly llm: LlmService) {}

  onModuleInit() {
    const active = this.llm.listProviders().find((p) => p.active)
    if (!active) {
      this.logger.log(
        "No AI model provider configured — the AI features answer with 'not configured'",
      )
      return
    }
    this.logger.log(`AI model provider: ${active.label}`)
  }
}

/**
 * Refuse a provider that processes data outside the allowed countries.
 *
 * `AI_ALLOWED_REGIONS` is a comma-separated list of ISO country codes. A
 * provider whose declared residency does not intersect it makes the
 * deployment refuse to start. The residency of a self-hosted endpoint is
 * declared by the operator with `AI_PROVIDER_RESIDENCY`.
 */
function assertResidencyAllowed(id: string, provider: LlmProvider): void {
  const allowed = (process.env.AI_ALLOWED_REGIONS ?? "")
    .split(",")
    .map((code) => code.trim().toUpperCase())
    .filter((code) => code.length > 0)

  if (allowed.length === 0) return

  // A provider that processes data nowhere (the local mock) cannot leak it
  // across a border.
  const residency = provider.capabilities.dataResidency
  if (residency.length === 0) return

  const permitted = residency.some((code) => allowed.includes(code))
  if (!permitted) {
    throw new Error(
      `AI_PROVIDER=${id} processes data in ${residency.join(", ")}, which is outside AI_ALLOWED_REGIONS (${allowed.join(", ")})`,
    )
  }
}

/**
 * Refuse a provider that cannot sign an agreement covering health data.
 *
 * `AI_REQUIRE_PHI_ELIGIBLE=true` turns this into a boot failure. It is
 * off by default: the app's lawful basis today is the patient's explicit
 * data-sharing consent, and turning the guard on is the reviewer's call.
 */
function assertHealthDataAllowed(id: string, provider: LlmProvider): void {
  const required =
    (process.env.AI_REQUIRE_PHI_ELIGIBLE ?? "false").toLowerCase() === "true"
  if (!required) return

  if (!provider.capabilities.phiEligible) {
    throw new Error(
      `AI_PROVIDER=${id} cannot sign an agreement covering health data, but AI_REQUIRE_PHI_ELIGIBLE=true`,
    )
  }
}
