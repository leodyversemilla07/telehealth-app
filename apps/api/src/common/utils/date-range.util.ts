import { phtToUTC } from "@workspace/shared"

/**
 * A half-open UTC instant range derived from PHT calendar days.
 *
 * `gte` is the start of the `from` day (00:00 PHT) and `lt` is the start of
 * the day AFTER `to` (00:00 PHT). The upper bound is exclusive so every
 * instant inside the `to` day is covered — an inclusive "23:59:59" bound
 * would drop the last fraction of a second.
 */
export interface PhtDateRange {
  gte?: Date
  lt?: Date
}

/**
 * Add calendar days to a YYYY-MM-DD string.
 *
 * Pure calendar arithmetic on the date portion — deliberately done in UTC so
 * the result never shifts a day because of the host timezone.
 */
export function addCalendarDays(dateStr: string, days: number): string {
  const d = new Date(`${dateStr}T00:00:00.000Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

/**
 * Convert a `from`/`to` pair of PHT calendar days (YYYY-MM-DD) into a UTC
 * instant range suitable for Prisma date filters.
 *
 * The admin UI reports dates in PHT (SRS §5.1: "All times displayed in
 * Philippine Standard Time (UTC+8)"), so a range the admin reads as
 * "2026-11-22" must cover that whole PHT day — not the equivalent UTC day,
 * which would be off by eight hours.
 */
export function parsePhtDateRange(from?: string, to?: string): PhtDateRange {
  const range: PhtDateRange = {}
  if (from) range.gte = phtToUTC(from, "00:00")
  if (to) range.lt = phtToUTC(addCalendarDays(to, 1), "00:00")
  return range
}

/**
 * True when the range has no bounds (i.e. "everything").
 */
export function isEmptyRange(range: PhtDateRange): boolean {
  return range.gte === undefined && range.lt === undefined
}

/**
 * Spread an instant range into a Prisma date filter object.
 * Returns undefined when the range is unbounded so callers can omit the
 * filter entirely instead of sending an empty `{}`.
 */
export function toPrismaDateFilter(
  range: PhtDateRange,
): { gte?: Date; lt?: Date } | undefined {
  if (isEmptyRange(range)) return undefined
  return {
    ...(range.gte ? { gte: range.gte } : {}),
    ...(range.lt ? { lt: range.lt } : {}),
  }
}
