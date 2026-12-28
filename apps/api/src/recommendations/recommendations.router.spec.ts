import type { Mock } from "vitest"
import type { AuthedTrpcContext } from "../trpc/context.types"
import { RecommendationsRouter } from "./recommendations.router"
import { RecommendationsService } from "./recommendations.service"

describe("RecommendationsRouter", () => {
  let router: RecommendationsRouter
  let service: { getRecommendation: Mock; checkSymptoms: Mock }

  const ctx = {
    user: { id: "user-1", role: "PATIENT" },
  } as unknown as AuthedTrpcContext

  beforeEach(() => {
    service = {
      getRecommendation: vi
        .fn()
        .mockResolvedValue({ specialties: ["Cardiology"], doctors: [] }),
      checkSymptoms: vi.fn().mockResolvedValue({
        severity: "low",
        specialties: ["Cardiology"],
        doctors: [],
      }),
    }
    router = new RecommendationsRouter(
      service as unknown as RecommendationsService,
    )
  })

  it("recommend delegates with the symptoms", async () => {
    await expect(
      router.recommend(ctx, { symptoms: "chest pain" }),
    ).resolves.toMatchObject({ specialties: ["Cardiology"] })
    expect(service.getRecommendation).toHaveBeenCalledWith(
      "user-1",
      "chest pain",
    )
  })

  it("checkSymptoms delegates with the symptoms", async () => {
    await router.checkSymptoms(ctx, { symptoms: "headache" })
    expect(service.checkSymptoms).toHaveBeenCalledWith("user-1", "headache")
  })
})
