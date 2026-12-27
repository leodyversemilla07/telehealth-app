"use client"

import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card"
import { DateRangePicker } from "@workspace/ui/components/date-range-picker"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@workspace/ui/components/empty"
import { Input } from "@workspace/ui/components/input"
import {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from "@workspace/ui/components/pagination"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select"
import { Skeleton } from "@workspace/ui/components/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@workspace/ui/components/table"
import {
  Calendar,
  CalendarPlus,
  CalendarX,
  CheckCircle2,
  Clock,
  FileText,
  LogIn,
  LogOut,
  Pill,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserX,
  XCircle,
} from "lucide-react"
import { useEffect, useState } from "react"
import { ErrorAlert } from "@/components/error-alert"
import { useAuditLogs } from "@/hooks/use-admin"
import { getPageItems } from "@/lib/page-items"
import { useDebouncedValue } from "@/lib/use-debounced-value"

const PAGE_SIZE_OPTIONS = [10, 25, 50] as const

const ACTION_CONFIG: Record<
  string,
  { icon: typeof LogIn; color: string; bg: string }
> = {
  "User Login": {
    icon: LogIn,
    color: "text-success",
    bg: "bg-success/10 border-success/20",
  },
  "User Login Failed": {
    icon: ShieldAlert,
    color: "text-destructive",
    bg: "bg-destructive/10 border-destructive/20",
  },
  "User Logout": {
    icon: LogOut,
    color: "text-muted-foreground",
    bg: "bg-muted/30 border-border/40",
  },
  "Security Update": {
    icon: ShieldCheck,
    color: "text-info",
    bg: "bg-info/10 border-info/20",
  },
  "Doctor Approved": {
    icon: UserCheck,
    color: "text-success",
    bg: "bg-success/10 border-success/20",
  },
  "Rejected doctor": {
    icon: UserX,
    color: "text-destructive",
    bg: "bg-destructive/10 border-destructive/20",
  },
  "Booked appointment": {
    icon: CalendarPlus,
    color: "text-info",
    bg: "bg-info/10 border-info/20",
  },
  "Appointment status": {
    icon: CheckCircle2,
    color: "text-success",
    bg: "bg-success/10 border-success/20",
  },
  "Cancelled appointment": {
    icon: XCircle,
    color: "text-destructive",
    bg: "bg-destructive/10 border-destructive/20",
  },
  "Rescheduled appointment": {
    icon: Calendar,
    color: "text-warning",
    bg: "bg-warning/10 border-warning/20",
  },
  "Created consultation": {
    icon: FileText,
    color: "text-accent-foreground",
    bg: "bg-accent/10 border-accent/20",
  },
  "Added prescription": {
    icon: Pill,
    color: "text-info",
    bg: "bg-info/10 border-info/20",
  },
  "Updated availability": {
    icon: Calendar,
    color: "text-success",
    bg: "bg-success/10 border-success/20",
  },
  "Created time-off": {
    icon: CalendarX,
    color: "text-warning",
    bg: "bg-warning/10 border-warning/20",
  },
  "Deleted time-off": {
    icon: Trash2,
    color: "text-destructive",
    bg: "bg-destructive/10 border-destructive/20",
  },
}

function getActionConfig(action: string) {
  for (const [key, config] of Object.entries(ACTION_CONFIG)) {
    if (action.includes(key)) return config
  }
  return {
    icon: Clock,
    color: "text-muted-foreground",
    bg: "bg-muted/30 border-border/40",
  }
}

export default function AdminAuditLogsPage() {
  const [searchInput, setSearchInput] = useState("")
  // Debounced so a request is not fired on every keystroke.
  const search = useDebouncedValue(searchInput.trim(), 300)
  const [dateRange, setDateRange] = useState<{ from?: string; to?: string }>({})
  const [page, setPage] = useState(0)
  const [pageSize, setPageSize] = useState<number>(10)

  // Filtering and pagination happen on the server: the audit trail is the
  // record of every security event, so it has to be searchable across the
  // whole history — not just the first page of it.
  const { data, isPending, error, isFetching } = useAuditLogs({
    limit: pageSize,
    offset: page * pageSize,
    search: search || undefined,
    from: dateRange.from || undefined,
    to: dateRange.to || undefined,
  })

  const logs = data?.items ?? []
  const total = data?.total ?? 0

  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const safePage = Math.min(page, totalPages - 1)
  const pageItems = getPageItems(safePage + 1, totalPages)

  // Keep the current page inside the result set.
  useEffect(() => {
    if (page !== safePage) setPage(safePage)
  }, [page, safePage])

  /** A new filter means a new result set — start from the first page. */
  function handleSearchChange(value: string) {
    setSearchInput(value)
    setPage(0)
  }

  function handleDateRangeChange(range: { from?: string; to?: string }) {
    setDateRange(range)
    setPage(0)
  }

  return (
    <div className="flex h-full flex-1 flex-col gap-4 rounded-xl">
      <Card>
        <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="text-2xl font-bold tracking-tight text-foreground">
              Audit Logs
            </CardTitle>
            <CardDescription className="mt-1 text-sm">
              Track all authentication, user management, appointments,
              consultations, and schedule changes across the platform.
            </CardDescription>
          </div>
        </CardHeader>
      </Card>

      {/* Stats bar */}
      <div className="flex flex-col flex-wrap items-start justify-between gap-3 rounded-xl border border-border/40 bg-card p-4 shadow-sm sm:flex-row sm:items-center">
        <div className="flex w-full flex-col gap-3 sm:max-w-xl sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <label htmlFor="admin-audit-search" className="sr-only">
              Search audit logs by action, email, or reason
            </label>
            <Search
              aria-hidden="true"
              className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground"
            />
            <Input
              id="admin-audit-search"
              type="search"
              placeholder="Search action, email, or reason..."
              value={searchInput}
              onChange={(e) => handleSearchChange(e.target.value)}
              className="pl-9 bg-muted/20"
            />
          </div>
          <div className="w-full sm:w-72">
            <DateRangePicker
              from={dateRange.from}
              to={dateRange.to}
              onChange={handleDateRangeChange}
              placeholder="Filter by date range"
            />
          </div>
        </div>
        <div className="flex items-center gap-3 text-xs font-medium text-muted-foreground">
          <span>
            Showing: <strong className="text-foreground">{total}</strong> events
          </span>
          {(searchInput || dateRange.from) && (
            <Button
              variant="ghost"
              size="sm"
              className="h-6 text-xs"
              onClick={() => {
                handleSearchChange("")
                handleDateRangeChange({})
              }}
            >
              Clear all
            </Button>
          )}
        </div>
      </div>

      {isPending && (
        <div className="space-y-4 rounded-xl border border-border/45 bg-card p-6">
          {Array.from({ length: 5 }).map((_, i) => (
            <div
              key={i}
              className="flex items-center gap-4 border-b border-border/10 py-2 last:border-0"
            >
              <Skeleton className="size-8 rounded-lg" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-4 w-40" />
                <Skeleton className="h-3 w-56" />
              </div>
              <Skeleton className="h-3 w-24" />
            </div>
          ))}
        </div>
      )}

      {error && (
        <ErrorAlert
          title="Failed to retrieve audit logs"
          description={error.message}
        />
      )}

      {!isPending && !error && logs.length === 0 && (
        <Empty className="py-12">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Clock className="h-4 w-4" />
            </EmptyMedia>
            <EmptyTitle>No logs found</EmptyTitle>
            <EmptyDescription>
              {searchInput
                ? `No results for "${searchInput}"`
                : "No audit events recorded yet."}
            </EmptyDescription>
          </EmptyHeader>
          {searchInput && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => handleSearchChange("")}
            >
              Clear search
            </Button>
          )}
        </Empty>
      )}

      {!isPending && !error && logs.length > 0 && (
        <>
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-sm font-bold">
                <Clock className="h-4 w-4 text-primary" />
                Audit Events
              </CardTitle>
              <CardDescription className="text-xs">
                Showing {logs.length} of {total} events
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="hidden md:block">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-[60px]">Type</TableHead>
                      <TableHead>Action</TableHead>
                      <TableHead className="hidden md:table-cell">
                        Actor
                      </TableHead>
                      <TableHead className="hidden md:table-cell">
                        Target
                      </TableHead>
                      <TableHead className="hidden md:table-cell">
                        Reason
                      </TableHead>
                      <TableHead className="text-right">Time</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {logs.map((log) => {
                      const config = getActionConfig(log.action)
                      const Icon = config.icon
                      return (
                        <TableRow key={log.id}>
                          <TableCell>
                            <div
                              className={`flex size-8 items-center justify-center rounded-lg border ${config.bg}`}
                            >
                              <Icon className={`h-4 w-4 ${config.color}`} />
                            </div>
                          </TableCell>
                          <TableCell>
                            <Badge variant="outline" className="font-medium">
                              {log.action}
                            </Badge>
                          </TableCell>
                          <TableCell className="hidden md:table-cell text-sm text-muted-foreground">
                            {log.actorEmail}
                          </TableCell>
                          <TableCell className="hidden md:table-cell text-sm text-muted-foreground">
                            {log.targetEmail || "—"}
                          </TableCell>
                          <TableCell className="hidden max-w-[200px] truncate md:table-cell text-sm text-muted-foreground">
                            {log.reason || "—"}
                          </TableCell>
                          <TableCell className="whitespace-nowrap text-right text-sm text-muted-foreground">
                            {log.timestamp.toLocaleString("en-PH", {
                              timeZone: "Asia/Manila",
                            })}
                          </TableCell>
                        </TableRow>
                      )
                    })}
                  </TableBody>
                </Table>
              </div>
              <div className="space-y-3 md:hidden">
                {logs.map((log) => {
                  const config = getActionConfig(log.action)
                  const Icon = config.icon
                  return (
                    <article
                      key={log.id}
                      className="space-y-2 rounded-lg border border-border/60 p-3"
                    >
                      <div className="flex items-start gap-2">
                        <div
                          className={`flex size-8 shrink-0 items-center justify-center rounded-lg border ${config.bg}`}
                        >
                          <Icon className={`h-4 w-4 ${config.color}`} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <Badge
                            variant="outline"
                            className="max-w-full font-medium"
                          >
                            <span className="truncate">{log.action}</span>
                          </Badge>
                          <p className="mt-1 break-all text-xs text-muted-foreground">
                            {log.actorEmail}
                          </p>
                        </div>
                      </div>
                      {log.targetEmail ? (
                        <p className="break-all text-xs text-muted-foreground">
                          <span className="font-medium text-foreground">
                            Target:{" "}
                          </span>
                          {log.targetEmail}
                        </p>
                      ) : null}
                      {log.reason ? (
                        <p className="break-words text-xs text-muted-foreground">
                          {log.reason}
                        </p>
                      ) : null}
                      <p className="text-xs text-muted-foreground">
                        {log.timestamp.toLocaleString("en-PH", {
                          timeZone: "Asia/Manila",
                        })}
                      </p>
                    </article>
                  )
                })}
              </div>
            </CardContent>
          </Card>

          {/* Pagination (shadcn) */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/40 bg-card px-4 py-3">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <span className="hidden sm:inline">Rows per page:</span>
              <Select
                value={String(pageSize)}
                onValueChange={(value) => {
                  setPageSize(Number(value))
                  setPage(0)
                }}
              >
                <SelectTrigger
                  id="rows-per-page"
                  aria-label="Rows per page"
                  className="h-7 w-20 text-xs"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent align="start">
                  <SelectGroup>
                    {PAGE_SIZE_OPTIONS.map((size) => (
                      <SelectItem key={size} value={String(size)}>
                        {size}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>
            <span aria-live="polite" className="text-xs text-muted-foreground">
              Page {safePage + 1} of {totalPages}
              <span className="mx-2 hidden sm:inline">·</span>
              <span className="hidden sm:inline">{total} total</span>
              {isFetching && (
                <span className="ml-2 text-[10px] uppercase tracking-wide">
                  Updating…
                </span>
              )}
            </span>
            <Pagination className="mx-0 w-auto">
              <PaginationContent>
                <PaginationItem>
                  <PaginationPrevious
                    text=""
                    onClick={() => setPage((p) => Math.max(0, p - 1))}
                    aria-disabled={safePage === 0 || undefined}
                    className="aria-disabled:pointer-events-none aria-disabled:opacity-50"
                  />
                </PaginationItem>
                {pageItems.map((item) =>
                  item === "start-ellipsis" || item === "end-ellipsis" ? (
                    <PaginationItem key={item}>
                      <PaginationEllipsis />
                    </PaginationItem>
                  ) : (
                    <PaginationItem key={item}>
                      <PaginationLink
                        isActive={item === safePage + 1}
                        onClick={() => setPage(item - 1)}
                      >
                        {item}
                      </PaginationLink>
                    </PaginationItem>
                  ),
                )}
                <PaginationItem>
                  <PaginationNext
                    text=""
                    onClick={() =>
                      setPage((p) => Math.min(totalPages - 1, p + 1))
                    }
                    aria-disabled={safePage >= totalPages - 1 || undefined}
                    className="aria-disabled:pointer-events-none aria-disabled:opacity-50"
                  />
                </PaginationItem>
              </PaginationContent>
            </Pagination>
          </div>
        </>
      )}
    </div>
  )
}
