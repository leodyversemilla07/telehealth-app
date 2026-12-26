import { Injectable, NotFoundException } from "@nestjs/common"
import type { JsonValue } from "@telehealth/db"
import type { z } from "zod"
import { PrismaService } from "../prisma/prisma.service"
import { updatePatientProfileInput } from "./patients.contracts"

// Single source of truth: the router's zod contract (the retired
// class-validator DTO class in patients/dto was a type-only vestige).
type UpdatePatientProfileDto = z.infer<typeof updatePatientProfileInput>

/** A raw patient profile row as returned by findByUserId (Prisma shape). */
export type PatientProfileRow = Awaited<
  ReturnType<PatientsService["findByUserId"]>
>

@Injectable()
export class PatientsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Get the patient profile for the current user.
   * Creates one automatically if it doesn't exist.
   */
  async getOrCreateProfile(userId: string) {
    const profile = await this.prisma.orm.public.PatientProfile.upsert({
      create: { userId },
      update: {},
      conflictOn: ["userId"],
    })
    return profile
  }

  /**
   * Update patient profile fields.
   */
  async updateProfile(userId: string, data: UpdatePatientProfileDto) {
    await this.getOrCreateProfile(userId)

    return this.prisma.orm.public.PatientProfile.where({ userId }).updateFirst({
      ...(data.dob ? { dob: new Date(data.dob) } : {}),
      ...(data.sex !== undefined ? { sex: data.sex } : {}),
      ...(data.phone !== undefined ? { phone: data.phone } : {}),
      ...(data.address !== undefined ? { address: data.address } : {}),
      ...(data.philhealthNumber !== undefined
        ? { philhealthNumber: data.philhealthNumber }
        : {}),
      ...(data.weight !== undefined ? { weight: data.weight } : {}),
      ...(data.height !== undefined ? { height: data.height } : {}),
      ...(data.medicalHistory !== undefined
        ? { medicalHistory: data.medicalHistory as unknown as JsonValue }
        : {}),
    })
  }

  /**
   * Get patient profile by user ID (with user info).
   */
  async findByUserId(userId: string) {
    const profile = await this.prisma.orm.public.PatientProfile.where({
      userId,
    })
      .include("user", (user) =>
        user.select(
          "id",
          "name",
          "firstName",
          "middleName",
          "lastName",
          "email",
          "image",
        ),
      )
      .first()
    if (!profile) {
      throw new NotFoundException(
        `Patient profile for user "${userId}" not found`,
      )
    }
    return profile
  }
}
