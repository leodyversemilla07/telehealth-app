"use client"

import { Calendar } from "@workspace/ui/components/calendar"
import { Input } from "@workspace/ui/components/input"
import { Label } from "@workspace/ui/components/label"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@workspace/ui/components/popover"
import { cn } from "@workspace/ui/lib/utils"
import { format, isValid, parseISO } from "date-fns"
import { CalendarIcon, Clock } from "lucide-react"
import * as React from "react"

export interface DateTimePickerProps {
  /** ISO-8601 datetime string (YYYY-MM-DDTHH:mm) */
  value?: string
  onChange?: (value: string) => void
  /** ISO-8601 minimum datetime (YYYY-MM-DDTHH:mm) */
  min?: string
  placeholder?: string
  className?: string
  disabled?: boolean
  id?: string
}

function parseDateTimeValue(value?: string) {
  if (!value) return { date: null, time: "00:00" }
  const parsed = parseISO(value)
  if (!isValid(parsed)) return { date: null, time: "00:00" }
  return {
    date: format(parsed, "yyyy-MM-dd"),
    time: format(parsed, "HH:mm"),
  }
}

export function DateTimePicker({
  value,
  onChange,
  min,
  placeholder = "Pick date & time",
  className,
  disabled,
  id,
}: DateTimePickerProps) {
  const [open, setOpen] = React.useState(false)

  const parsed = React.useMemo(() => parseDateTimeValue(value), [value])

  const minDate = React.useMemo(() => {
    if (!min) return undefined
    const parsedMin = parseISO(min)
    return isValid(parsedMin) ? format(parsedMin, "yyyy-MM-dd") : undefined
  }, [min])

  const handleDaySelect = (day: string) => {
    onChange?.(`${day}T${parsed.time}`)
  }

  const handleTimeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!parsed.date) return
    onChange?.(`${parsed.date}T${e.target.value}`)
  }

  const displayDate = React.useMemo(() => {
    if (!parsed.date) return null
    return format(parseISO(parsed.date), "MMM d, yyyy")
  }, [parsed.date])

  const displayLabel = displayDate
    ? `${displayDate} at ${parsed.time}`
    : null

  return (
    <Popover open={open} onOpenChange={setOpen}>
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
          mode="single"
          min={minDate}
          value={parsed.date}
          onValueChange={(next) => {
            if (typeof next === "string") handleDaySelect(next)
          }}
        />
        {/* Time picker row */}
        <div className="border-t border-border/30 p-3 flex items-center gap-2">
          <Clock className="h-4 w-4 text-muted-foreground shrink-0" />
          <Label className="text-xs text-muted-foreground font-medium shrink-0">
            Time
          </Label>
          <Input
            type="time"
            value={parsed.time}
            onChange={handleTimeChange}
            className="h-8 text-sm w-full"
            disabled={!parsed.date}
          />
        </div>
      </PopoverContent>
    </Popover>
  )
}
