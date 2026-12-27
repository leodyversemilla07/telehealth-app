"use client"

import { Avatar, AvatarFallback } from "@workspace/ui/components/avatar"
import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/dialog"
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
import { Spinner } from "@workspace/ui/components/spinner"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@workspace/ui/components/table"
import { Textarea } from "@workspace/ui/components/textarea"
import { toast } from "@workspace/ui/components/toast"
import {
  CheckCircle,
  Clock,
  Mail,
  Search,
  ShieldCheck,
  ShieldOff,
  Stethoscope,
  Users,
  XCircle,
} from "lucide-react"
import { useEffect, useState } from "react"
import { ErrorAlert } from "@/components/error-alert"
import {
  useAdminDoctors,
  useApproveDoctor,
  useRejectDoctor,
  useSetDoctorVerification,
  useUnverifyDoctor,
} from "@/hooks/use-admin"
import { getPageItems } from "@/lib/page-items"
import { useDebouncedValue } from "@/lib/use-debounced-value"

const STATUS_FILTERS = ["ALL", "PENDING", "APPROVED", "REJECTED"] as const
const PAGE_SIZE_OPTIONS = [10, 25, 50] as const

type StatusFilter = (typeof STATUS_FILTERS)[number]

interface DoctorProfile {
  id: string
  userId: string
  specialty: string
  prcLicenseNumber: string
  prcLicenseExpiry: Date
  philhealthAccreditation: string | null
  bio: string | null
  clinicAddress: string | null
  pricePerVisit: number | string
  isApproved: boolean
  isVerified: boolean
  rejectionReason: string | null
  createdAt: Date
  user: {
    id: string
    name: string | null
    email: string
    image: string | null
  } | null
}

export default function AdminDoctorsPage() {
  const [searchInput, setSearchInput] = useState("")
  // Debounced so a request is not fired on every keystroke.
  const search = useDebouncedValue(searchInput.trim(), 300)
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("ALL")
  const [page, setPage] = useState(0)
  const [pageSize, setPageSize] = useState<number>(10)

  // Filtering and pagination happen on the server: a doctor waiting for
  // approval must stay visible no matter how many profiles exist.
  const { data, isPending, error, isFetching } = useAdminDoctors({
    limit: pageSize,
    offset: page * pageSize,
    search: search || undefined,
    status: statusFilter === "ALL" ? undefined : statusFilter,
  })

  const doctors: DoctorProfile[] = data?.items ?? []
  const total = data?.total ?? 0
  const statusCounts = data?.statusCounts ?? {
    PENDING: 0,
    APPROVED: 0,
    REJECTED: 0,
  }
  // Counts for the search term alone — the status filter must not hide the
  // size of the other buckets.
  const totalDoctors =
    statusCounts.PENDING + statusCounts.APPROVED + statusCounts.REJECTED

  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const safePage = Math.min(page, totalPages - 1)
  const pageItems = getPageItems(safePage + 1, totalPages)

  // Keep the current page inside the result set (e.g. after an approval).
  useEffect(() => {
    if (page !== safePage) setPage(safePage)
  }, [page, safePage])

  /** A new filter means a new result set — start from the first page. */
  function handleSearchChange(value: string) {
    setSearchInput(value)
    setPage(0)
  }

  function handleStatusFilterChange(status: StatusFilter) {
    setStatusFilter(status)
    setPage(0)
  }

  const approveMutation = useApproveDoctor()
  const rejectMutation = useRejectDoctor()
  const verifyMutation = useSetDoctorVerification()
  const unverifyMutation = useUnverifyDoctor()

  const doctorLabel = (id: string) => {
    const doc = doctors.find((d) => d.id === id)
    return doc?.user?.name || doc?.user?.email || "Doctor"
  }

  // Reject-reason dialog state
  const [rejectTarget, setRejectTarget] = useState<DoctorProfile | null>(null)
  const [rejectReason, setRejectReason] = useState("")
  const [rejecting, setRejecting] = useState(false)

  async function confirmReject() {
    if (!rejectTarget) return
    setRejecting(true)
    try {
      await rejectMutation.mutateAsync(
        {
          id: rejectTarget.id,
          reason: rejectReason.trim() || undefined,
        },
        {
          onSuccess: () => {
            toast({
              title: `${doctorLabel(rejectTarget.id)} rejected`,
              type: "success",
            })
          },
          onError: (err: { message?: string }) => {
            toast({
              title: err.message || "Failed to reject doctor",
              type: "error",
            })
          },
        },
      )
      setRejectTarget(null)
      setRejectReason("")
    } catch {
      // toast already shown by mutation
    } finally {
      setRejecting(false)
    }
  }

  const statusCountFor = (status: StatusFilter) =>
    status === "ALL" ? totalDoctors : statusCounts[status]

  return (
    <div className="flex h-full flex-1 flex-col gap-4 rounded-xl">
      <Card>
        <CardHeader>
          <CardTitle className="text-2xl font-bold tracking-tight text-foreground">
            Doctor Verification
          </CardTitle>
          <CardDescription className="text-sm">
            Review and approve licensed doctors after verifying their PRC
            credentials.
          </CardDescription>
        </CardHeader>
      </Card>

      {/* Stats bar */}
      <div className="flex flex-col items-center justify-between gap-4 rounded-xl border border-border/40 bg-card p-4 shadow-sm sm:flex-row">
        <div className="relative w-full sm:max-w-xs">
          <label htmlFor="admin-doctor-search" className="sr-only">
            Search doctors by name, email, or specialty
          </label>
          <Search
            aria-hidden="true"
            className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground"
          />
          <Input
            id="admin-doctor-search"
            type="search"
            placeholder="Search by name, email, or specialty..."
            value={searchInput}
            onChange={(e) => handleSearchChange(e.target.value)}
            className="pl-9 bg-muted/20"
          />
        </div>
        <div className="flex items-center gap-3 text-xs font-medium text-muted-foreground">
          <span className="flex items-center gap-1">
            <Clock className="h-3 w-3 text-warning" />
            Pending:{" "}
            <strong className="text-foreground">{statusCounts.PENDING}</strong>
          </span>
          <span className="flex items-center gap-1">
            <CheckCircle className="h-3 w-3 text-success" />
            Approved:{" "}
            <strong className="text-foreground">{statusCounts.APPROVED}</strong>
          </span>
          <span className="flex items-center gap-1">
            <XCircle className="h-3 w-3 text-destructive" />
            Rejected:{" "}
            <strong className="text-foreground">{statusCounts.REJECTED}</strong>
          </span>
          <span>
            Total: <strong className="text-foreground">{totalDoctors}</strong>
          </span>
        </div>
      </div>

      {/* Status filter pills */}
      <div className="flex flex-wrap items-center gap-2">
        {STATUS_FILTERS.map((status) => (
          <button
            key={status}
            type="button"
            onClick={() => handleStatusFilterChange(status)}
            className={`flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-all ${
              statusFilter === status
                ? "border-primary bg-primary text-primary-foreground shadow-sm"
                : "border-border/60 bg-card text-muted-foreground hover:bg-muted hover:text-foreground"
            }`}
          >
            <Users className="h-3 w-3" />
            {status === "ALL"
              ? "All"
              : status.charAt(0) + status.slice(1).toLowerCase()}
            <span
              className={`-ml-0.5 inline-flex items-center justify-center rounded-full px-1.5 py-0 text-[10px] font-bold ${
                statusFilter === status
                  ? "bg-primary-foreground/20 text-primary-foreground"
                  : "bg-muted-foreground/10 text-muted-foreground"
              }`}
            >
              {statusCountFor(status)}
            </span>
          </button>
        ))}
      </div>

      {isPending && (
        <div className="space-y-4 rounded-xl border border-border/45 bg-card p-6">
          {Array.from({ length: 3 }).map((_, i) => (
            <div
              key={i}
              className="flex items-center gap-4 border-b border-border/10 py-2 last:border-0"
            >
              <Skeleton className="size-10 rounded-full" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-3 w-48" />
              </div>
              <Skeleton className="h-8 w-20 rounded-md" />
            </div>
          ))}
        </div>
      )}

      {error && (
        <ErrorAlert
          title="Failed to retrieve doctors"
          description={error.message || "An unexpected error occurred."}
        />
      )}

      {!isPending && !error && doctors.length === 0 && (
        <Empty className="py-12">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Stethoscope className="h-4 w-4" />
            </EmptyMedia>
            <EmptyTitle>No doctors found</EmptyTitle>
            <EmptyDescription>
              {searchInput
                ? `No results for "${searchInput}"`
                : "No doctor profiles match the selected status."}
            </EmptyDescription>
          </EmptyHeader>
          {searchInput && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => setSearchInput("")}
            >
              Clear search
            </Button>
          )}
        </Empty>
      )}

      {!isPending && !error && doctors.length > 0 && (
        <>
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-sm font-bold">
                <Users className="h-4 w-4 text-primary" />
                Doctors
              </CardTitle>
              <CardDescription className="text-xs">
                Showing {doctors.length} of {total} doctors
                {total < totalDoctors && ` (filtered from ${totalDoctors})`}
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="hidden md:block">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Doctor</TableHead>
                      <TableHead className="hidden md:table-cell">
                        Specialty
                      </TableHead>
                      <TableHead className="hidden md:table-cell">
                        PRC License
                      </TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {doctors.map((doc) => (
                      <TableRow key={doc.id}>
                        <TableCell className="font-medium">
                          <div className="flex items-center gap-3">
                            <Avatar
                              size="sm"
                              className="shrink-0 border border-primary/20"
                            >
                              <AvatarFallback className="bg-primary/10 text-primary font-bold uppercase text-xs">
                                {doc.user?.name?.[0] ||
                                  doc.user?.email?.[0] ||
                                  "?"}
                              </AvatarFallback>
                            </Avatar>
                            <div className="truncate">
                              <span className="block truncate text-sm font-medium text-foreground max-w-[180px]">
                                {doc.user?.name || "Doctor"}
                              </span>
                              <span className="flex items-center gap-1 text-xs text-muted-foreground truncate">
                                <Mail className="h-3 w-3 shrink-0" />
                                {doc.user?.email ?? ""}
                              </span>
                            </div>
                          </div>
                        </TableCell>
                        <TableCell className="hidden md:table-cell text-sm text-muted-foreground">
                          {doc.specialty}
                        </TableCell>
                        <TableCell className="hidden md:table-cell font-mono text-sm text-muted-foreground">
                          {doc.prcLicenseNumber}
                        </TableCell>
                        <TableCell>
                          {doc.isApproved ? (
                            <div className="flex flex-col items-start gap-1">
                              <Badge
                                variant="outline"
                                className="gap-1 border-success/30 bg-success/10 font-medium text-success"
                              >
                                <CheckCircle className="h-3 w-3" />
                                Approved
                              </Badge>
                              {doc.isVerified && (
                                <Badge
                                  variant="outline"
                                  className="gap-1 border-primary/30 bg-primary/10 font-medium text-primary"
                                >
                                  <ShieldCheck className="h-3 w-3" />
                                  Verified
                                </Badge>
                              )}
                            </div>
                          ) : doc.rejectionReason ? (
                            <div className="flex flex-col items-start gap-1">
                              <Badge
                                variant="outline"
                                className="gap-1 border-destructive/30 bg-destructive/10 font-medium text-destructive"
                              >
                                <XCircle className="h-3 w-3" />
                                Rejected
                              </Badge>
                              <span
                                className="max-w-[220px] truncate text-xs text-muted-foreground"
                                title={doc.rejectionReason}
                              >
                                {doc.rejectionReason}
                              </span>
                            </div>
                          ) : (
                            <Badge
                              variant="outline"
                              className="gap-1 border-warning/30 bg-warning/10 font-medium text-warning"
                            >
                              <Clock className="h-3 w-3" />
                              Pending
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex items-center justify-end gap-2">
                            {doc.isApproved ? (
                              <>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  className="h-7 gap-1 px-2.5 font-medium text-primary hover:bg-primary/5 hover:text-primary hover:border-primary/30"
                                  title={
                                    doc.isVerified
                                      ? "Remove verification badge"
                                      : "Mark credentials as verified (checked against PRC registry)"
                                  }
                                  disabled={
                                    verifyMutation.isPending ||
                                    unverifyMutation.isPending ||
                                    rejectMutation.isPending
                                  }
                                  onClick={() => {
                                    const verify = !doc.isVerified
                                    const mutation = verify
                                      ? verifyMutation
                                      : unverifyMutation
                                    mutation.mutate(
                                      { id: doc.id },
                                      {
                                        onSuccess: () => {
                                          toast({
                                            title: verify
                                              ? "Credentials marked as verified"
                                              : "Verification badge removed",
                                            type: "success",
                                          })
                                        },
                                        onError: (err: {
                                          message?: string
                                        }) => {
                                          toast({
                                            title:
                                              err.message ||
                                              "Failed to update verification status",
                                            type: "error",
                                          })
                                        },
                                      },
                                    )
                                  }}
                                >
                                  {doc.isVerified ? (
                                    <ShieldOff className="h-4 w-4" />
                                  ) : (
                                    <ShieldCheck className="h-4 w-4" />
                                  )}
                                  {doc.isVerified ? "Unverify" : "Verify"}
                                </Button>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  className="h-7 gap-1 px-2.5 font-medium text-destructive hover:bg-destructive/5 hover:text-destructive hover:border-destructive/30"
                                  disabled={
                                    rejectMutation.isPending ||
                                    verifyMutation.isPending ||
                                    unverifyMutation.isPending
                                  }
                                  onClick={() => {
                                    setRejectTarget(doc)
                                    setRejectReason("")
                                  }}
                                >
                                  <XCircle className="h-4 w-4" />
                                  Revoke
                                </Button>
                              </>
                            ) : (
                              <>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  className="h-7 gap-1 px-2.5 font-medium text-destructive hover:bg-destructive/5 hover:text-destructive hover:border-destructive/30"
                                  disabled={rejectMutation.isPending}
                                  onClick={() => {
                                    setRejectTarget(doc)
                                    setRejectReason("")
                                  }}
                                >
                                  <XCircle className="h-4 w-4" />
                                  Reject
                                </Button>
                                <Button
                                  variant="default"
                                  size="sm"
                                  className="h-7 gap-1 px-2.5 text-xs font-medium"
                                  disabled={approveMutation.isPending}
                                  onClick={() =>
                                    approveMutation.mutate(
                                      { id: doc.id },
                                      {
                                        onSuccess: () => {
                                          toast({
                                            title: `${doctorLabel(doc.id)} approved`,
                                            type: "success",
                                          })
                                        },
                                        onError: (err: {
                                          message?: string
                                        }) => {
                                          toast({
                                            title:
                                              err.message ||
                                              "Failed to approve doctor",
                                            type: "error",
                                          })
                                        },
                                      },
                                    )
                                  }
                                >
                                  {approveMutation.isPending ? (
                                    <Spinner className="mr-1 h-3.5 w-3.5" />
                                  ) : (
                                    <CheckCircle className="h-3.5 w-3.5" />
                                  )}
                                  {approveMutation.isPending
                                    ? "Approving..."
                                    : "Approve"}
                                </Button>
                              </>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              <div className="space-y-3 md:hidden">
                {doctors.map((doc) => (
                  <article
                    key={doc.id}
                    className="space-y-3 rounded-lg border border-border/60 p-3"
                  >
                    <div className="flex items-start gap-3">
                      <Avatar
                        size="sm"
                        className="shrink-0 border border-primary/20"
                      >
                        <AvatarFallback className="bg-primary/10 text-primary font-bold uppercase text-xs">
                          {doc.user?.name?.[0] || doc.user?.email?.[0] || "?"}
                        </AvatarFallback>
                      </Avatar>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium">
                          {doc.user?.name || "Doctor"}
                        </p>
                        <p className="break-all text-xs text-muted-foreground">
                          {doc.user?.email ?? ""}
                        </p>
                      </div>
                    </div>
                    <dl className="grid grid-cols-2 gap-2 text-xs">
                      <div>
                        <dt className="text-muted-foreground">Specialty</dt>
                        <dd className="break-words">{doc.specialty}</dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">PRC license</dt>
                        <dd className="break-all font-mono">
                          {doc.prcLicenseNumber}
                        </dd>
                      </div>
                    </dl>
                    <div className="flex flex-wrap items-center gap-2">
                      {doc.isApproved ? (
                        <>
                          <Badge
                            variant="outline"
                            className="gap-1 border-success/30 bg-success/10 font-medium text-success"
                          >
                            <CheckCircle className="h-3 w-3" /> Approved
                          </Badge>
                          {doc.isVerified ? (
                            <Badge
                              variant="outline"
                              className="gap-1 border-primary/30 bg-primary/10 font-medium text-primary"
                            >
                              <ShieldCheck className="h-3 w-3" /> Verified
                            </Badge>
                          ) : null}
                        </>
                      ) : doc.rejectionReason ? (
                        <Badge
                          variant="outline"
                          className="gap-1 border-destructive/30 bg-destructive/10 font-medium text-destructive"
                        >
                          <XCircle className="h-3 w-3" /> Rejected
                        </Badge>
                      ) : (
                        <Badge
                          variant="outline"
                          className="gap-1 border-warning/30 bg-warning/10 font-medium text-warning"
                        >
                          <Clock className="h-3 w-3" /> Pending
                        </Badge>
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      {doc.isApproved ? (
                        <>
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-8 gap-1 px-2 text-xs"
                            disabled={
                              verifyMutation.isPending ||
                              unverifyMutation.isPending ||
                              rejectMutation.isPending
                            }
                            onClick={() => {
                              const verify = !doc.isVerified
                              const mutation = verify
                                ? verifyMutation
                                : unverifyMutation
                              mutation.mutate(
                                { id: doc.id },
                                {
                                  onSuccess: () =>
                                    toast({
                                      title: verify
                                        ? "Credentials marked as verified"
                                        : "Verification badge removed",
                                      type: "success",
                                    }),
                                  onError: (err: { message?: string }) =>
                                    toast({
                                      title:
                                        err.message ||
                                        "Failed to update verification status",
                                      type: "error",
                                    }),
                                },
                              )
                            }}
                          >
                            {doc.isVerified ? (
                              <ShieldOff className="h-3.5 w-3.5" />
                            ) : (
                              <ShieldCheck className="h-3.5 w-3.5" />
                            )}
                            {doc.isVerified ? "Unverify" : "Verify"}
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-8 gap-1 px-2 text-xs text-destructive"
                            disabled={rejectMutation.isPending}
                            onClick={() => {
                              setRejectTarget(doc)
                              setRejectReason("")
                            }}
                          >
                            <XCircle className="h-3.5 w-3.5" /> Revoke
                          </Button>
                        </>
                      ) : (
                        <>
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-8 gap-1 px-2 text-xs text-destructive"
                            disabled={rejectMutation.isPending}
                            onClick={() => {
                              setRejectTarget(doc)
                              setRejectReason("")
                            }}
                          >
                            <XCircle className="h-3.5 w-3.5" /> Reject
                          </Button>
                          <Button
                            variant="default"
                            size="sm"
                            className="h-8 gap-1 px-2 text-xs"
                            disabled={approveMutation.isPending}
                            onClick={() =>
                              approveMutation.mutate({ id: doc.id })
                            }
                          >
                            {approveMutation.isPending ? (
                              <Spinner className="h-3.5 w-3.5" />
                            ) : (
                              <CheckCircle className="h-3.5 w-3.5" />
                            )}
                            {approveMutation.isPending
                              ? "Approving…"
                              : "Approve"}
                          </Button>
                        </>
                      )}
                    </div>
                  </article>
                ))}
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

      {/* Reject dialog (with optional reason) */}
      <Dialog
        open={rejectTarget !== null}
        onOpenChange={(open) => {
          if (!open) {
            setRejectTarget(null)
            setRejectReason("")
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {rejectTarget?.isApproved
                ? "Revoke doctor approval"
                : "Reject application"}
            </DialogTitle>
            <DialogDescription>
              {rejectTarget?.isApproved
                ? "This will hide the doctor from patients immediately. The doctor will be notified of the rejection reason."
                : "Explain why the application was rejected so the doctor can fix it and resubmit."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Textarea
              id="rejectReason"
              className="min-h-[100px]"
              placeholder={
                rejectTarget?.isApproved
                  ? "e.g. PRC license could not be validated against the registry"
                  : "e.g. PRC license number does not match the official registry. Please double-check and resubmit."
              }
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              maxLength={500}
              aria-label="Rejection reason"
            />
            <p className="text-right text-xs text-muted-foreground">
              {rejectReason.length}/500
            </p>
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setRejectTarget(null)
                setRejectReason("")
              }}
              disabled={rejecting}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              size="sm"
              onClick={confirmReject}
              disabled={rejecting}
            >
              {rejecting ? "Submitting..." : "Confirm rejection"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
