"use client"

import type { UserDto } from "@workspace/shared"
import { Button } from "@workspace/ui/components/button"
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card"
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@workspace/ui/components/empty"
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
import { toast } from "@workspace/ui/components/toast"
import { Search, Users } from "lucide-react"
import { useEffect, useState } from "react"
import { BanDialog } from "@/components/admin/users/ban-dialog"
import { RoleDialog } from "@/components/admin/users/role-dialog"
import { UserSearchBar } from "@/components/admin/users/user-search-bar"
import {
  UserTable,
  UserTableSkeleton,
} from "@/components/admin/users/user-table"
import { ErrorAlert } from "@/components/error-alert"
import {
  useAdminUsers,
  useBanUser,
  useSetUserRole,
  useUnbanUser,
} from "@/hooks/use-admin"
import { getPageItems } from "@/lib/page-items"
import { useDebouncedValue } from "@/lib/use-debounced-value"

const ROLES = ["ALL", "PATIENT", "DOCTOR", "ADMIN"] as const
const PAGE_SIZE_OPTIONS = [10, 25, 50] as const

type RoleFilter = (typeof ROLES)[number]

export default function AdminUsersPage() {
  const [searchInput, setSearchInput] = useState("")
  // Debounced so a request is not fired on every keystroke.
  const search = useDebouncedValue(searchInput.trim(), 300)
  const [roleFilter, setRoleFilter] = useState<RoleFilter>("ALL")
  const [page, setPage] = useState(0)
  const [pageSize, setPageSize] = useState<number>(10)
  const [selectedUserForBan, setSelectedUserForBan] = useState<UserDto | null>(
    null,
  )
  const [banReason, setBanReason] = useState("")
  const [selectedUserForRole, setSelectedUserForRole] = useState<{
    user: UserDto
    role: "PATIENT" | "DOCTOR" | "ADMIN"
  } | null>(null)

  // Filtering and pagination happen on the server: the admin portal has to
  // be able to reach every account, not just the first page of them.
  const { data, isPending, error, isFetching } = useAdminUsers({
    limit: pageSize,
    offset: page * pageSize,
    search: search || undefined,
    role: roleFilter === "ALL" ? undefined : roleFilter,
  })

  const users: UserDto[] = data?.items ?? []
  const total = data?.total ?? 0
  const roleCounts = data?.roleCounts ?? {
    PATIENT: 0,
    DOCTOR: 0,
    ADMIN: 0,
  }
  // Counts for the search term alone — the role filter must not hide the
  // size of the other buckets.
  const totalUsers = roleCounts.PATIENT + roleCounts.DOCTOR + roleCounts.ADMIN

  const totalPages = Math.max(1, Math.ceil(total / pageSize))
  const safePage = Math.min(page, totalPages - 1)
  const pageItems = getPageItems(safePage + 1, totalPages)

  // Keep the current page inside the result set (e.g. after a ban shrinks it).
  useEffect(() => {
    if (page !== safePage) setPage(safePage)
  }, [page, safePage])

  /** A new filter means a new result set — start from the first page. */
  function handleSearchChange(value: string) {
    setSearchInput(value)
    setPage(0)
  }

  function handleRoleFilterChange(role: RoleFilter) {
    setRoleFilter(role)
    setPage(0)
  }

  // Mutations
  const roleMutation = useSetUserRole()
  const banMutation = useBanUser()
  const unbanMutation = useUnbanUser()

  const handleRoleSuccess = (updatedUser: { role: string; email: string }) => {
    toast.add({
      title: `Role updated to ${updatedUser.role} for ${updatedUser.email}`,
      type: "success",
    })
    setSelectedUserForRole(null)
  }

  const handleBanSuccess = (res: { email: string }) => {
    toast.add({ title: `User ${res.email} has been banned`, type: "success" })
    setSelectedUserForBan(null)
    setBanReason("")
  }

  const handleUnbanSuccess = (res: { email: string }) => {
    toast.add({
      title: `User ${res.email} has been unbanned`,
      type: "success",
    })
  }

  function handleOpenBanModal(user: UserDto) {
    setSelectedUserForBan(user)
    setBanReason("")
  }

  function handleOpenRoleModal(
    user: UserDto,
    role: "PATIENT" | "DOCTOR" | "ADMIN",
  ) {
    setSelectedUserForRole({ user, role })
  }

  function handleConfirmBan(e: React.FormEvent) {
    e.preventDefault()
    if (!selectedUserForBan) return
    banMutation.mutate(
      {
        id: selectedUserForBan.id,
        reason: banReason.trim() || undefined,
      },
      {
        onSuccess: handleBanSuccess,
        onError: (err: { message?: string }) => {
          toast.add({
            title: err.message || "Failed to ban user",
            type: "error",
          })
        },
      },
    )
  }

  function handleConfirmRoleChange() {
    if (selectedUserForRole) {
      roleMutation.mutate(
        {
          id: selectedUserForRole.user.id,
          role: selectedUserForRole.role,
        },
        {
          onSuccess: handleRoleSuccess,
          onError: (err: { message?: string }) => {
            toast.add({
              title: err.message || "Failed to update user role",
              type: "error",
            })
          },
        },
      )
    }
  }

  const roleCountFor = (role: RoleFilter) =>
    role === "ALL" ? totalUsers : roleCounts[role]

  return (
    <div className="flex h-full flex-1 flex-col gap-4 overflow-x-auto rounded-xl p-4">
      {/* Title & Description */}
      <Card>
        <CardHeader>
          <CardTitle className="text-2xl font-bold tracking-tight text-foreground">
            Users Management
          </CardTitle>
          <CardDescription className="text-sm">
            View, search, and manage registered patients, licensed providers,
            and administrative staff accounts.
          </CardDescription>
        </CardHeader>
      </Card>

      {/* Control bar */}
      <UserSearchBar
        searchQuery={searchInput}
        setSearchQuery={handleSearchChange}
        totalCount={totalUsers}
        filteredCount={total}
      />

      {/* Role filter pills */}
      <div className="flex flex-wrap items-center gap-2">
        {ROLES.map((role) => (
          <button
            key={role}
            type="button"
            onClick={() => handleRoleFilterChange(role)}
            className={`flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-all ${
              roleFilter === role
                ? "border-primary bg-primary text-primary-foreground shadow-sm"
                : "border-border/60 bg-card text-muted-foreground hover:bg-muted hover:text-foreground"
            }`}
          >
            <Users className="h-3 w-3" />
            {role === "ALL"
              ? "All"
              : role.charAt(0) + role.slice(1).toLowerCase()}
            <span
              className={`-ml-0.5 inline-flex items-center justify-center rounded-full px-1.5 py-0 text-[10px] font-bold ${
                roleFilter === role
                  ? "bg-primary-foreground/20 text-primary-foreground"
                  : "bg-muted-foreground/10 text-muted-foreground"
              }`}
            >
              {roleCountFor(role)}
            </span>
          </button>
        ))}
      </div>

      {/* Primary Loading State */}
      {isPending && <UserTableSkeleton />}

      {/* Error state */}
      {error && (
        <ErrorAlert
          title="Failed to retrieve users"
          description={
            error.message ||
            "An unexpected error occurred while communicating with the administrative API."
          }
        />
      )}

      {/* Empty State */}
      {!isPending && !error && users.length === 0 && (
        <Empty className="py-12">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Search className="h-4 w-4" />
            </EmptyMedia>
            <EmptyTitle>No matching users found</EmptyTitle>
            <EmptyDescription>
              {searchInput
                ? `Your search for “${searchInput}” yielded no results.`
                : "No users match the selected role."}
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setSearchInput("")
                setRoleFilter("ALL")
              }}
            >
              Reset search filter
            </Button>
          </EmptyContent>
        </Empty>
      )}

      {/* User Table Dashboard */}
      {!isPending && !error && users.length > 0 && (
        <>
          <UserTable
            users={users}
            onOpenRoleModal={handleOpenRoleModal}
            onOpenBanModal={handleOpenBanModal}
            onUnban={(id) =>
              unbanMutation.mutate(
                { id },
                {
                  onSuccess: handleUnbanSuccess,
                  onError: (err: { message?: string }) => {
                    toast.add({
                      title: err.message || "Failed to unban user",
                      type: "error",
                    })
                  },
                },
              )
            }
            isRolePending={roleMutation.isPending}
            isBanPending={banMutation.isPending}
            isUnbanPending={unbanMutation.isPending}
          />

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

      {/* Role Change Confirmation Dialog */}
      <RoleDialog
        isOpen={!!selectedUserForRole}
        onClose={() => setSelectedUserForRole(null)}
        selectedUserForRole={selectedUserForRole}
        onChangeSelectedRole={(role) => {
          if (selectedUserForRole) {
            setSelectedUserForRole({ ...selectedUserForRole, role })
          }
        }}
        onConfirm={handleConfirmRoleChange}
        isPending={roleMutation.isPending}
      />

      {/* Ban User Modal Form Dialog */}
      <BanDialog
        isOpen={!!selectedUserForBan}
        onClose={() => setSelectedUserForBan(null)}
        selectedUserForBan={selectedUserForBan}
        banReason={banReason}
        onBanReasonChange={setBanReason}
        onConfirm={handleConfirmBan}
        isPending={banMutation.isPending}
      />
    </div>
  )
}
