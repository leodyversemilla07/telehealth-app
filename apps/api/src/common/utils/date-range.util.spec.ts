import {
  addCalendarDays,
  isEmptyRange,
  parsePhtDateRange,
  toPrismaDateFilter,
} from "./date-range.util"

describe("date-range.util", () => {
  describe("addCalendarDays", () => {
    it("should advance to the next calendar day", () => {
      expect(addCalendarDays("2026-11-22", 1)).toBe("2026-11-23")
    })

    it("should roll over a month boundary", () => {
      expect(addCalendarDays("2026-11-30", 1)).toBe("2026-12-01")
    })

    it("should roll over a year boundary", () => {
      expect(addCalendarDays("2026-12-31", 1)).toBe("2027-01-01")
    })

    it("should handle a leap day", () => {
      expect(addCalendarDays("2028-02-28", 1)).toBe("2028-02-29")
    })
  })

  describe("parsePhtDateRange", () => {
    it("should map the start of a PHT day to the previous UTC evening", () => {
      const range = parsePhtDateRange("2026-11-22")
      // 2026-11-22 00:00 PHT = 2026-11-21T16:00:00Z
      expect(range.gte?.toISOString()).toBe("2026-11-21T16:00:00.000Z")
      expect(range.lt).toBeUndefined()
    })

    it("should map the end of a PHT day to an exclusive UTC bound", () => {
      const range = parsePhtDateRange(undefined, "2026-11-22")
      // 2026-11-23 00:00 PHT = 2026-11-22T16:00:00Z
      expect(range.lt?.toISOString()).toBe("2026-11-22T16:00:00.000Z")
      expect(range.gte).toBeUndefined()
    })

    it("should cover the whole PHT day for a single-day range", () => {
      const range = parsePhtDateRange("2026-11-22", "2026-11-22")
      expect(range.gte?.toISOString()).toBe("2026-11-21T16:00:00.000Z")
      expect(range.lt?.toISOString()).toBe("2026-11-22T16:00:00.000Z")
      // The range must span exactly 24 hours.
      expect((range.lt?.getTime() ?? 0) - (range.gte?.getTime() ?? 0)).toBe(
        24 * 60 * 60 * 1000,
      )
    })

    it("should return an empty range when no bounds are given", () => {
      expect(parsePhtDateRange()).toEqual({})
      expect(isEmptyRange(parsePhtDateRange())).toBe(true)
    })
  })

  describe("toPrismaDateFilter", () => {
    it("should return undefined for an unbounded range", () => {
      expect(toPrismaDateFilter({})).toBeUndefined()
    })

    it("should carry both bounds when present", () => {
      const filter = toPrismaDateFilter(
        parsePhtDateRange("2026-11-22", "2026-11-22"),
      )
      expect(filter).toEqual({
        gte: new Date("2026-11-21T16:00:00.000Z"),
        lt: new Date("2026-11-22T16:00:00.000Z"),
      })
    })

    it("should carry only the lower bound when the range is open-ended", () => {
      const filter = toPrismaDateFilter(parsePhtDateRange("2026-11-22"))
      expect(filter).toEqual({
        gte: new Date("2026-11-21T16:00:00.000Z"),
      })
    })
  })
})
