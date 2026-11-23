import { Button } from "@workspace/ui/components/button"

import { cn } from "@workspace/ui/lib/utils"
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  MoreHorizontalIcon,
} from "lucide-react"
import type * as React from "react"

function Pagination({ className, ...props }: React.ComponentProps<"nav">) {
  return (
    <nav
      aria-label="pagination"
      data-slot="pagination"
      className={cn("mx-auto flex w-full justify-center", className)}
      {...props}
    />
  )
}

function PaginationContent({
  className,
  ...props
}: React.ComponentProps<"ul">) {
  return (
    <ul
      data-slot="pagination-content"
      className={cn("flex items-center gap-0.5", className)}
      {...props}
    />
  )
}

function PaginationItem({ ...props }: React.ComponentProps<"li">) {
  return <li data-slot="pagination-item" {...props} />
}

type PaginationLinkProps = {
  isActive?: boolean
  /** Renders a real link instead of a button — omit for in-page paging. */
  href?: string
  disabled?: boolean
  className?: string
  children?: React.ReactNode
  onClick?: React.MouseEventHandler
  title?: string
  target?: string
  rel?: string
  "aria-label"?: string
  "aria-describedby"?: string
} & Pick<React.ComponentProps<typeof Button>, "size">

/**
 * A single pagination control.
 *
 * Renders a `<button>` unless an `href` is supplied. An `<a>` without an
 * `href` is neither focusable nor keyboard-activatable and carries no
 * role, so paging with it would put the whole control out of reach of
 * keyboard and screen-reader users (WCAG 2.1.1, 4.1.2).
 */
function PaginationLink({
  className,
  isActive,
  size = "icon",
  href,
  disabled,
  onClick,
  title,
  target,
  rel,
  ...aria
}: PaginationLinkProps) {
  const shared = {
    "aria-current": isActive ? ("page" as const) : undefined,
    "data-slot": "pagination-link",
    "data-active": isActive,
  }

  if (href) {
    return (
      <Button
        variant={isActive ? "outline" : "ghost"}
        size={size}
        className={cn(className)}
        nativeButton={false}
        render={
          <a
            href={href}
            title={title}
            target={target}
            rel={rel}
            onClick={onClick}
            {...aria}
            {...shared}
          />
        }
      />
    )
  }

  return (
    <Button
      variant={isActive ? "outline" : "ghost"}
      size={size}
      className={cn(className)}
      nativeButton
      disabled={disabled}
      render={
        <button
          type="button"
          title={title}
          onClick={onClick}
          {...aria}
          {...shared}
        />
      }
    />
  )
}

function PaginationPrevious({
  className,
  text = "Previous",
  ...props
}: React.ComponentProps<typeof PaginationLink> & { text?: string }) {
  return (
    <PaginationLink
      aria-label="Go to previous page"
      size="default"
      className={cn("pl-1.5!", className)}
      {...props}
    >
      <ChevronLeftIcon data-icon="inline-start" />
      <span className="hidden sm:block">{text}</span>
    </PaginationLink>
  )
}

function PaginationNext({
  className,
  text = "Next",
  ...props
}: React.ComponentProps<typeof PaginationLink> & { text?: string }) {
  return (
    <PaginationLink
      aria-label="Go to next page"
      size="default"
      className={cn("pr-1.5!", className)}
      {...props}
    >
      <span className="hidden sm:block">{text}</span>
      <ChevronRightIcon data-icon="inline-end" />
    </PaginationLink>
  )
}

function PaginationEllipsis({
  className,
  ...props
}: React.ComponentProps<"span">) {
  return (
    <span
      aria-hidden
      data-slot="pagination-ellipsis"
      className={cn(
        "flex size-8 items-center justify-center [&_svg:not([class*='size-'])]:size-4",
        className,
      )}
      {...props}
    >
      <MoreHorizontalIcon />
      <span className="sr-only">More pages</span>
    </span>
  )
}

export {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
}
