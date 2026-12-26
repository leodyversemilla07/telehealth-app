import {
  ForbiddenException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from "@nestjs/common"
import { and, or } from "@telehealth/db"
import { z } from "zod"
import { LlmService } from "../ai/llm.service"
import { ConsentService } from "../consent/consent.service"
import { PrismaService } from "../prisma/prisma.service"

const SYSTEM_PROMPT = `You are a medical specialty classifier. Given patient symptoms or healthcare needs, respond ONLY with a JSON array of relevant medical specialties from this list: General Practice, Internal Medicine, Cardiology, Dermatology, Pediatrics, Obstetrics and Gynecology, Ophthalmology, Otolaryngology (ENT), Orthopedics, Neurology, Psychiatry, Pulmonology, Gastroenterology, Urology, Oncology, Radiology, Anesthesiology, Emergency Medicine, Family Medicine. Example response: ["Cardiology", "Internal Medicine"]`

const SYMPTOM_CHECKER_PROMPT = `You are a medical symptom analyzer. Given patient symptoms, respond with a JSON object containing:
1. "possibleConditions": array of possible conditions with name and likelihood (high/medium/low)
2. "severity": overall severity assessment (low/moderate/high/urgent)
3. "recommendedAction": what the patient should do
4. "specialties": relevant medical specialties to consult

Example response:
{
  "possibleConditions": [
    {"name": "Common Cold", "likelihood": "high"},
    {"name": "Influenza", "likelihood": "medium"},
    {"name": "COVID-19", "likelihood": "low"}
  ],
  "severity": "low",
  "recommendedAction": "Rest, stay hydrated, and monitor symptoms. If symptoms worsen or persist for more than a week, consult a doctor.",
  "specialties": ["General Practice", "Internal Medicine"]
}

IMPORTANT: Only respond with the JSON object, no other text.`

const SPECIALTIES = [
  "General Practice",
  "Internal Medicine",
  "Cardiology",
  "Dermatology",
  "Pediatrics",
  "Obstetrics and Gynecology",
  "Ophthalmology",
  "Otolaryngology (ENT)",
  "Orthopedics",
  "Neurology",
  "Psychiatry",
  "Pulmonology",
  "Gastroenterology",
  "Urology",
  "Oncology",
  "Radiology",
  "Anesthesiology",
  "Emergency Medicine",
  "Family Medicine",
] as const

const symptomResponseSchema = z.object({
  possibleConditions: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(120),
        likelihood: z.enum(["high", "medium", "low"]),
      }),
    )
    .max(10)
    .default([]),
  severity: z.enum(["low", "moderate", "high", "urgent"]),
  recommendedAction: z.string().trim().min(1).max(1000),
  specialties: z.array(z.enum(SPECIALTIES)).max(5).default([]),
})
type SymptomResponse = z.infer<typeof symptomResponseSchema>

/**
 * The response shape of the specialty classifier: an array of specialties
 * the patient should see.
 */
const specialtiesResponseSchema = z.array(z.enum(SPECIALTIES)).max(5)

@Injectable()
export class RecommendationsService {
  private readonly logger = new Logger(RecommendationsService.name)

  constructor(
    private readonly prisma: PrismaService,
    private readonly consent: ConsentService,
    private readonly llm: LlmService,
  ) {}

  /**
   * Get AI-powered doctor recommendations based on patient symptoms.
   * 1. Asks the configured model provider to map symptoms → specialties
   * 2. Queries the database for approved doctors matching those specialties
   * 3. Returns both the identified specialties and matching doctors
   */
  async getRecommendation(userId: string, symptoms: string) {
    await this.requireDataSharingConsent(userId)
    const specialties = await this.mapSymptomsToSpecialties(symptoms)

    const doctors = await this.findDoctorsForSpecialties(specialties)

    return {
      specialties,
      doctors: doctors.map((doctor) => ({
        ...doctor,
        pricePerVisit: Number(String(doctor.pricePerVisit)) || 0,
      })),
    }
  }

  /**
   * AI Symptom Checker - provides detailed analysis of symptoms.
   */
  async checkSymptoms(userId: string, symptoms: string) {
    await this.requireDataSharingConsent(userId)

    if (!this.llm.isConfigured) {
      throw new ServiceUnavailableException(
        "The AI service is not configured for this deployment",
      )
    }

    const result = await this.llm.completeJson<SymptomResponse>({
      system: SYMPTOM_CHECKER_PROMPT,
      user: `Patient symptoms: ${symptoms}`,
      schema: symptomResponseSchema,
      maxTokens: 1024,
      temperature: 0.2,
    })

    // Find matching doctors
    const doctors = await this.findDoctorsForSpecialties(result.specialties)

    return {
      ...result,
      specialties: result.specialties,
      disclaimer:
        "This tool is for informational purposes only and is not a diagnosis. Seek emergency care for urgent or life-threatening symptoms.",
      doctors: doctors.map((doctor) => ({
        ...doctor,
        pricePerVisit: Number(String(doctor.pricePerVisit)) || 0,
      })),
    }
  }

  private async requireDataSharingConsent(userId: string): Promise<void> {
    if (!(await this.consent.hasConsented(userId, "data_sharing"))) {
      throw new ForbiddenException(
        "Data-sharing consent is required before using AI symptom analysis",
      )
    }
  }

  /**
   * Ask the model to map symptoms to specialties.
   *
   * The provider is whatever the deployment configured — the feature code
   * does not know or care which company hosts the model.
   */
  private async mapSymptomsToSpecialties(symptoms: string): Promise<string[]> {
    if (!this.llm.isConfigured) {
      throw new ServiceUnavailableException(
        "The AI service is not configured for this deployment",
      )
    }

    const specialties = await this.llm.completeJson<string[]>({
      system: SYSTEM_PROMPT,
      user: symptoms,
      schema: specialtiesResponseSchema,
      maxTokens: 256,
      temperature: 0.2,
    })

    if (specialties.length === 0) {
      this.logger.warn("The model returned no specialties for the symptoms")
    }

    return specialties
  }

  /** Approved, currently licensed doctors for the given specialties. */
  private async findDoctorsForSpecialties(specialties: string[]) {
    if (specialties.length === 0) return []
    const now = new Date()

    return this.prisma.orm.public.DoctorProfile.where((doctor) =>
      and(
        doctor.isApproved.eq(true),
        doctor.prcLicenseExpiry.gt(now),
        doctor.specialty.in(specialties),
        doctor.user.some((user) =>
          and(
            user.role.eq("DOCTOR"),
            or(user.banned.eq(false), user.banExpires.lte(now)),
          ),
        ),
      ),
    )
      .include("user", (user) => user.select("id", "name", "image"))
      .all()
  }
}
