import type { LlmCapabilities, LlmProvider } from "./llm-provider"
import { AnthropicProvider } from "./providers/anthropic.provider"
import {
  MOCK_CAPABILITIES,
  MockLlmProvider,
} from "./providers/mock-llm.provider"
import { OpenAiCompatibleProvider } from "./providers/openai-compatible.provider"

/**
 * The LLM provider registry.
 *
 * This is the ONLY place that knows which model providers exist. The
 * features work with the {@link LlmProvider} interface alone, so a new
 * provider is added by:
 *
 *   1. writing an adapter that implements `LlmProvider`,
 *   2. adding a definition here (id, required env vars, factory).
 *
 * The module deliberately has no Nest dependencies: the environment
 * validation imports it to check the configuration of the active provider.
 */
export interface LlmProviderDefinition {
  /** Stable id used in the configuration ("openai-compatible"). */
  id: string
  /** Human-readable name for the admin console and the boot log. */
  label: string
  /**
   * What the provider supports. The service reads these instead of
   * comparing provider names, so a new provider only has to declare them.
   */
  capabilities: LlmCapabilities
  /**
   * Environment variables the provider needs. The API refuses to boot when
   * the active provider is missing one of them.
   */
  requiredEnv: string[]
  /** Build the provider from the environment. */
  create(env: NodeJS.ProcessEnv): LlmProvider
}

/**
 * The available providers.
 *
 * - `openai-compatible` — every endpoint that speaks the OpenAI chat
 *   API: NVIDIA NIM, OpenAI, Azure OpenAI, OpenRouter, Groq, DeepSeek,
 *   Mistral, Together, Fireworks, vLLM, Ollama, LiteLLM and others.
 * - `anthropic`         — Anthropic's Messages API.
 * - `mock`              — a local provider with no external call.
 */
export const LLM_PROVIDERS: Record<string, LlmProviderDefinition> = {
  "openai-compatible": {
    id: "openai-compatible",
    label:
      "OpenAI-compatible endpoint (NVIDIA NIM, OpenAI, Azure, OpenRouter, Groq, LiteLLM, self-hosted)",
    capabilities: {
      structuredOutput: "json_schema",
      dataResidency: ["US"],
      phiEligible: false,
      zeroDataRetention: false,
      selfHosted: true,
    },
    requiredEnv: ["AI_API_KEY", "AI_MODEL"],
    create: (env) =>
      new OpenAiCompatibleProvider({
        baseUrl: env.AI_BASE_URL ?? "https://api.openai.com/v1",
        apiKey: env.AI_API_KEY,
        model: env.AI_MODEL ?? "",
        fallbackModels: splitList(env.AI_FALLBACK_MODELS),
        timeoutMs: parseIntOrUndefined(env.AI_TIMEOUT_MS),
        headers: parseHeaders(env.AI_EXTRA_HEADERS),
        capabilities: capabilitiesFromEnv(env),
      }),
  },
  anthropic: {
    id: "anthropic",
    label: "Anthropic (Messages API)",
    capabilities: {
      structuredOutput: "prompt_only",
      dataResidency: ["US"],
      phiEligible: true,
      zeroDataRetention: false,
      selfHosted: false,
    },
    requiredEnv: ["AI_API_KEY", "AI_MODEL"],
    create: (env) =>
      new AnthropicProvider({
        apiKey: env.AI_API_KEY ?? "",
        model: env.AI_MODEL ?? "",
        fallbackModels: splitList(env.AI_FALLBACK_MODELS),
        timeoutMs: parseIntOrUndefined(env.AI_TIMEOUT_MS),
        capabilities: capabilitiesFromEnv(env),
      }),
  },
  mock: {
    id: "mock",
    label: "Local test model (no external call)",
    capabilities: MOCK_CAPABILITIES,
    requiredEnv: [],
    create: () =>
      new MockLlmProvider({
        response: {
          possibleConditions: [],
          severity: "low",
          recommendedAction:
            "This is a local test provider. Configure a real model before using this in production.",
          specialties: ["General Practice"],
        },
      }),
  },
}

/** Every registered provider id. */
export function listLlmProviderIds(): string[] {
  return Object.keys(LLM_PROVIDERS)
}

/** The definition of a provider, or undefined when it is unknown. */
export function getLlmProviderDefinition(
  id: string,
): LlmProviderDefinition | undefined {
  return LLM_PROVIDERS[id.toLowerCase()]
}

/**
 * Build a provider from its id.
 *
 * Throws when the provider is unknown or when its configuration is missing —
 * a half-configured provider must never silently fall back to another one.
 */
export function createLlmProvider(
  id: string,
  env: NodeJS.ProcessEnv = process.env,
): LlmProvider {
  const definition = getLlmProviderDefinition(id)
  if (!definition) {
    throw new Error(
      `Unknown AI provider "${id}" — available: ${listLlmProviderIds().join(", ")}`,
    )
  }
  const missing = definition.requiredEnv.filter((key) => !env[key])
  if (missing.length > 0) {
    throw new Error(
      `AI provider "${definition.id}" requires ${missing.join(", ")}`,
    )
  }
  return definition.create(env)
}

/**
 * The environment variables a provider needs — used by the configuration
 * validation so the rules live with the provider, not in the env schema.
 */
export function requiredEnvForProvider(id: string): string[] {
  return getLlmProviderDefinition(id)?.requiredEnv ?? []
}

/** The capabilities of a provider, by id. */
export function capabilitiesForProvider(
  id: string,
): LlmCapabilities | undefined {
  return getLlmProviderDefinition(id)?.capabilities
}

/** The human-readable label of a provider. */
export function labelForProvider(id: string): string {
  return (
    getLlmProviderDefinition(id)?.label ??
    id.charAt(0).toUpperCase() + id.slice(1)
  )
}

/**
 * The provider id the deployment is configured to use.
 *
 * When nothing is configured the AI features stay switched off and answer
 * with a "not configured" error, exactly as before. A deployment that still
 * carries only the legacy `NIM_API_KEY` keeps working: it is treated as an
 * OpenAI-compatible endpoint pointing at NVIDIA NIM with the models this
 * app used before.
 */
export function resolveConfiguredProviderId(
  env: NodeJS.ProcessEnv = process.env,
): string | null {
  const configured = env.AI_PROVIDER?.trim().toLowerCase()
  if (configured) {
    // "none" is the explicit way to switch the AI features off.
    return configured === "none" ? null : configured
  }

  if (env.NIM_API_KEY?.trim()) {
    return "openai-compatible"
  }

  return null
}

/**
 * The environment for a provider id, with the legacy NVIDIA settings
 * applied when the deployment has not moved to the generic variables yet.
 *
 * The NVIDIA defaults are the endpoint and the models this app used before
 * the provider layer existed, so an existing deployment keeps its behaviour
 * after the upgrade.
 */
export function envForProvider(
  id: string,
  env: NodeJS.ProcessEnv = process.env,
): NodeJS.ProcessEnv {
  const resolved = { ...env }

  if (
    id === "openai-compatible" &&
    !resolved.AI_BASE_URL?.trim() &&
    resolved.NIM_API_KEY?.trim()
  ) {
    resolved.AI_BASE_URL = NVIDIA_NIM_BASE_URL
  }
  if (
    id === "openai-compatible" &&
    !resolved.AI_MODEL?.trim() &&
    resolved.NIM_API_KEY?.trim()
  ) {
    resolved.AI_MODEL = NVIDIA_NIM_PRIMARY_MODEL
    resolved.AI_FALLBACK_MODELS = NVIDIA_NIM_FALLBACK_MODEL
  }
  if (
    id === "openai-compatible" &&
    !resolved.AI_API_KEY?.trim() &&
    resolved.NIM_API_KEY?.trim()
  ) {
    resolved.AI_API_KEY = resolved.NIM_API_KEY
  }

  return resolved
}

/** NVIDIA's hosted inference endpoint. */
export const NVIDIA_NIM_BASE_URL = "https://integrate.api.nvidia.com/v1"

/** The models this app used against NVIDIA NIM before the provider layer. */
export const NVIDIA_NIM_PRIMARY_MODEL = "nvidia/nemotron-3-super-120b-a12b"
export const NVIDIA_NIM_FALLBACK_MODEL = "qwen/qwen3.5-122b-a10b"

/**
 * Capabilities the operator can override from the environment.
 *
 * A self-hosted endpoint can declare the country it runs in, and a
 * deployment with a signed agreement can declare the provider eligible for
 * health data.
 */
function capabilitiesFromEnv(env: NodeJS.ProcessEnv): Partial<LlmCapabilities> {
  const capabilities: Partial<LlmCapabilities> = {}

  const residency = splitList(env.AI_PROVIDER_RESIDENCY)
  if (residency.length > 0) {
    capabilities.dataResidency = residency.map((code) => code.toUpperCase())
  }

  const structuredOutput = env.AI_STRUCTURED_OUTPUT?.trim().toLowerCase()
  if (
    structuredOutput === "json_schema" ||
    structuredOutput === "json_object" ||
    structuredOutput === "prompt_only"
  ) {
    capabilities.structuredOutput = structuredOutput
  }

  if (env.AI_PROVIDER_PHI_ELIGIBLE?.trim().toLowerCase() === "true") {
    capabilities.phiEligible = true
  }
  if (env.AI_PROVIDER_ZERO_RETENTION?.trim().toLowerCase() === "true") {
    capabilities.zeroDataRetention = true
  }

  return capabilities
}

/** Split a comma-separated environment list. */
function splitList(value: string | undefined): string[] {
  if (!value) return []
  return value
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0)
}

/** Parse an integer environment value, ignoring anything unparseable. */
function parseIntOrUndefined(value: string | undefined): number | undefined {
  if (!value) return undefined
  const parsed = Number.parseInt(value, 10)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined
}

/** Parse `Name: value` pairs separated by newlines into request headers. */
function parseHeaders(value: string | undefined): Record<string, string> {
  const headers: Record<string, string> = {}
  if (!value) return headers

  for (const line of value.split("\n")) {
    const separator = line.indexOf(":")
    if (separator <= 0) continue
    const name = line.slice(0, separator).trim()
    const headerValue = line.slice(separator + 1).trim()
    if (name && headerValue) headers[name] = headerValue
  }

  return headers
}
