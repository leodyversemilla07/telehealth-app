import {
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common"
import type { DoctorProfile } from "@telehealth/db"
import { and, BigNumber, or } from "@telehealth/db"
import type { z } from "zod"
import { CacheService } from "../common/cache/cache.service"
import { PrismaService } from "../prisma/prisma.service"
import {
  registerDoctorInput,
  searchDoctorsInput,
  updateDoctorProfileInput,
} from "./doctors.contracts"

// Single source of truth: the router's zod contracts (the retired
// class-validator DTO classes in doctors/dto were type-only vestiges).
type RegisterDoctorDto = z.infer<typeof registerDoctorInput>
type SearchDoctorsDto = z.infer<typeof searchDoctorsInput>
type UpdateDoctorProfileDto = z.infer<typeof updateDoctorProfileInput>

/**
 * Fields shown on the PUBLIC doctor card (list + byId, no auth).
 * Deliberately excludes email/contact details — the homepage listing is
 * anonymously reachable and must not leak PII that can be scraped for
 * spam/phishing. Patients get the doctor's email via their appointment
 * (private, authed) surfaces only.
 */
/**
 * Public doctor card returned by findApproved: the approved profile plus
 * rating aggregates, with pricePerVisit normalized to a plain number.
 */
export type ApprovedDoctor = Omit<
  Pick<
    DoctorProfile,
    | "id"
    | "userId"
    | "specialty"
    | "bio"
    | "clinicAddress"
    | "pricePerVisit"
    | "isVerified"
  > & {
    user: { id: string; name: string | null; image: string | null }
  },
  "pricePerVisit"
> & {
  pricePerVisit: number
  averageRating: number
  totalReviews: number
}

/**
 * Approval states the admin doctor list can be filtered by.
 */
export type DoctorApprovalStatus = "PENDING" | "APPROVED" | "REJECTED"

/**
 * Filters accepted by the admin doctor list.
 */
export interface AdminDoctorFilters {
  /** Case-insensitive partial match on name / email / specialty / license. */
  search?: string
  /** Restrict the result to a single approval state. */
  status?: DoctorApprovalStatus
}

@Injectable()
export class DoctorsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cache: CacheService,
  ) {}

  /**
   * Prisma returns Decimal instances for @db.Decimal fields; decimal.js-light
   * has no toJSON, so they JSON-serialize to `{ s, e, d }` objects. Normalize
   * to a plain number so clients receive 750 instead of NaN-producing objects.
   */
  private serializeDoctor<T extends { pricePerVisit?: unknown }>(
    doctor: T,
  ): Omit<T, "pricePerVisit"> & { pricePerVisit: number } {
    const raw = doctor.pricePerVisit
    return {
      ...doctor,
      pricePerVisit: raw == null ? 0 : Number(String(raw)) || 0,
    }
  }

  /**
   * Register a doctor profile for the given user.
   * The user must have role DOCTOR.
   */
  async register(userId: string, dto: RegisterDoctorDto) {
    // Verify user exists
    const user = await this.prisma.orm.public.User.where({
      id: userId,
    }).first()
    if (!user) {
      throw new NotFoundException("User not found")
    }

    const existingProfile = await this.prisma.orm.public.DoctorProfile.where({
      userId,
    }).first()

    // A rejected doctor may edit and resubmit their application (returns to
    // pending review). An existing pending/approved profile cannot be
    // re-registered — that must go through updateProfile (settings).
    if (
      existingProfile &&
      !existingProfile.isApproved &&
      existingProfile.rejectionReason
    ) {
      const resubmitted = await this.prisma.transaction(async (tx) => {
        await tx.orm.public.User.where({ id: userId }).updateFirst({
          role: "DOCTOR",
        })

        const updated = await tx.orm.public.DoctorProfile.where({
          id: existingProfile.id,
        }).updateFirst({
          specialty: dto.specialty,
          prcLicenseNumber: dto.prcLicenseNumber,
          prcLicenseExpiry: new Date(dto.prcLicenseExpiry),
          philhealthAccreditation: dto.philhealthAccreditation ?? null,
          pdeaS2License: dto.pdeaS2License ?? null,
          pdeaS2Expiry: dto.pdeaS2Expiry ? new Date(dto.pdeaS2Expiry) : null,
          bio: dto.bio ?? null,
          clinicAddress: dto.clinicAddress ?? null,
          pricePerVisit: new BigNumber(
            dto.pricePerVisit ? Number.parseFloat(dto.pricePerVisit) : 0,
          ),
          isApproved: false,
          isVerified: false,
          verifiedAt: null,
          rejectionReason: null,
        })
        if (!updated) throw new NotFoundException("Doctor profile not found")
        return updated
      })
      await this.cache.invalidatePrefix("doctors:approved")
      return this.serializeDoctor(resubmitted)
    }

    if (existingProfile) {
      throw new ConflictException(
        "A doctor profile already exists for this user",
      )
    }

    // Check PRC license uniqueness
    const existing = await this.prisma.orm.public.DoctorProfile.where({
      prcLicenseNumber: dto.prcLicenseNumber,
    }).first()
    if (existing) {
      throw new ConflictException(
        "A doctor with this PRC license number is already registered",
      )
    }

    const profile = await this.prisma.transaction(async (tx) => {
      await tx.orm.public.User.where({ id: userId }).updateFirst({
        role: "DOCTOR",
      })

      return tx.orm.public.DoctorProfile.create({
        userId,
        specialty: dto.specialty,
        prcLicenseNumber: dto.prcLicenseNumber,
        prcLicenseExpiry: new Date(dto.prcLicenseExpiry),
        philhealthAccreditation: dto.philhealthAccreditation ?? null,
        pdeaS2License: dto.pdeaS2License ?? null,
        pdeaS2Expiry: dto.pdeaS2Expiry ? new Date(dto.pdeaS2Expiry) : null,
        bio: dto.bio ?? null,
        clinicAddress: dto.clinicAddress ?? null,
        pricePerVisit: new BigNumber(
          dto.pricePerVisit ? Number.parseFloat(dto.pricePerVisit) : 0,
        ),
        isApproved: false,
      })
    })

    return this.serializeDoctor(profile)
  }

  /**
   * Get all doctors (with user info) for the admin list.
   *
   * Search and approval-status filtering run in the database: a doctor
   * waiting for approval must stay visible no matter how many profiles
   * exist. `statusCounts` is a facet over the search term only (it ignores
   * the selected status) so the filter pills can show how many profiles sit
   * in each state without a second round-trip.
   */
  async findAll(limit = 50, offset = 0, filters?: AdminDoctorFilters) {
    const term = filters?.search?.trim()
    const status = filters?.status

    const searchScoped = this.prisma.orm.public.DoctorProfile.with(
      (doctors) => {
        if (!term) return undefined
        return doctors.where((doctor) =>
          or(
            doctor.specialty.ilike(`%${term}%`),
            doctor.prcLicenseNumber.ilike(`%${term}%`),
            doctor.user.some((user) =>
              or(user.email.ilike(`%${term}%`), user.name.ilike(`%${term}%`)),
            ),
          ),
        )
      },
    )

    const statusScoped = searchScoped.with((doctors) => {
      if (!status) return undefined
      return doctors.where((doctor) => {
        if (status === "APPROVED") return doctor.isApproved.eq(true)
        if (status === "REJECTED") {
          return and(
            doctor.isApproved.eq(false),
            doctor.rejectionReason.isNotNull(),
          )
        }
        // PENDING — registered, but an admin has not acted on it yet.
        return and(doctor.isApproved.eq(false), doctor.rejectionReason.isNull())
      })
    })

    const countFor = async (status: DoctorApprovalStatus) =>
      (
        await searchScoped
          .where((doctor) => {
            if (status === "APPROVED") return doctor.isApproved.eq(true)
            if (status === "REJECTED") {
              return and(
                doctor.isApproved.eq(false),
                doctor.rejectionReason.isNotNull(),
              )
            }
            return and(
              doctor.isApproved.eq(false),
              doctor.rejectionReason.isNull(),
            )
          })
          .aggregate((a) => ({ count: a.count() }))
      ).count

    const [items, totalResult, pendingCount, approvedCount, rejectedCount] =
      await Promise.all([
        statusScoped
          .include("user", (user) =>
            user.select("id", "name", "email", "image"),
          )
          .orderBy((doctor) => doctor.createdAt.desc())
          .limit(limit)
          .offset(offset)
          .all(),
        statusScoped.aggregate((a) => ({ count: a.count() })),
        countFor("PENDING"),
        countFor("APPROVED"),
        countFor("REJECTED"),
      ])

    return {
      items: items.map((doctor) => this.serializeDoctor(doctor)),
      total: totalResult.count,
      limit,
      offset,
      statusCounts: {
        PENDING: pendingCount,
        APPROVED: approvedCount,
        REJECTED: rejectedCount,
      },
    }
  }

  /**
   * Get approved doctors (visible to patients for booking).
   * Supports optional filtering by specialty, search (name/specialty), and sorting.
   */
  async findApproved(filters?: SearchDoctorsDto): Promise<ApprovedDoctor[]> {
    // Cache key based on filters (cache for 2 minutes)
    const cacheKey = `doctors:approved:${JSON.stringify(filters || {})}`
    const cached = await this.cache.get<ApprovedDoctor[]>(cacheKey)
    if (cached) return cached

    // Base: approved AND license still valid (PRC licenses expire every
    // 3 years — expired doctors must not be bookable by patients).
    const now = new Date()

    let query = this.prisma.orm.public.DoctorProfile.where((doctor) =>
      and(
        doctor.isApproved.eq(true),
        doctor.prcLicenseExpiry.gt(now),
        doctor.user.some((user) =>
          and(
            user.role.eq("DOCTOR"),
            or(user.banned.eq(false), user.banExpires.lte(now)),
          ),
        ),
      ),
    )

    // Filter by specialty (case-insensitive partial match) and/or search
    // across doctor name (via user relation) and specialty.
    const specialty = filters?.specialty
    const search = filters?.search
    if (specialty) {
      query = query.where((doctor) => doctor.specialty.ilike(`%${specialty}%`))
    }
    if (search) {
      query = query.where((doctor) =>
        or(
          doctor.specialty.ilike(`%${search}%`),
          doctor.user.some((user) => user.name.ilike(`%${search}%`)),
        ),
      )
    }

    // Apply ordering
    const sort = filters?.sort
    if (sort === "price") {
      query = query.orderBy((doctor) => doctor.pricePerVisit.asc())
    } else if (sort === "name") {
      query = query.orderBy((doctor) => doctor.user.name.asc())
    } else {
      query = query.orderBy((doctor) => doctor.createdAt.desc())
    }

    const doctors = await query
      .select(
        "id",
        "userId",
        "specialty",
        "bio",
        "clinicAddress",
        "pricePerVisit",
        "isVerified",
      )
      .include("user", (user) => user.select("id", "name", "image"))
      .limit(filters?.limit ?? 50)
      .offset(filters?.offset ?? 0)
      .all()

    // Batch-fetch average ratings and review counts for all doctors in one query
    const doctorIds = doctors.map((d) => d.id)
    const ratingAggregates = await this.prisma.orm.public.Review.where(
      (review) => review.doctorId.in(doctorIds),
    )
      .groupBy("doctorId")
      .aggregate((a) => ({
        avgRating: a.avg("rating"),
        count: a.count(),
      }))
    const statsByDoctor = new Map(
      ratingAggregates.map((r) => [
        r.doctorId,
        {
          averageRating: Math.round((r.avgRating ?? 0) * 10) / 10,
          totalReviews: r.count,
        },
      ]),
    )

    const result = doctors.map((doctor) => {
      const stats = statsByDoctor.get(doctor.id)
      return this.serializeDoctor({
        ...doctor,
        user: doctor.user ?? {
          id: doctor.userId,
          name: null,
          image: null,
        },
        averageRating: stats?.averageRating ?? 0,
        totalReviews: stats?.totalReviews ?? 0,
      })
    })

    await this.cache.set(cacheKey, result, 120_000)
    return result
  }

  /**
   * Get a single doctor profile by ID.
   */
  async findById(id: string) {
    const now = new Date()
    const profile = await this.prisma.orm.public.DoctorProfile.where((doctor) =>
      and(
        doctor.id.eq(id),
        doctor.isApproved.eq(true),
        doctor.prcLicenseExpiry.gt(now),
        doctor.user.some((user) =>
          and(
            user.role.eq("DOCTOR"),
            or(user.banned.eq(false), user.banExpires.lte(now)),
          ),
        ),
      ),
    )
      .select(
        "id",
        "userId",
        "specialty",
        "bio",
        "clinicAddress",
        "pricePerVisit",
        "isVerified",
      )
      .include("user", (user) => user.select("id", "name", "image"))
      .first()
    if (!profile) {
      throw new NotFoundException(`Doctor profile "${id}" not found`)
    }

    // Aggregate average rating and review count in DB
    const [ratingAggregate] = await this.prisma.orm.public.Review.where({
      doctorId: id,
    })
      .groupBy("doctorId")
      .aggregate((a) => ({
        avgRating: a.avg("rating"),
        count: a.count(),
      }))

    const avgRating = ratingAggregate?.avgRating ?? 0

    return this.serializeDoctor({
      ...profile,
      user: profile.user ?? {
        id: profile.userId,
        name: null,
        image: null,
      },
      averageRating: Math.round(avgRating * 10) / 10,
      totalReviews: ratingAggregate?.count ?? 0,
    })
  }

  /**
   * Get a doctor profile by user ID.
   */
  async findByUserId(userId: string) {
    const profile = await this.prisma.orm.public.DoctorProfile.where({
      userId,
    })
      .include("user", (user) => user.select("id", "name", "email", "image"))
      .first()
    if (!profile) {
      throw new NotFoundException(
        `Doctor profile for user "${userId}" not found`,
      )
    }
    return this.serializeDoctor(profile)
  }

  /**
   * Update the doctor's own profile.
   */
  async updateProfile(userId: string, dto: UpdateDoctorProfileDto) {
    const profile = await this.prisma.orm.public.DoctorProfile.where({
      userId,
    }).first()
    if (!profile) {
      throw new NotFoundException("Doctor profile not found")
    }

    const updated = await this.prisma.orm.public.DoctorProfile.where({
      userId,
    })
      .include("user", (user) => user.select("id", "name", "email", "image"))
      .updateFirst({
        ...(dto.specialty !== undefined ? { specialty: dto.specialty } : {}),
        ...(dto.bio !== undefined ? { bio: dto.bio } : {}),
        ...(dto.clinicAddress !== undefined
          ? { clinicAddress: dto.clinicAddress }
          : {}),
        ...(dto.pricePerVisit !== undefined
          ? {
              pricePerVisit: new BigNumber(
                Number.parseFloat(dto.pricePerVisit),
              ),
            }
          : {}),
      })
    if (!updated) throw new NotFoundException("Doctor profile not found")

    return this.serializeDoctor(updated)
  }

  /**
   * Approve a doctor (admin action). Puts the doctor live for booking.
   * Approval and credential verification are separate concerns: approve
   * gates visibility, verify controls the patient-facing "Verified" badge.
   */
  async approve(id: string) {
    const profile = await this.prisma.orm.public.DoctorProfile.where({
      id,
    }).first()
    if (!profile) {
      throw new NotFoundException(`Doctor profile "${id}" not found`)
    }
    await this.cache.invalidatePrefix("doctors:approved")
    const updated = await this.prisma.orm.public.DoctorProfile.where({
      id,
    }).updateFirst({ isApproved: true })
    if (!updated) {
      throw new NotFoundException(`Doctor profile "${id}" not found`)
    }
    return this.serializeDoctor(updated)
  }

  /**
   * Reject / unapprove a doctor, optionally recording the reason the
   * application was rejected so the doctor can fix and resubmit.
   */
  async reject(id: string, reason?: string | null) {
    const profile = await this.prisma.orm.public.DoctorProfile.where({
      id,
    }).first()
    if (!profile) {
      throw new NotFoundException(`Doctor profile "${id}" not found`)
    }
    await this.cache.invalidatePrefix("doctors:approved")
    const updated = await this.prisma.orm.public.DoctorProfile.where({
      id,
    }).updateFirst({
      isApproved: false,
      rejectionReason: reason ?? null,
      // A rejection invalidates any prior credential verification.
      isVerified: false,
      verifiedAt: null,
    })
    if (!updated) {
      throw new NotFoundException(`Doctor profile "${id}" not found`)
    }
    return this.serializeDoctor(updated)
  }

  /**
   * Mark a doctor's credentials as verified (admin checked the PRC license
   * against the official registry). Controls the patient-facing badge.
   */
  async verify(id: string) {
    const profile = await this.prisma.orm.public.DoctorProfile.where({
      id,
    }).first()
    if (!profile) {
      throw new NotFoundException(`Doctor profile "${id}" not found`)
    }
    await this.cache.invalidatePrefix("doctors:approved")
    const updated = await this.prisma.orm.public.DoctorProfile.where({
      id,
    }).updateFirst({ isVerified: true, verifiedAt: new Date() })
    if (!updated) {
      throw new NotFoundException(`Doctor profile "${id}" not found`)
    }
    return this.serializeDoctor(updated)
  }

  /**
   * Remove the credential-verified badge (e.g. verification was revoked).
   */
  async unverify(id: string) {
    const profile = await this.prisma.orm.public.DoctorProfile.where({
      id,
    }).first()
    if (!profile) {
      throw new NotFoundException(`Doctor profile "${id}" not found`)
    }
    await this.cache.invalidatePrefix("doctors:approved")
    const updated = await this.prisma.orm.public.DoctorProfile.where({
      id,
    }).updateFirst({ isVerified: false, verifiedAt: null })
    if (!updated) {
      throw new NotFoundException(`Doctor profile "${id}" not found`)
    }
    return this.serializeDoctor(updated)
  }
}
