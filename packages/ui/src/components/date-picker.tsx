"use client"

import { Calendar } from "@workspace/ui/components/calendar"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@workspace/ui/components/popover"
import { cn } from "cn"
import { format, isValid, parseISO } from "date-fns"
import { CalendarIcon } from "lucide-react"
import * as React from "react"

export interface DatePickerProps {
  value?: string // YYYY-MM-DD
  onChange?: (value: string) => void
  placeholder?: string
  min?: string // YYYY-MM-DD
  max?: string // YYYY-MM-DD
  /** Earliest selectable year in the month/year dropdown (default: min's year, else current year - 1) */
  fromYear?: number
  /** Latest selectable year in the month/year dropdown (default: max's year, else current year + 20) */
  toYear?: number
  className?: string
  disabled?: boolean
  id?: string
}

function parseDateValue(value?: string) {
  if (!value) return null
  const parsed = parseISO(value)
  return isValid(parsed) ? parsed : null
}

export function DatePicker({
  value,
  onChange,
  placeholder = "Select date",
  min,
  max,
  fromYear,
  toYear,
  className,
  disabled,
  id,
}: DatePickerProps) {
  const [open, setOpen] = React.useState(false)
  const dateValue = React.useMemo(() => parseDateValue(value), [value])
  const minDate = React.useMemo(() => parseDateValue(min), [min])
  const maxDate = React.useMemo(() => parseDateValue(max), [max])

  const today = new Date()
  const resolvedFromYear =
    fromYear ?? (minDate ? minDate.getFullYear() : today.getFullYear() - 1)
  const resolvedToYear =
    toYear ?? (maxDate ? maxDate.getFullYear() : today.getFullYear() + 20)

  // The month/year dropdown derives its range from the calendar bounds.
  const calendarMin = min ?? `${resolvedFromYear}-01-01`
  const calendarMax = max ?? `${resolvedToYear}-12-31`

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        id={id}
        disabled={disabled}
        className={cn(
          "w-full justify-start text-left font-normal bg-muted/10 border border-border/60 h-9 px-3 rounded-xl flex items-center hover:bg-muted/10 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 text-sm",
          !value && "text-muted-foreground",
          className,
        )}
      >
        <CalendarIcon className="mr-2 h-4 w-4 text-muted-foreground shrink-0" />
        {dateValue ? format(dateValue, "PPP") : <span>{placeholder}</span>}
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <Calendar
          mode="single"
          captionLayout="dropdown"
          min={calendarMin}
          max={calendarMax}
          value={dateValue ? value : null}
          onValueChange={(next) => {
            if (typeof next === "string") {
              onChange?.(next)
              setOpen(false)
            }
          }}
        />
      </PopoverContent>
    </Popover>
  )
}
