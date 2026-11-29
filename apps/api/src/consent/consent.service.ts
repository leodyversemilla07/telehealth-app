import { Injectable } from "@nestjs/common"
import { PrismaService } from "../prisma/prisma.service"
import type { ConsentExportOutput } from "./consent.contracts"

@Injectable()
export class ConsentService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Record a consent action (privacy policy, data sharing, recording, etc.).
   */
  async recordConsent(
    userId: string,
    consentType: string,
    granted: boolean,
    ipAddress?: string | null,
  ) {
    return this.prisma.consentLog.create({
      data: {
        userId,
        consentType,
        granted,
        ipAddress: ipAddress ?? null,
      },
    })
  }

  /**
   * Check if a user has granted a specific consent type.
   */
  async hasConsented(userId: string, consentType: string): Promise<boolean> {
    const latest = await this.prisma.consentLog.findFirst({
      where: { userId, consentType },
      orderBy: { createdAt: "desc" },
    })
    if (latest) return latest.granted

    if (consentType === "privacy_policy") {
      const user = await this.prisma.user.findUnique({
        where: { id: userId },
        select: { privacyPolicyAcceptedAt: true },
      })
      return user?.privacyPolicyAcceptedAt != null
    }

    return false
  }

  /**
   * Get all consent logs for a user.
   */
  async getUserConsents(userId: string) {
    const [logs, user] = await Promise.all([
      this.prisma.consentLog.findMany({
        where: { userId },
        orderBy: { createdAt: "desc" },
      }),
      this.prisma.user.findUnique({
        where: { id: userId },
        select: {
          privacyPolicyAcceptedAt: true,
          privacyPolicyVersion: true,
        },
      }),
    ])

    if (
      user?.privacyPolicyAcceptedAt &&
      !logs.some((log) => log.consentType === "privacy_policy")
    ) {
      return [
        {
          id: `signup-privacy-${userId}`,
          userId,
          consentType: "privacy_policy",
          granted: true,
          appointmentId: null,
          policyVersion: user.privacyPolicyVersion,
          ipAddress: null,
          createdAt: user.privacyPolicyAcceptedAt,
        },
        ...logs,
      ]
    }

    return logs
  }

  /**
   * Export the user's consent history as a downloadable file.
   *
   * The export is generated server-side so every client gets the same
   * format: JSON for machine use, CSV for spreadsheets and regulators.
   */
  async exportHistory(
    userId: string,
    format: "json" | "csv",
  ): Promise<ConsentExportOutput> {
    const logs = await this.getUserConsents(userId)
    const generatedAt = new Date().toISOString()
    const records = logs.map((log) => ({
      id: log.id,
      consentType: log.consentType,
      granted: log.granted,
      scope: log.appointmentId ? "appointment" : "account",
      appointmentId: log.appointmentId ?? null,
      noticeVersion: log.policyVersion ?? null,
      recordedAt:
        log.createdAt instanceof Date
          ? log.createdAt.toISOString()
          : String(log.createdAt),
      ipAddress: log.ipAddress ?? null,
    }))

    const stamp = generatedAt.slice(0, 10)
    if (format === "csv") {
      return {
        filename: `consent-history-${stamp}.csv`,
        mimeType: "text/csv;charset=utf-8",
        content: toCsv(records),
        recordCount: records.length,
        generatedAt,
      }
    }

    return {
      filename: `consent-history-${stamp}.json`,
      mimeType: "application/json;charset=utf-8",
      content: JSON.stringify(
        {
          generatedAt,
          recordCount: records.length,
          records,
        },
        null,
        2,
      ),
      recordCount: records.length,
      generatedAt,
    }
  }
}

/** CSV cell escaping (RFC 4180). */
function csvCell(value: unknown): string {
  if (value === null || value === undefined) return ""
  const text = String(value)
  if (/[",\n\r]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`
  }
  return text
}

/** Serialize the export records as CSV with a header row. */
function toCsv(records: Array<Record<string, unknown>>): string {
  const columns = [
    "id",
    "consentType",
    "granted",
    "scope",
    "appointmentId",
    "noticeVersion",
    "recordedAt",
    "ipAddress",
  ]
  const header = columns.join(",")
  const rows = records.map((record) =>
    columns.map((column) => csvCell(record[column])).join(","),
  )
  return [header, ...rows].join("\n")
}
