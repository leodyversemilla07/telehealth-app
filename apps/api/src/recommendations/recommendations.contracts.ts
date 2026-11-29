import { z } from "zod"

/**
 * Patient-described symptoms. The AI endpoints are rate limited, so the
 * input is bounded to a single description.
 */
export const symptomDescriptionInput = z.object({
  symptoms: z
    .string()
    .trim()
    .min(3, "Describe your symptoms in at least 3 characters")
    .max(1000, "Keep the description under 1000 characters"),
})

export type SymptomDescriptionInput = z.infer<typeof symptomDescriptionInput>
