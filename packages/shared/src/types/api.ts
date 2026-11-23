/**
 * The REST error envelope (SRS NFR-REL-03 / Appendix C).
 *
 * This is the only response shape that is genuinely shared between the
 * API and the web client. Success envelopes are NOT shared: the REST
 * endpoints return their payload directly (no `data` wrapper), and the
 * paginated ones return `{ items, total, limit, offset }` — the shape
 * declared by `PaginatedResponse` in the API's common DTOs.
 */
export type ApiErrorResponse = {
  statusCode: number
  message: string
  /** Human-readable description (SRS NFR-REL-03 envelope). */
  error?: string
  /** Machine-readable SRS Appendix C code, e.g. "CANCELLATION_WINDOW". */
  code?: string
  /** Optional structured details (validation constraints, context, etc.). */
  details?: unknown
}
