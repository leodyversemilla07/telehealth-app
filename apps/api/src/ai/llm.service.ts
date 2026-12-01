import {
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from "@nestjs/common"
import type { z } from "zod"
import { stripPII } from "../common/utils/sanitize"
import type {
  LlmCapabilities,
  LlmCompletionRequest,
  LlmProvider,
} from "./llm-provider"
import { LlmProviderError } from "./llm-provider"
import {
  createLlmProvider,
  envForProvider,
  getLlmProviderDefinition,
  listLlmProviderIds,
} from "./llm-providers"

/** A provider as exposed to the API clients (admin console / diagnostics). */
export interface LlmProviderInfo {
  /** The provider id ("openai-compatible", "anthropic", "mock"). */
  id: string
  /** Human-readable label. */
  label: string
  /** Whether this provider is the active one. */
  active: boolean
  /** What the provider supports. */
  capabilities: LlmCapabilities
}

/**
 * Runtime access to the language-model providers.
 *
 * Wraps the static registry (`llm-providers.ts`) so the rest of the app can
 * ask for "the active provider" or "the provider named anthropic" without
 * knowing how providers are built or which environment variables they need.
 */
@Injectable()
export class LlmProvidersService {
  private readonly instances = new Map<string, LlmProvider>()

  constructor(
    @Inject("LLM_ACTIVE_PROVIDER")
    private readonly activeProvider: LlmProvider | null,
    @Inject("LLM_ACTIVE_PROVIDER_ID")
    private readonly activeId: string | null,
    @Inject("LLM_FALLBACK_PROVIDER_IDS")
    private readonly fallbackProviderIds: string[],
  ) {
    if (this.activeProvider) {
      this.instances.set(this.activeProvider.name, this.activeProvider)
    }
  }

  /** The provider the deployment is configured to use (null when off). */
  get active(): LlmProvider | null {
    return this.activeProvider
  }

  /** The id of the active provider (null when the AI features are off). */
  get activeProviderId(): string | null {
    return this.activeId
  }

  /** The ids of the fallback providers, in the order they are tried. */
  fallbackIds(): string[] {
    return this.fallbackProviderIds
  }

  /**
   * Resolve a provider by id.
   *
   * The active provider is the instance built at boot; other providers are
   * built on demand (for example a fallback that has not been used yet).
   *
   * Throws when the provider is unknown or misconfigured — a fallback to an
   * unknown provider must fail loudly instead of being silently ignored.
   */
  resolve(id: string): LlmProvider {
    const key = id.trim().toLowerCase()
    const cached = this.instances.get(key)
    if (cached) return cached
    const provider = createLlmProvider(key, envForProvider(key, process.env))
    this.instances.set(key, provider)
    return provider
  }

  /** Every known provider with its capabilities. */
  describe(): LlmProviderInfo[] {
    return listLlmProviderIds().map((id) => {
      const definition = getLlmProviderDefinition(id)
      return {
        id,
        label: definition?.label ?? id,
        active: id === this.activeId,
        capabilities: definition?.capabilities ?? {
          structuredOutput: "prompt_only",
          dataResidency: [],
          phiEligible: false,
          zeroDataRetention: false,
          selfHosted: false,
        },
      }
    })
  }
}

/**
 * The application's access to the language models.
 *
 * It owns the parts that must not differ between providers:
 *
 * - **Identifiers are stripped** before the text leaves the app, so no
 *   provider receives direct identifiers (defence in depth for the data
 *   sharing consent the patient gave).
 * - **The fallback chain**: the active provider first, then the configured
 *   fallback providers. A provider that fails or answers with unusable
 *   output never takes the feature down.
 * - **The guards**: the deployment can forbid providers that process data
 *   outside the allowed countries, or that cannot sign an agreement
 *   covering health data. Both are checked at boot, so a misconfigured
 *   deployment refuses to start rather than quietly sending patient data
 *   abroad.
 */
@Injectable()
export class LlmService {
  private readonly logger = new Logger(LlmService.name)

  constructor(private readonly providers: LlmProvidersService) {}

  /** Whether a model provider is configured at all. */
  get isConfigured(): boolean {
    return this.providers.activeProviderId !== null
  }

  /** The id of the active provider (null when the AI features are off). */
  get activeProviderId(): string | null {
    return this.providers.activeProviderId
  }

  /** What every known provider supports. */
  listProviders(): LlmProviderInfo[] {
    return this.providers.describe()
  }

  /**
   * Ask the model for JSON and validate it against the app's schema.
   *
   * The schema belongs to the caller: the provider is asked for the shape,
   * but the application validates the answer and decides what to do with
   * it. A model that answers with something that does not match is treated
   * as a failed attempt, so the next model in the chain gets a turn.
   */
  async completeJson<T>(
    request: LlmCompletionRequest & { schema: z.ZodType<T> },
  ): Promise<T> {
    const chain = this.buildChain()
    if (chain.length === 0) {
      throw new ServiceUnavailableException(
        "No AI model provider is configured for this deployment",
      )
    }

    // Identifiers never reach a provider.
    const scrubbed: LlmCompletionRequest = {
      ...request,
      user: stripPII(request.user),
      system: request.system ? stripPII(request.system) : undefined,
    }

    let lastError: unknown = null

    for (const provider of chain) {
      try {
        const completion = await provider.complete(scrubbed)
        const parsed = request.schema.safeParse(completion.json)

        if (parsed.success) {
          return parsed.data
        }

        const shapeError = new Error(
          `Model ${completion.model} answered with a shape that does not match the expected schema`,
        )
        lastError = shapeError
        this.logger.warn(`[${provider.name}] ${shapeError.message}`)
      } catch (error) {
        lastError = error
        if (error instanceof LlmProviderError) {
          this.logger.warn(
            `[${provider.name}] provider call failed: ${error.message}`,
          )
          continue
        }
        this.logger.warn(
          `[${provider.name}] provider call failed: ${
            error instanceof Error ? error.message : String(error)
          }`,
        )
      }
    }

    throw new ServiceUnavailableException(
      "The AI service is unavailable at the moment. Please try again later.",
      { cause: lastError instanceof Error ? lastError : undefined },
    )
  }

  /**
   * The providers to try, in order: the active one first, then the
   * configured fallbacks.
   */
  private buildChain(): LlmProvider[] {
    const chain: LlmProvider[] = []
    const active = this.providers.active
    if (active) chain.push(active)

    for (const id of this.providers.fallbackIds()) {
      if (chain.some((provider) => provider.name === id)) continue
      try {
        chain.push(this.providers.resolve(id))
      } catch (error) {
        this.logger.warn(
          `Ignoring unusable AI fallback provider "${id}": ${
            error instanceof Error ? error.message : String(error)
          }`,
        )
      }
    }

    return chain
  }
}
