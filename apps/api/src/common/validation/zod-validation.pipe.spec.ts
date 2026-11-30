import { BadRequestException } from "@nestjs/common"
import { z } from "zod"
import { ZodValidationPipe } from "./zod-validation.pipe"

describe("ZodValidationPipe", () => {
  const schema = z
    .object({
      appointmentId: z.string().min(1),
      type: z.enum(["LAB_RESULT", "OTHER"]).optional(),
    })
    .strict()

  it("returns the parsed value", () => {
    const pipe = new ZodValidationPipe(schema)
    expect(pipe.transform({ appointmentId: "apt-1" })).toEqual({
      appointmentId: "apt-1",
    })
  })

  it("rejects a payload that does not match the schema", () => {
    const pipe = new ZodValidationPipe(schema)
    expect(() => pipe.transform({ appointmentId: "" })).toThrow(
      BadRequestException,
    )
  })

  it("rejects unknown keys so a body cannot smuggle extra fields", () => {
    const pipe = new ZodValidationPipe(schema)
    expect(() =>
      pipe.transform({ appointmentId: "apt-1", role: "ADMIN" }),
    ).toThrow(BadRequestException)
  })

  it("reports the offending paths as details", () => {
    const pipe = new ZodValidationPipe(schema)
    try {
      pipe.transform({ type: "OTHER" })
      throw new Error("expected the pipe to reject the payload")
    } catch (error) {
      expect(error).toBeInstanceOf(BadRequestException)
      const response = (error as BadRequestException).getResponse() as {
        message: string
        details: Array<{ path: string; message: string }>
      }
      expect(response.message).toBe("Validation failed")
      expect(response.details[0]?.path).toBe("appointmentId")
    }
  })
})
