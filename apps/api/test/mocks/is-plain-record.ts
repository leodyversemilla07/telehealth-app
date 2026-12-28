/**
 * Prisma's strict plain-record guard compares an object's prototype against
 * its own realm's Object.prototype. Jest loads Prisma's ESM runtime in a VM
 * realm, so plain JSON records created by the test realm are otherwise
 * mistaken for non-records. Keep the same semantics across realms.
 */
export function isPlainRecord(
  value: unknown,
): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false
  }
  const prototype = Object.getPrototypeOf(value)
  if (prototype === null || prototype === Object.prototype) return true
  return (
    Object.getPrototypeOf(prototype) === null &&
    (prototype as { constructor?: { name?: string } }).constructor?.name ===
      "Object"
  )
}
