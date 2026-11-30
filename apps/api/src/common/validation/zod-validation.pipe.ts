import { BadRequestException, type PipeTransform } from "@nestjs/common"
import type { ZodType } from "zod"

/**
 * Validates a REST payload against a Zod schema.
 *
 * Zod is the contract source of truth across the API (SRS Appendix B.6):
 * the tRPC routers validate with it, and the few remaining REST bodies use
 * this pipe so there is a single validation paradigm. The parsed value is
 * returned, so the schema also strips unknown keys — the behaviour the
 * class-validator `whitelist`/`forbidNonWhitelisted` pair used to give.
 */
export class ZodValidationPipe<T> implements PipeTransform<unknown, T> {
  constructor(private readonly schema: ZodType<T>) {}

  transform(value: unknown): T {
    const result = this.schema.safeParse(value)
    if (!result.success) {
      throw new BadRequestException({
        message: "Validation failed",
        details: result.error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        })),
      })
    }
    return result.data
  }
}
