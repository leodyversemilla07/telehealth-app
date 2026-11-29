"use client"

import { Badge } from "@workspace/ui/components/badge"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { Receipt } from "lucide-react"
import Link from "next/link"
import { ErrorAlert } from "@/components/error-alert"
import { useMyPayments } from "@/hooks/use-payments"

/**
 * Payment history of the signed-in patient.
 *
 * Every consultation fee the patient paid (or attempted to pay) is listed
 * with its status, the amount and a link back to the appointment.
 */
export default function PatientPaymentsPage() {
  const { data: payments, isPending, error, refetch } = useMyPayments()

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Payments</h1>
        <p className="text-sm text-muted-foreground">
          Your consultation fees and their payment status.
        </p>
      </div>

      {error ? (
        <ErrorAlert
          title="The payments could not be loaded"
          description={
            error instanceof Error ? error.message : "Please try again."
          }
          actionLabel="Retry"
          onAction={() => refetch()}
        />
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-1.5 text-base font-bold">
            <Receipt className="h-4 w-4 text-primary" />
            Payment history
          </CardTitle>
          <CardDescription className="text-xs">
            {isPending
              ? "Loading payments…"
              : `${payments?.length ?? 0} payment(s)`}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {isPending ? (
            <div className="space-y-2">
              <Skeleton className="h-12 w-full" />
              <Skeleton className="h-12 w-full" />
            </div>
          ) : (payments?.length ?? 0) === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              No payments yet. The consultation fee appears here once you pay
              for an appointment.
            </p>
          ) : (
            <ul className="divide-y">
              {payments?.map((payment) => (
                <li
                  key={payment.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3"
                >
                  <div className="space-y-0.5">
                    <p className="text-sm font-semibold text-foreground">
                      {payment.currency === "PHP"
                        ? "₱"
                        : `${payment.currency} `}
                      {payment.amount.toLocaleString("en-PH", {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {payment.doctorName ?? "Consultation"}
                      {payment.appointmentStartTime
                        ? ` · ${new Date(
                            payment.appointmentStartTime,
                          ).toLocaleDateString("en-PH")}`
                        : ""}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <PaymentStatusBadge status={payment.status} />
                    <Link
                      href={`/patient/appointments/${payment.appointmentId}`}
                      className="text-xs font-medium text-primary underline-offset-4 hover:underline"
                    >
                      View appointment
                    </Link>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

function PaymentStatusBadge({ status }: { status: string }) {
  switch (status) {
    case "PAID":
      return <Badge variant="secondary">Paid</Badge>
    case "PENDING":
      return <Badge variant="outline">Pending</Badge>
    case "REFUNDED":
      return <Badge variant="outline">Refunded</Badge>
    case "FAILED":
      return <Badge variant="destructive">Failed</Badge>
    case "CANCELLED":
      return <Badge variant="outline">Cancelled</Badge>
    default:
      return <Badge variant="outline">{status}</Badge>
  }
}
