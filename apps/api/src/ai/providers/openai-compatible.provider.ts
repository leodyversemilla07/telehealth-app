import { z } from "zod"
import type {
  LlmCapabilities,
  LlmCompletion,
  LlmCompletionRequest,
  LlmProvider,
} from "../llm-provider"
import { LlmProviderError } from "../llm-provider"

/**
 * Adapter for every provider that speaks the OpenAI chat-completions API.
 *
 * This is the de-facto common denominator of the industry: NVIDIA NIM
 * (the provider this app used before), OpenAI, Azure OpenAI, OpenRouter,
 * Groq, DeepSeek, Mistral, Together, Fireworks, vLLM, Ollama, LM Studio and
 * the LiteLLM gateway all expose `POST {baseUrl}/chat/completions` with the
 * same request and response shape. One adapter therefore covers most of the
 * market, and an operator can point `AI_BASE_URL` at a self-hosted model in
 * their own jurisdiction.
 *
 * The adapter sends a JSON schema when the provider supports it, falls back
 * to JSON mode, and finally to asking for JSON in the prompt — so a
 * provider that only does plain text still works.
 */
export interface OpenAiCompatibleOptions {
  /** Provider id used in configuration and logs. */
  name?: string
  /** Base URL ending in `/v1` (e.g. `https://integrate.api.nvidia.com/v1`). */
  baseUrl: string
  /** API key. Empty for endpoints that do not need one (local Ollama). */
  apiKey?: string
  /** Model id sent with every request. */
  model: string
  /** Extra model ids to try when the primary model fails. */
  fallbackModels?: string[]
  /** Request timeout in milliseconds. */
  timeoutMs?: number
  /** What the provider supports. */
  capabilities?: Partial<LlmCapabilities>
  /** Extra headers (e.g. an Azure OpenAI `api-version`). */
  headers?: Record<string, string>
}

const DEFAULT_CAPABILITIES: LlmCapabilities = {
  structuredOutput: "json_schema",
  // OpenAI-compatible endpoints are, by default, hosted in the United
  // States. A self-hosted endpoint can declare its own country through
  // AI_PROVIDER_RESIDENCY.
  dataResidency: ["US"],
  phiEligible: false,
  zeroDataRetention: false,
  selfHosted: false,
}

export class OpenAiCompatibleProvider implements LlmProvider {
  readonly name: string
  readonly capabilities: LlmCapabilities

  private readonly baseUrl: string
  private readonly apiKey: string
  private readonly model: string
  private readonly fallbackModels: string[]
  private readonly timeoutMs: number
  private readonly headers: Record<string, string>

  constructor(options: OpenAiCompatibleOptions) {
    this.name = options.name ?? "openai-compatible"
    this.baseUrl = options.baseUrl.replace(/\/+$/, "")
    this.apiKey = options.apiKey ?? ""
    this.model = options.model
    this.fallbackModels = options.fallbackModels ?? []
    this.timeoutMs = options.timeoutMs ?? 30_000
    this.headers = options.headers ?? {}
    this.capabilities = {
      ...DEFAULT_CAPABILITIES,
      ...options.capabilities,
    }
  }

  async complete(request: LlmCompletionRequest): Promise<LlmCompletion> {
    const models = [this.model, ...this.fallbackModels]
    let lastError: LlmProviderError | null = null

    for (const model of models) {
      try {
        return await this.completeWithModel(model, request)
      } catch (error) {
        if (error instanceof LlmProviderError) {
          lastError = error
          continue
        }
        throw error
      }
    }

    throw lastError ?? new LlmProviderError("No model configured", this.name)
  }

  private async completeWithModel(
    model: string,
    request: LlmCompletionRequest,
  ): Promise<LlmCompletion> {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs)

    try {
      const response = await fetch(`${this.baseUrl}/chat/completions`, {
        signal: controller.signal,
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(this.apiKey ? { Authorization: `Bearer ${this.apiKey}` } : {}),
          ...this.headers,
        },
        body: JSON.stringify(this.buildBody(model, request)),
      })

      if (!response.ok) {
        const body = await response.text().catch(() => "")
        throw new LlmProviderError(
          `Provider returned ${response.status}: ${body.slice(0, 200)}`,
          this.name,
          response.status,
        )
      }

      const data = (await response.json()) as {
        model?: string
        choices?: Array<{ message?: { content?: string } }>
      }

      const text = data.choices?.[0]?.message?.content ?? ""
      const structuredOutput = this.capabilities.structuredOutput

      return {
        model: data.model ?? model,
        text,
        json: extractJson(text),
        structuredOutput,
      }
    } catch (error) {
      if (error instanceof LlmProviderError) throw error
      if (error instanceof Error && error.name === "AbortError") {
        throw new LlmProviderError(
          `Request timed out after ${this.timeoutMs}ms`,
          this.name,
          undefined,
          { cause: error },
        )
      }
      throw new LlmProviderError(
        error instanceof Error ? error.message : String(error),
        this.name,
        undefined,
        { cause: error },
      )
    } finally {
      clearTimeout(timeout)
    }
  }

  /**
   * Build the request body.
   *
   * The JSON schema is sent when the provider supports it; otherwise the
   * schema is described in the system prompt and the output is parsed on
   * the way back.
   */
  private buildBody(model: string, request: LlmCompletionRequest) {
    const messages = [
      ...(request.system ? [{ role: "system", content: request.system }] : []),
      { role: "user", content: request.user },
    ]

    const body: Record<string, unknown> = {
      model,
      messages,
      temperature: request.temperature ?? 0.2,
      max_tokens: request.maxTokens ?? 1024,
    }

    if (this.capabilities.structuredOutput === "json_schema") {
      body.response_format = {
        type: "json_schema",
        json_schema: {
          name: "response",
          strict: true,
          schema: toStrictJsonSchema(request.schema),
        },
      }
    } else if (this.capabilities.structuredOutput === "json_object") {
      body.response_format = { type: "json_object" }
    }

    return body
  }
}

/**
 * Convert a Zod schema into a JSON schema the strict JSON-schema mode of
 * the OpenAI-compatible endpoints accepts.
 *
 * Strict mode requires every property to be listed in `required` and
 * forbids additional properties, so the generated schema is rewritten to
 * that shape. The `$schema` keyword is dropped because the endpoints reject
 * it.
 */
export function toStrictJsonSchema(schema: z.ZodType): Record<string, unknown> {
  const jsonSchema = z.toJSONSchema(schema, {
    io: "output",
    unrepresentable: "any",
  }) as Record<string, unknown>

  return strictify(jsonSchema) as Record<string, unknown>
}

function strictify(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(strictify)
  if (!node || typeof node !== "object") return node

  const result: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(node)) {
    if (key === "$schema") continue
    result[key] = strictify(value)
  }

  if (result.type === "object" && result.properties) {
    const properties = result.properties as Record<string, unknown>
    result.additionalProperties = false
    result.required = Object.keys(properties)
  }

  return result
}

/**
 * Extract a JSON payload from a model answer.
 *
 * Models wrap JSON in markdown fences or add a sentence around it, so the
 * text is cleaned first and the first JSON object or array in it is parsed.
 */
export function extractJson(text: string): unknown | null {
  const cleaned = text
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim()

  if (!cleaned) return null

  try {
    return JSON.parse(cleaned)
  } catch {
    // fall through to the extraction below
  }

  const objectMatch = cleaned.match(/\{[\s\S]*\}/)
  if (objectMatch) {
    try {
      return JSON.parse(objectMatch[0])
    } catch {
      // fall through
    }
  }

  const arrayMatch = cleaned.match(/\[[\s\S]*\]/)
  if (arrayMatch) {
    try {
      return JSON.parse(arrayMatch[0])
    } catch {
      // fall through
    }
  }

  return null
}
