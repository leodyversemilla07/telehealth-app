"use client"

import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@workspace/ui/components/sidebar"
import {
  Brain,
  CalendarDays,
  CalendarPlus,
  ClipboardList,
  CreditCard,
  FileClock,
  FileText,
  LayoutDashboard,
  LifeBuoy,
  MessageSquare,
  Send,
  Stethoscope,
  Users,
} from "lucide-react"
import Image from "next/image"
import Link from "next/link"
import type * as React from "react"
import { NavMain } from "@/components/nav-main"
import { NavSecondary } from "@/components/nav-secondary"
import { NavUser } from "@/components/nav-user"

type Role = "patient" | "doctor" | "admin"
type NavItem = React.ComponentProps<typeof NavMain>["items"][number]

type Navigation = {
  groups: { label: string; items: NavItem[] }[]
  dashboard: string
}

const navigationByRole: Record<Role, Navigation> = {
  patient: {
    dashboard: "/patient/dashboard",
    groups: [
      {
        label: "Overview",
        items: [
          {
            title: "Dashboard",
            url: "/patient/dashboard",
            icon: LayoutDashboard,
          },
          {
            title: "Appointments",
            url: "/patient/appointments",
            icon: Stethoscope,
          },
          {
            title: "Book Appointment",
            url: "/patient/appointments/book",
            icon: CalendarPlus,
          },
          { title: "Messages", url: "/patient/chat", icon: MessageSquare },
          { title: "Payments", url: "/patient/payments", icon: CreditCard },
        ],
      },
      {
        label: "Health Tools",
        items: [
          {
            title: "Medical Records",
            url: "/patient/records",
            icon: ClipboardList,
          },
          {
            title: "Prescriptions",
            url: "/patient/prescriptions",
            icon: FileText,
          },
          {
            title: "AI Symptom Checker",
            url: "/patient/symptoms",
            icon: Brain,
          },
        ],
      },
    ],
  },
  doctor: {
    dashboard: "/doctor/dashboard",
    groups: [
      {
        label: "Practice",
        items: [
          {
            title: "Dashboard",
            url: "/doctor/dashboard",
            icon: LayoutDashboard,
          },
          {
            title: "Consultations",
            url: "/doctor/consultations",
            icon: ClipboardList,
          },
          {
            title: "Schedule",
            url: "/doctor/schedule",
            icon: CalendarDays,
          },
        ],
      },
      {
        label: "Patient Care",
        items: [
          { title: "Patients", url: "/doctor/patients", icon: Users },
          {
            title: "Messages",
            url: "/doctor/chat",
            icon: MessageSquare,
          },
        ],
      },
    ],
  },
  admin: {
    dashboard: "/admin/dashboard",
    groups: [
      {
        label: "Overview",
        items: [
          {
            title: "Dashboard",
            url: "/admin/dashboard",
            icon: LayoutDashboard,
          },
          { title: "Reports", url: "/admin/reports", icon: FileText },
        ],
      },
      {
        label: "Management",
        items: [
          { title: "Users", url: "/admin/users", icon: Users },
          { title: "Doctors", url: "/admin/doctors", icon: Stethoscope },
          { title: "Payments", url: "/admin/payments", icon: CreditCard },
          { title: "Audit Logs", url: "/admin/audit-logs", icon: FileClock },
        ],
      },
    ],
  },
}

const navSecondary = [
  { title: "Support", url: "#", icon: LifeBuoy },
  { title: "Feedback", url: "#", icon: Send },
]

export function AppSidebar({
  user,
  onLogout,
  appRole = "patient",
  ...props
}: React.ComponentProps<typeof Sidebar> & {
  user: { name: string; email: string; avatar: string }
  onLogout?: () => void
  appRole?: Role
}) {
  const navigation = navigationByRole[appRole]

  return (
    <Sidebar collapsible="icon" variant="inset" {...props}>
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              size="lg"
              render={
                <Link href={navigation.dashboard}>
                  <Image
                    src="/logo.png"
                    alt="Telehealth"
                    width={32}
                    height={32}
                    className="size-8 rounded-lg object-cover"
                  />
                  <div className="grid flex-1 text-left text-sm leading-tight">
                    <span className="truncate font-medium">Telehealth</span>
                    <span className="truncate text-xs">App</span>
                  </div>
                </Link>
              }
            />
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        {navigation.groups.map((group) => (
          <NavMain key={group.label} items={group.items} label={group.label} />
        ))}
        <NavSecondary items={navSecondary} className="mt-auto" />
      </SidebarContent>
      <SidebarFooter>
        <NavUser user={user} onLogout={onLogout} role={appRole} />
      </SidebarFooter>
    </Sidebar>
  )
}
