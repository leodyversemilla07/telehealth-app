import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common"
import { SqlQueryError } from "@telehealth/db"
import { PrismaService } from "../prisma/prisma.service"

@Injectable()
export class ReviewsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Create a review for a completed appointment.
   * Only the patient who attended the appointment can leave a review.
   */
  async createReview(
    patientId: string,
    appointmentId: string,
    rating: number,
    comment?: string,
  ) {
    // Validate rating
    if (rating < 1 || rating > 5) {
      throw new BadRequestException("Rating must be between 1 and 5")
    }

    // Verify appointment exists and is completed
    const appointment = await this.prisma.orm.public.Appointment.where({
      id: appointmentId,
    })
      .include("reviews")
      .first()

    if (!appointment) {
      throw new NotFoundException("Appointment not found")
    }

    if (appointment.patientId !== patientId) {
      throw new ForbiddenException("You can only review your own appointments")
    }

    if (appointment.status !== "COMPLETED") {
      throw new BadRequestException("Can only review completed appointments")
    }

    if (appointment.reviews.length > 0) {
      throw new ConflictException("You have already reviewed this appointment")
    }

    try {
      return await this.prisma.orm.public.Review.include("patient", (patient) =>
        patient.select("id", "name", "email"),
      ).create({
        patientId,
        doctorId: appointment.doctorId,
        appointmentId,
        rating,
        comment: comment || null,
      })
    } catch (err: unknown) {
      // Handle race condition: two concurrent requests both pass the check above
      if (SqlQueryError.is(err) && err.sqlState === "23505") {
        throw new ConflictException(
          "You have already reviewed this appointment",
        )
      }
      throw err
    }
  }

  /**
   * Get all reviews for a doctor (public).
   */
  async getDoctorReviews(doctorId: string, limit = 50, offset = 0) {
    const [items, total, agg] = await Promise.all([
      // Public reviews intentionally omit the patient relation. Publishing a
      // patient's identity beside a doctor's specialty discloses a healthcare
      // relationship and is not required to display the review itself.
      this.prisma.orm.public.Review.where({ doctorId })
        .orderBy((review) => review.createdAt.desc())
        .limit(limit)
        .offset(offset)
        .all(),
      this.prisma.orm.public.Review.where({ doctorId }).aggregate((a) => ({
        count: a.count(),
      })),
      this.prisma.orm.public.Review.where({ doctorId }).aggregate((a) => ({
        avgRating: a.avg("rating"),
      })),
    ])

    return {
      items,
      total: total.count,
      limit,
      offset,
      averageRating: Math.round((agg.avgRating ?? 0) * 10) / 10,
    }
  }

  /**
   * Get reviews given by the current patient.
   */
  async getPatientReviews(patientId: string) {
    return this.prisma.orm.public.Review.where({ patientId })
      .include("doctor", (doctor) =>
        doctor.include("user", (user) =>
          user.select("id", "name", "image"),
        ),
      )
      .orderBy((review) => review.createdAt.desc())
      .all()
  }

  /**
   * Check if a patient has reviewed a specific appointment.
   */
  async hasReviewed(patientId: string, appointmentId: string) {
    const review = await this.prisma.orm.public.Review.where({
      patientId,
      appointmentId,
    }).first()
    return { hasReviewed: !!review, review }
  }
}
