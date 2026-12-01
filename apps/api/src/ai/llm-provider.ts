import type { z } from "zod"

/**
 * LLM provider contract (model-provider agnostic).
 *
 * The AI features of this app — the specialty classifier and the symptom
 * checker — send patient-described symptoms to a language model. Which
 * company hosts that model is an operational and legal decision, not a
 * property of the product: an operator may need a self-hosted model in the
 * country, a vendor that signs a business associate agreement, or a
 * different model entirely.
 *
 * Everything the rest of the app needs is expressed here as a canonical
 * shape, so swapping or adding a provider never changes the feature code:
 *
 * - The app asks for **JSON that matches a schema it owns**. The provider
 *   returns parsed JSON; the app validates it against its own Zod schema.
 *   A provider that cannot constrain the output natively degrades to
 *   "ask for JSON in the prompt and parse it" — the app does not care.
 * - Identifiers are stripped from the text before it leaves the app, so a
 *   provider never receives direct identifiers even by accident.
 * - Each provider declares where it processes data and whether it can sign
 *   an agreement covering health data, so the deployment can refuse to send
 *   patient data to a provider that does not fit its obligations.
 *
 * Adding a provider means writing ONE adapter that implements this interface
 * and registering it in `llm-providers.ts` — no other file changes.
 */

/** How a provider constrains the model's output. */
export type StructuredOutputSupport =
  /** The provider accepts a JSON schema and guarantees the shape. */
  | "json_schema"
  /** The provider guarantees *some* valid JSON, but not the shape. */
  | "json_object"
  /** The provider only takes text — the JSON is requested in the prompt. */
  | "prompt_only"

/**
 * What a provider can do and what it means for patient data.
 *
 * The service reads these instead of comparing provider names, so a new
 * provider only has to declare them.
 */
export interface LlmCapabilities {
  /** How the provider constrains the output. */
  structuredOutput: StructuredOutputSupport
  /**
   * ISO 3166-1 alpha-2 country codes where the provider processes data by
   * default (its own published default, not a legal guarantee — the
   * operator can override it for a self-hosted deployment).
   */
  dataResidency: string[]
  /**
   * The provider can sign a business associate agreement / data processing
   * agreement that covers health data.
   */
  phiEligible: boolean
  /** The provider offers zero-data-retention handling for API traffic. */
  zeroDataRetention: boolean
  /** The provider can be self-hosted by the operator. */
  selfHosted: boolean
}

/** A request for a completion, expressed in canonical terms. */
export interface LlmCompletionRequest {
  /** System instruction (the provider's own role, not "user"). */
  system?: string
  /** The user's text — already stripped of direct identifiers. */
  user: string
  /**
   * The shape the app expects back.
   *
   * The provider uses it to constrain the output when it can (converting it
   * to JSON Schema) and the app uses it to validate what comes back.
   */
  schema: z.ZodType
  /** Upper bound on the generated tokens. */
  maxTokens?: number
  /** Sampling temperature. Low values keep the clinical framing stable. */
  temperature?: number
}

/** A completed request, as the provider reports it. */
export interface LlmCompletion {
  /** The provider's own id for the model that answered. */
  model: string
  /** The raw text the model produced (before JSON extraction). */
  text: string
  /**
   * The parsed JSON payload.
   *
   * `null` when the provider could not produce parseable JSON — the caller
   * decides whether to retry with another model or give up.
   */
  json: unknown | null
  /** How the provider obtained the JSON. */
  structuredOutput: StructuredOutputSupport
}

/** A provider of language models. */
export interface LlmProvider {
  /** Stable provider id used in the configuration ("openai-compatible"). */
  readonly name: string
  /** What this provider supports. */
  readonly capabilities: LlmCapabilities
  /**
   * Complete a request.
   *
   * Returns the parsed JSON when the provider produced something parseable;
   * never throws for a malformed answer — the caller falls back to the next
   * model. Throws only when the provider itself is unusable (network,
   * authentication, quota).
   */
  complete(request: LlmCompletionRequest): Promise<LlmCompletion>
}

/**
 * Raised when the provider cannot be used at all (network, authentication,
 * quota, timeout). The service turns this into a 503 and falls back to the
 * next provider in the chain.
 */
export class LlmProviderError extends Error {
  constructor(
    message: string,
    readonly provider: string,
    readonly status?: number,
    options?: { cause?: unknown },
  ) {
    super(message, options)
    this.name = "LlmProviderError"
  }
}
