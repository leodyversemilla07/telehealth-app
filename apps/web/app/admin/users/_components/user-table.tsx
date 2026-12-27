"use client"

import type { UserDto } from "@workspace/shared"
import { Avatar, AvatarFallback } from "@workspace/ui/components/avatar"
import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import { Card } from "@workspace/ui/components/card"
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
import {
  Crown,
  HeartPulse,
  Mail,
  Shield,
  ShieldAlert,
  ShieldMinus,
  UserCheck,
  UserX,
} from "lucide-react"
import { toDate } from "@/lib/dates"

interface UserTableProps {
  users: UserDto[]
  onOpenRoleModal: (user: UserDto, role: "PATIENT" | "DOCTOR" | "ADMIN") => void
  onOpenBanModal: (user: UserDto) => void
  onUnban: (id: string) => void
  isRolePending: boolean
  isBanPending: boolean
  isUnbanPending: boolean
}

export function getRoleIcon(role: string) {
  switch (role) {
    case "ADMIN":
      return <Crown className="h-3 w-3" />
    case "DOCTOR":
      return <HeartPulse className="h-3 w-3" />
    default:
      return <Shield className="h-3 w-3" />
  }
}

export function getRoleBadgeColor(role: string) {
  switch (role) {
    case "ADMIN":
      return "default"
    case "DOCTOR":
      return "secondary"
    default:
      return "outline"
  }
}

export function UserTable({
  users,
  onOpenRoleModal,
  onOpenBanModal,
  onUnban,
  isRolePending,
  isBanPending,
  isUnbanPending,
}: UserTableProps) {
  return (
    <Card>
      <div className="hidden md:block">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-[220px]">User</TableHead>
              <TableHead className="hidden md:table-cell">Email</TableHead>
              <TableHead>Role</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="hidden sm:table-cell">Registered</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {users.map((user) => {
              const isAdmin = user.role === "ADMIN"
              const isBanned = user.banned === true

              return (
                <TableRow
                  key={user.id}
                  className={
                    isBanned
                      ? "bg-destructive/[0.02] hover:bg-destructive/[0.04]"
                      : ""
                  }
                >
                  <TableCell className="font-medium">
                    <div className="flex items-center gap-3">
                      <Avatar
                        size="sm"
                        className="border border-primary/20 shrink-0"
                      >
                        <AvatarFallback className="bg-primary/10 text-primary font-bold uppercase text-xs">
                          {user.name?.[0] || user.email[0]}
                        </AvatarFallback>
                      </Avatar>
                      <div className="truncate">
                        <span className="block font-semibold text-sm text-foreground truncate max-w-[150px]">
                          {user.name || "User"}
                        </span>
                        <span className="md:hidden flex items-center gap-1 text-xs text-muted-foreground truncate">
                          <Mail className="h-3 w-3 shrink-0" />
                          {user.email}
                        </span>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="hidden md:table-cell text-muted-foreground font-mono text-xs">
                    {user.email}
                  </TableCell>
                  <TableCell>
                    <Badge
                      variant={getRoleBadgeColor(user.role)}
                      className="gap-1 font-medium"
                    >
                      {getRoleIcon(user.role)}
                      {user.role}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    {isBanned ? (
                      <Badge
                        variant="destructive"
                        className="gap-1 font-medium"
                      >
                        <ShieldAlert className="h-3 w-3" />
                        Banned
                      </Badge>
                    ) : (
                      <Badge
                        variant="outline"
                        className="gap-1 text-success border-success/30 bg-success/10 font-medium"
                      >
                        <UserCheck className="h-3 w-3" />
                        Active
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell className="hidden sm:table-cell text-xs text-muted-foreground">
                    {toDate(user, "createdAt").toLocaleDateString(undefined, {
                      year: "numeric",
                      month: "short",
                      day: "numeric",
                    })}
                  </TableCell>
                  <TableCell className="text-right">
                    <div className="flex flex-wrap items-center justify-end gap-1.5">
                      {/* Role Switch */}
                      {isAdmin ? (
                        <Button
                          variant="outline"
                          size="sm"
                          className="text-xs gap-1 h-7 font-medium px-2.5"
                          disabled={isRolePending}
                          onClick={() => onOpenRoleModal(user, "DOCTOR")}
                        >
                          <ShieldMinus className="h-3 w-3" />
                          Demote
                        </Button>
                      ) : (
                        <Button
                          variant="outline"
                          size="sm"
                          className="text-xs gap-1 h-7 font-medium px-2.5 hover:bg-primary/5 hover:text-primary hover:border-primary/30"
                          disabled={isRolePending}
                          onClick={() => onOpenRoleModal(user, "ADMIN")}
                        >
                          <Crown className="h-3 w-3" />
                          Promote
                        </Button>
                      )}

                      {/* Ban / Unban */}
                      {isBanned ? (
                        <Button
                          variant="outline"
                          size="sm"
                          className="text-xs gap-1 h-7 font-medium px-2.5 hover:bg-success/10 hover:text-success hover:border-success/20"
                          disabled={isUnbanPending}
                          onClick={() => onUnban(user.id)}
                        >
                          {isUnbanPending ? (
                            <Spinner className="mr-1 h-3 w-3" />
                          ) : (
                            <UserCheck className="h-3 w-3" />
                          )}
                          {isUnbanPending ? "Unbanning..." : "Unban"}
                        </Button>
                      ) : (
                        <Button
                          variant="destructive"
                          size="sm"
                          className="text-xs gap-1 h-7 font-medium px-2.5"
                          disabled={isBanPending}
                          onClick={() => onOpenBanModal(user)}
                        >
                          <UserX className="h-3 w-3" />
                          Ban
                        </Button>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              )
            })}
          </TableBody>
        </Table>
      </div>
      <div className="space-y-3 p-3 md:hidden">
        {users.map((user) => {
          const isAdmin = user.role === "ADMIN"
          const isBanned = user.banned === true
          return (
            <article
              key={user.id}
              className="space-y-3 rounded-lg border border-border/60 p-3"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <Avatar
                    size="sm"
                    className="shrink-0 border border-primary/20"
                  >
                    <AvatarFallback className="bg-primary/10 text-primary font-bold uppercase text-xs">
                      {user.name?.[0] || user.email[0]}
                    </AvatarFallback>
                  </Avatar>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">
                      {user.name || "User"}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      {user.email}
                    </p>
                  </div>
                </div>
                <Badge
                  variant={getRoleBadgeColor(user.role)}
                  className="shrink-0 gap-1 font-medium"
                >
                  {getRoleIcon(user.role)}
                  {user.role}
                </Badge>
              </div>
              <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>
                  Registered{" "}
                  {toDate(user, "createdAt").toLocaleDateString(undefined, {
                    year: "numeric",
                    month: "short",
                    day: "numeric",
                  })}
                </span>
                {isBanned ? (
                  <Badge variant="destructive" className="gap-1 font-medium">
                    <ShieldAlert className="h-3 w-3" /> Banned
                  </Badge>
                ) : (
                  <Badge
                    variant="outline"
                    className="gap-1 border-success/30 bg-success/10 font-medium text-success"
                  >
                    <UserCheck className="h-3 w-3" /> Active
                  </Badge>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2">
                {isAdmin ? (
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-8 gap-1 px-2 text-xs"
                    disabled={isRolePending}
                    onClick={() => onOpenRoleModal(user, "DOCTOR")}
                  >
                    <ShieldMinus className="h-3 w-3" /> Demote
                  </Button>
                ) : (
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-8 gap-1 px-2 text-xs"
                    disabled={isRolePending}
                    onClick={() => onOpenRoleModal(user, "ADMIN")}
                  >
                    <Crown className="h-3 w-3" /> Promote
                  </Button>
                )}
                {isBanned ? (
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-8 gap-1 px-2 text-xs"
                    disabled={isUnbanPending}
                    onClick={() => onUnban(user.id)}
                  >
                    {isUnbanPending ? (
                      <Spinner className="h-3 w-3" />
                    ) : (
                      <UserCheck className="h-3 w-3" />
                    )}
                    {isUnbanPending ? "Unbanning" : "Unban"}
                  </Button>
                ) : (
                  <Button
                    variant="destructive"
                    size="sm"
                    className="h-8 gap-1 px-2 text-xs"
                    disabled={isBanPending}
                    onClick={() => onOpenBanModal(user)}
                  >
                    <UserX className="h-3 w-3" /> Ban
                  </Button>
                )}
              </div>
            </article>
          )
        })}
      </div>
    </Card>
  )
}

export function UserTableSkeleton() {
  return (
    <Card>
      <div className="p-6 space-y-4">
        {Array.from({ length: 5 }).map((_, idx) => (
          <div
            key={idx}
            className="flex items-center justify-between py-2 border-b border-border/10 last:border-0"
          >
            <div className="flex items-center gap-4 flex-1">
              <Skeleton className="h-10 w-10 rounded-full" />
              <div className="space-y-2">
                <Skeleton className="h-4 w-28 rounded" />
                <Skeleton className="h-3 w-44 rounded" />
              </div>
            </div>
            <Skeleton className="h-8 w-24 rounded-md" />
          </div>
        ))}
      </div>
    </Card>
  )
}
