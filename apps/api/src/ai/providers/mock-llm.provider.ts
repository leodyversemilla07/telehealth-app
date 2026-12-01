import type {
  LlmCapabilities,
  LlmCompletion,
  LlmCompletionRequest,
  LlmProvider,
} from "../llm-provider"

/**
 * A local provider that answers without any external call.
 *
 * It exists for development, demos and tests: the AI features can be
 * exercised without a key, without a network and without sending anything
 * anywhere. It is never active by accident — the deployment has to select
 * it explicitly, and the module refuses it in production unless the
 * operator opts in.
 */
export interface MockLlmOptions {
  /** The JSON the provider answers with. */
  response: unknown
  /** Delay before answering, to exercise the timeout handling. */
  delayMs?: number
}

export const MOCK_CAPABILITIES: LlmCapabilities = {
  structuredOutput: "json_schema",
  // The mock never sends anything anywhere, so it processes data nowhere.
  dataResidency: [],
  phiEligible: false,
  zeroDataRetention: true,
  selfHosted: true,
}

export class MockLlmProvider implements LlmProvider {
  readonly name = "mock"
  readonly capabilities = MOCK_CAPABILITIES

  private readonly response: unknown
  private readonly delayMs: number

  constructor(options: MockLlmOptions) {
    this.response = options.response
    this.delayMs = options.delayMs ?? 0
  }

  async complete(request: LlmCompletionRequest): Promise<LlmCompletion> {
    if (this.delayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, this.delayMs))
    }

    // The mock answers with the payload it was given, but still goes through
    // the schema so the contract suite proves the app's validation works.
    const parsed = request.schema.safeParse(this.response)

    return {
      model: "mock-model",
      text: JSON.stringify(this.response),
      json: parsed.success ? parsed.data : this.response,
      structuredOutput: this.capabilities.structuredOutput,
    }
  }
}
