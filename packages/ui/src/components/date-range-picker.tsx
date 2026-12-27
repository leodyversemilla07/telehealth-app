"use client"

import { Calendar } from "@workspace/ui/components/calendar"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@workspace/ui/components/popover"
import { cn } from "@workspace/ui/lib/utils"
import { format, isValid, parseISO } from "date-fns"
import { CalendarIcon } from "lucide-react"
import * as React from "react"

export interface DateRangePickerProps {
  from?: string // YYYY-MM-DD
  to?: string // YYYY-MM-DD
  onChange?: (range: { from?: string; to?: string }) => void
  placeholder?: string
  className?: string
  disabled?: boolean
  id?: string
}

function parseDateValue(value?: string) {
  if (!value) return null
  const parsed = parseISO(value)
  return isValid(parsed) ? parsed : null
}

export function DateRangePicker({
  from,
  to,
  onChange,
  placeholder = "Pick a date range",
  className,
  disabled,
  id,
}: DateRangePickerProps) {
  const fromDate = React.useMemo(() => parseDateValue(from), [from])
  const toDate = React.useMemo(() => parseDateValue(to), [to])

  const displayLabel = React.useMemo(() => {
    if (!fromDate) return null
    if (toDate) {
      return `${format(fromDate, "MMM d, yyyy")} – ${format(toDate, "MMM d, yyyy")}`
    }
    return format(fromDate, "MMM d, yyyy")
  }, [fromDate, toDate])

  const calendarValue: [string, string] | null =
    fromDate && toDate && from && to ? [from, to] : null
  const defaultMonth = from?.slice(0, 7) ?? to?.slice(0, 7)

  return (
    <Popover>
      <PopoverTrigger
        id={id}
        disabled={disabled}
        className={cn(
          "w-full justify-start text-left font-normal bg-muted/10 border border-border/60 h-9 px-3 rounded-xl flex items-center hover:bg-muted/10 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 text-sm",
          !displayLabel && "text-muted-foreground",
          className,
        )}
      >
        <CalendarIcon className="mr-2 h-4 w-4 shrink-0 text-muted-foreground" />
        {displayLabel ?? <span>{placeholder}</span>}
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <Calendar
          mode="range"
          defaultMonth={defaultMonth}
          value={calendarValue}
          onValueChange={(next) => {
            if (!onChange) return
            if (Array.isArray(next) && next.length === 2) {
              onChange({ from: next[0], to: next[1] })
            } else {
              onChange({})
            }
          }}
          months={2}
        />
      </PopoverContent>
    </Popover>
  )
}
