import { z } from "zod"
import type {
  LlmCapabilities,
  LlmCompletion,
  LlmCompletionRequest,
  LlmProvider,
} from "../llm-provider"
import { LlmProviderError } from "../llm-provider"
import { extractJson } from "./openai-compatible.provider"

/**
 * Adapter for Anthropic's Messages API.
 *
 * It exists to prove the contract is real rather than cosmetic: the
 * request shape, the response shape and the way JSON is constrained are
 * all different from the OpenAI-compatible endpoints, yet the feature code
 * above the contract does not change at all.
 *
 * Anthropic has no `response_format` — the schema is requested in the
 * prompt and the answer is parsed, which is exactly the `prompt_only`
 * capability the contract describes.
 */
export interface AnthropicOptions {
  /** API key. */
  apiKey: string
  /** Model id sent with every request. */
  model: string
  /** Extra model ids to try when the primary model fails. */
  fallbackModels?: string[]
  /** Request timeout in milliseconds. */
  timeoutMs?: number
  /** What the provider supports. */
  capabilities?: Partial<LlmCapabilities>
  /** API version header. */
  apiVersion?: string
}

const DEFAULT_CAPABILITIES: LlmCapabilities = {
  structuredOutput: "prompt_only",
  dataResidency: ["US"],
  // Anthropic offers a self-service business associate agreement for
  // eligible organisations.
  phiEligible: true,
  zeroDataRetention: false,
  selfHosted: false,
}

export class AnthropicProvider implements LlmProvider {
  readonly name = "anthropic"
  readonly capabilities: LlmCapabilities

  private readonly apiKey: string
  private readonly model: string
  private readonly fallbackModels: string[]
  private readonly timeoutMs: number
  private readonly apiVersion: string

  constructor(options: AnthropicOptions) {
    this.apiKey = options.apiKey
    this.model = options.model
    this.fallbackModels = options.fallbackModels ?? []
    this.timeoutMs = options.timeoutMs ?? 30_000
    this.apiVersion = options.apiVersion ?? "2023-06-01"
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

    // The schema travels in the prompt: Anthropic constrains the answer
    // through the instruction, not through a response_format parameter.
    const schemaHint = `Respond with a single JSON object and nothing else. It must match this JSON Schema:\n${JSON.stringify(
      z.toJSONSchema(request.schema, { io: "output", unrepresentable: "any" }),
    )}`

    try {
      const response = await fetch("https://api.anthropic.com/v1/messages", {
        signal: controller.signal,
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": this.apiKey,
          "anthropic-version": this.apiVersion,
        },
        body: JSON.stringify({
          model,
          max_tokens: request.maxTokens ?? 1024,
          temperature: request.temperature ?? 0.2,
          system: [request.system, schemaHint].filter(Boolean).join("\n\n"),
          messages: [{ role: "user", content: request.user }],
        }),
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
        content?: Array<{ type?: string; text?: string }>
      }

      const text = (data.content ?? [])
        .filter((block) => block.type === "text")
        .map((block) => block.text ?? "")
        .join("")

      return {
        model: data.model ?? model,
        text,
        json: extractJson(text),
        structuredOutput: this.capabilities.structuredOutput,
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
}
