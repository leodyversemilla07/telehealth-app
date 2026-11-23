"use client"

import { useEffect, useState } from "react"

/**
 * Debounce a rapidly-changing value (a search input, typically) so it can
 * drive a query key or a request parameter without firing a request on every
 * keystroke.
 *
 * The admin lists now filter and paginate on the server, so an undebounced
 * input would issue one request per character typed.
 */
export function useDebouncedValue<T>(value: T, delayMs = 300): T {
  const [debounced, setDebounced] = useState(value)

  useEffect(() => {
    const timer = setTimeout(() => setDebounced(value), delayMs)
    return () => clearTimeout(timer)
  }, [value, delayMs])

  return debounced
}
