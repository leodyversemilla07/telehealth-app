import {
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common"
import type { Prisma } from "@telehealth/db"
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
const PUBLIC_USER_SELECT = {
  id: true,
  name: true,
  image: true,
} as const

const PUBLIC_DOCTOR_SELECT = {
  id: true,
  userId: true,
  specialty: true,
  bio: true,
  clinicAddress: true,
  pricePerVisit: true,
  isVerified: true,
  user: { select: PUBLIC_USER_SELECT },
} as const

/**
 * Public doctor card returned by findApproved: the approved profile plus
 * rating aggregates, with pricePerVisit normalized to a plain number.
 * `_count` is consumed by the aggregator and dropped from the payload.
 */
export type ApprovedDoctor = Omit<
  Prisma.DoctorProfileGetPayload<{
    select: typeof PUBLIC_DOCTOR_SELECT
  }>,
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

/**
 * Build the Prisma `where` clause for the admin doctor search box.
 *
 * Kept separate from the status filter so the status-count facet can ignore
 * the selected status while still honouring the search term.
 */
function buildDoctorSearchWhere(
  search?: string,
): Prisma.DoctorProfileWhereInput {
  const term = search?.trim()
  if (!term) return {}

  const contains = { contains: term, mode: "insensitive" as const }
  return {
    OR: [
      { specialty: contains },
      { prcLicenseNumber: contains },
      { user: { email: contains } },
      { user: { name: contains } },
    ],
  }
}

/**
 * Map an approval state onto its Prisma filter.
 *
 * A profile is PENDING until an admin acts on it; a REJECTED profile is one
 * that carries a rejection reason, which is also how an approved doctor is
 * revoked.
 */
function approvalStatusWhere(
  status: DoctorApprovalStatus,
): Prisma.DoctorProfileWhereInput {
  if (status === "APPROVED") return { isApproved: true }
  if (status === "REJECTED") {
    return { isApproved: false, rejectionReason: { not: null } }
  }
  // PENDING — registered, but an admin has not acted on it yet.
  return { isApproved: false, rejectionReason: null }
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
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
    })
    if (!user) {
      throw new NotFoundException("User not found")
    }

    const existingProfile = await this.prisma.doctorProfile.findUnique({
      where: { userId },
    })

    // A rejected doctor may edit and resubmit their application (returns to
    // pending review). An existing pending/approved profile cannot be
    // re-registered — that must go through updateProfile (settings).
    if (
      existingProfile &&
      !existingProfile.isApproved &&
      existingProfile.rejectionReason
    ) {
      const resubmitted = await this.prisma.$transaction(async (tx) => {
        await tx.user.update({
          where: { id: userId },
          data: { role: "DOCTOR" },
        })

        return tx.doctorProfile.update({
          where: { id: existingProfile.id },
          data: {
            specialty: dto.specialty,
            prcLicenseNumber: dto.prcLicenseNumber,
            prcLicenseExpiry: new Date(dto.prcLicenseExpiry),
            philhealthAccreditation: dto.philhealthAccreditation ?? null,
            pdeaS2License: dto.pdeaS2License ?? null,
            pdeaS2Expiry: dto.pdeaS2Expiry ? new Date(dto.pdeaS2Expiry) : null,
            bio: dto.bio ?? null,
            clinicAddress: dto.clinicAddress ?? null,
            pricePerVisit: dto.pricePerVisit
              ? Number.parseFloat(dto.pricePerVisit)
              : 0,
            isApproved: false,
            isVerified: false,
            verifiedAt: null,
            rejectionReason: null,
          },
        })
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
    const existing = await this.prisma.doctorProfile.findUnique({
      where: { prcLicenseNumber: dto.prcLicenseNumber },
    })
    if (existing) {
      throw new ConflictException(
        "A doctor with this PRC license number is already registered",
      )
    }

    const profile = await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: { role: "DOCTOR" },
      })

      return tx.doctorProfile.create({
        data: {
          userId,
          specialty: dto.specialty,
          prcLicenseNumber: dto.prcLicenseNumber,
          prcLicenseExpiry: new Date(dto.prcLicenseExpiry),
          philhealthAccreditation: dto.philhealthAccreditation ?? null,
          pdeaS2License: dto.pdeaS2License ?? null,
          pdeaS2Expiry: dto.pdeaS2Expiry ? new Date(dto.pdeaS2Expiry) : null,
          bio: dto.bio ?? null,
          clinicAddress: dto.clinicAddress ?? null,
          pricePerVisit: dto.pricePerVisit
            ? Number.parseFloat(dto.pricePerVisit)
            : 0,
          isApproved: false,
        },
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
    const searchWhere = buildDoctorSearchWhere(filters?.search)
    const where: Prisma.DoctorProfileWhereInput = { ...searchWhere }
    if (filters?.status) {
      Object.assign(where, approvalStatusWhere(filters.status))
    }

    const [items, total, pendingCount, approvedCount, rejectedCount] =
      await Promise.all([
        this.prisma.doctorProfile.findMany({
          where,
          include: {
            user: {
              select: {
                id: true,
                name: true,
                email: true,
                image: true,
              },
            },
          },
          orderBy: { createdAt: "desc" },
          take: limit,
          skip: offset,
        }),
        this.prisma.doctorProfile.count({ where }),
        this.prisma.doctorProfile.count({
          where: { ...searchWhere, ...approvalStatusWhere("PENDING") },
        }),
        this.prisma.doctorProfile.count({
          where: { ...searchWhere, ...approvalStatusWhere("APPROVED") },
        }),
        this.prisma.doctorProfile.count({
          where: { ...searchWhere, ...approvalStatusWhere("REJECTED") },
        }),
      ])

    return {
      items: items.map((doctor) => this.serializeDoctor(doctor)),
      total,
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
    const expiryFilter = { prcLicenseExpiry: { gt: now } }
    const activeDoctorUser = {
      role: "DOCTOR" as const,
      OR: [{ banned: false }, { banExpires: { lte: now } }],
    }
    const where: Record<string, unknown> = {
      isApproved: true,
      ...expiryFilter,
      user: activeDoctorUser,
    }

    // Filter by specialty (case-insensitive partial match)
    if (filters?.specialty) {
      where.specialty = {
        contains: filters.specialty,
        mode: "insensitive",
      }
    }

    // Search across doctor name (via user relation) and specialty
    if (filters?.search) {
      const searchFilter = {
        contains: filters.search,
        mode: "insensitive" as const,
      }

      const searchOr = {
        OR: [{ specialty: searchFilter }, { user: { name: searchFilter } }],
      }

      if (filters.specialty) {
        // Combine specialty filter and search with AND — build a fresh
        // base object instead of referencing `where` to avoid circular
        // Prisma filter.
        where.AND = [
          {
            isApproved: true,
            specialty: where.specialty,
            ...expiryFilter,
          },
          searchOr,
        ]
        delete where.specialty
      } else {
        Object.assign(where, searchOr)
      }
    }

    // Determine orderBy
    let orderBy: Record<string, unknown> = { createdAt: "desc" }
    if (filters?.sort === "price") {
      orderBy = { pricePerVisit: "asc" }
    } else if (filters?.sort === "name") {
      orderBy = { user: { name: "asc" } }
    }

    const doctors = await this.prisma.doctorProfile.findMany({
      where,
      select: {
        ...PUBLIC_DOCTOR_SELECT,
        _count: {
          select: { reviews: true },
        },
      },
      orderBy,
      take: filters?.limit ?? 50,
      skip: filters?.offset ?? 0,
    })

    // Batch-fetch average ratings for all doctors in one query
    const doctorIds = doctors.map((d) => d.id)
    const ratingAggregates = await this.prisma.review.groupBy({
      by: ["doctorId"],
      where: { doctorId: { in: doctorIds } },
      _avg: { rating: true },
    })
    const avgRatingByDoctor = new Map(
      ratingAggregates.map((r) => [
        r.doctorId,
        Math.round((r._avg.rating || 0) * 10) / 10,
      ]),
    )

    const result = doctors.map((doctor) =>
      this.serializeDoctor({
        ...doctor,
        averageRating: avgRatingByDoctor.get(doctor.id) || 0,
        totalReviews: doctor._count.reviews,
        _count: undefined,
      }),
    )

    await this.cache.set(cacheKey, result, 120_000)
    return result
  }

  /**
   * Get a single doctor profile by ID.
   */
  async findById(id: string) {
    const profile = await this.prisma.doctorProfile.findFirst({
      where: {
        id,
        isApproved: true,
        prcLicenseExpiry: { gt: new Date() },
        user: {
          role: "DOCTOR",
          OR: [{ banned: false }, { banExpires: { lte: new Date() } }],
        },
      },
      select: {
        ...PUBLIC_DOCTOR_SELECT,
        _count: {
          select: { reviews: true },
        },
      },
    })
    if (!profile) {
      throw new NotFoundException(`Doctor profile "${id}" not found`)
    }

    // Aggregate average rating in DB
    const [ratingAggregate] = await this.prisma.review.groupBy({
      by: ["doctorId"],
      where: { doctorId: id },
      _avg: { rating: true },
    })

    const avgRating = ratingAggregate?._avg.rating || 0

    return this.serializeDoctor({
      ...profile,
      averageRating: Math.round(avgRating * 10) / 10,
      totalReviews: profile._count.reviews,
      _count: undefined,
    })
  }

  /**
   * Get a doctor profile by user ID.
   */
  async findByUserId(userId: string) {
    const profile = await this.prisma.doctorProfile.findUnique({
      where: { userId },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            image: true,
          },
        },
      },
    })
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
    const profile = await this.prisma.doctorProfile.findUnique({
      where: { userId },
    })
    if (!profile) {
      throw new NotFoundException("Doctor profile not found")
    }

    const data: Record<string, unknown> = {}
    if (dto.specialty !== undefined) data.specialty = dto.specialty
    if (dto.bio !== undefined) data.bio = dto.bio
    if (dto.clinicAddress !== undefined) data.clinicAddress = dto.clinicAddress
    if (dto.pricePerVisit !== undefined)
      data.pricePerVisit = Number.parseFloat(dto.pricePerVisit)

    return this.serializeDoctor(
      await this.prisma.doctorProfile.update({
        where: { userId },
        data,
        include: {
          user: {
            select: {
              id: true,
              name: true,
              email: true,
              image: true,
            },
          },
        },
      }),
    )
  }

  /**
   * Approve a doctor (admin action). Puts the doctor live for booking.
   * Approval and credential verification are separate concerns: approve
   * gates visibility, verify controls the patient-facing "Verified" badge.
   */
  async approve(id: string) {
    const profile = await this.prisma.doctorProfile.findUnique({
      where: { id },
    })
    if (!profile) {
      throw new NotFoundException(`Doctor profile "${id}" not found`)
    }
    await this.cache.invalidatePrefix("doctors:approved")
    return this.serializeDoctor(
      await this.prisma.doctorProfile.update({
        where: { id },
        data: { isApproved: true },
      }),
    )
  }

  /**
   * Reject / unapprove a doctor, optionally recording the reason the
   * application was rejected so the doctor can fix and resubmit.
   */
  async reject(id: string, reason?: string | null) {
    const profile = await this.prisma.doctorProfile.findUnique({
      where: { id },
    })
    if (!profile) {
      throw new NotFoundException(`Doctor profile "${id}" not found`)
    }
    await this.cache.invalidatePrefix("doctors:approved")
    return this.serializeDoctor(
      await this.prisma.doctorProfile.update({
        where: { id },
        data: {
          isApproved: false,
          rejectionReason: reason ?? null,
          // A rejection invalidates any prior credential verification.
          isVerified: false,
          verifiedAt: null,
        },
      }),
    )
  }

  /**
   * Mark a doctor's credentials as verified (admin checked the PRC license
   * against the official registry). Controls the patient-facing badge.
   */
  async verify(id: string) {
    const profile = await this.prisma.doctorProfile.findUnique({
      where: { id },
    })
    if (!profile) {
      throw new NotFoundException(`Doctor profile "${id}" not found`)
    }
    await this.cache.invalidatePrefix("doctors:approved")
    return this.serializeDoctor(
      await this.prisma.doctorProfile.update({
        where: { id },
        data: { isVerified: true, verifiedAt: new Date() },
      }),
    )
  }

  /**
   * Remove the credential-verified badge (e.g. verification was revoked).
   */
  async unverify(id: string) {
    const profile = await this.prisma.doctorProfile.findUnique({
      where: { id },
    })
    if (!profile) {
      throw new NotFoundException(`Doctor profile "${id}" not found`)
    }
    await this.cache.invalidatePrefix("doctors:approved")
    return this.serializeDoctor(
      await this.prisma.doctorProfile.update({
        where: { id },
        data: { isVerified: false, verifiedAt: null },
      }),
    )
  }
}
