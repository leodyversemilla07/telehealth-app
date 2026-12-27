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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/dialog"
import { Input } from "@workspace/ui/components/input"
import { Label } from "@workspace/ui/components/label"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@workspace/ui/components/select"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@workspace/ui/components/table"
import { toast } from "@workspace/ui/components/toast"
import { CreditCard, Receipt, RefreshCw, RotateCcw } from "lucide-react"
import { useState } from "react"
import { ErrorAlert } from "@/components/error-alert"
import {
  useAdminPayments,
  usePaymentProviders,
  useReconcilePayment,
  useRefundPayment,
} from "@/hooks/use-payments-admin"

/**
 * Payment console for admins.
 *
 * Shows every consultation payment and allows refunding a settled one (the
 * provider performs the refund; the row is only marked refunded when the
 * provider accepted it). A pending payment can be reconciled with the
 * provider, which is how a missed webhook is recovered.
 */
export default function AdminPaymentsPage() {
  const [statusFilter, setStatusFilter] = useState<string>("")
  const {
    data: payments,
    isPending,
    error,
    refetch,
  } = useAdminPayments(statusFilter || undefined)
  const refund = useRefundPayment()
  const reconcile = useReconcilePayment()
  const { data: providers } = usePaymentProviders()
  const activeProvider = providers?.find((provider) => provider.active)

  const [refundTarget, setRefundTarget] = useState<{
    id: string
    amount: number
    currency: string
  } | null>(null)
  const [reason, setReason] = useState("")

  const handleReconcile = async (id: string) => {
    try {
      const result = await reconcile.mutateAsync({ id })
      toast({
        title: result.reconciled
          ? "The payment was reconciled with the provider."
          : "The provider reports no change for this payment.",
        type: result.reconciled ? "success" : "info",
      })
      refetch()
    } catch (err) {
      toast({
        title:
          err instanceof Error
            ? err.message
            : "The payment could not be reconciled.",
        type: "error",
      })
    }
  }

  const handleRefund = async () => {
    if (!refundTarget) return
    try {
      await refund.mutateAsync({ id: refundTarget.id, reason })
      toast({ title: "Payment refunded.", type: "success" })
      setRefundTarget(null)
      setReason("")
      refetch()
    } catch (err) {
      toast({
        title: err instanceof Error ? err.message : "The refund failed.",
        type: "error",
      })
    }
  }

  return (
    <div className="flex h-full flex-1 flex-col gap-4 rounded-xl">
      <Card>
        <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <CardTitle className="text-2xl font-bold tracking-tight">
              Payments
            </CardTitle>
            <CardDescription>
              Consultation fees collected through the payment gateway
              {activeProvider ? ` — ${activeProvider.label}` : ""}.
            </CardDescription>
            {activeProvider?.capabilities.testMode ? (
              <Badge variant="outline" className="w-fit text-warning">
                Test mode — no real charges
              </Badge>
            ) : null}
          </div>
          <div className="w-full space-y-1 sm:max-w-48">
            <Label htmlFor="payment-status" className="text-xs">
              Filter by status
            </Label>
            <Select
              value={statusFilter || "ALL"}
              onValueChange={(value) =>
                setStatusFilter(!value || value === "ALL" ? "" : value)
              }
            >
              <SelectTrigger id="payment-status" aria-label="Filter by status">
                <SelectValue />
              </SelectTrigger>
              <SelectContent align="end">
                <SelectGroup>
                  <SelectItem value="ALL">All statuses</SelectItem>
                  <SelectItem value="PENDING">Pending</SelectItem>
                  <SelectItem value="PAID">Paid</SelectItem>
                  <SelectItem value="FAILED">Failed</SelectItem>
                  <SelectItem value="REFUNDED">Refunded</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>
        </CardHeader>
      </Card>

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
            Transactions
          </CardTitle>
          <CardDescription className="text-xs">
            {isPending
              ? "Loading payments…"
              : `${payments?.length ?? 0} payment(s) shown`}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="space-y-3 sm:hidden">
            {payments?.map((payment) => (
              <article
                key={payment.id}
                className="space-y-3 rounded-lg border border-border/60 p-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">
                      {payment.patientName ?? payment.patientEmail ?? "Patient"}
                    </p>
                    <p className="truncate text-xs text-muted-foreground">
                      Dr. {payment.doctorName ?? "—"}
                    </p>
                  </div>
                  <PaymentStatusBadge status={payment.status} />
                </div>
                <dl className="grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <dt className="text-muted-foreground">Amount</dt>
                    <dd className="font-medium">
                      {payment.currency === "PHP"
                        ? "₱"
                        : `${payment.currency} `}
                      {payment.amount.toFixed(2)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-muted-foreground">Date</dt>
                    <dd>
                      {new Date(payment.createdAt).toLocaleDateString("en-PH")}
                    </dd>
                  </div>
                  <div className="col-span-2">
                    <dt className="text-muted-foreground">Provider</dt>
                    <dd>{payment.providerLabel ?? payment.provider}</dd>
                  </div>
                </dl>
                {payment.status === "PENDING" ? (
                  <Button
                    size="sm"
                    variant="outline"
                    className="w-full"
                    disabled={reconcile.isPending}
                    onClick={() => handleReconcile(payment.id)}
                  >
                    <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                    Reconcile
                  </Button>
                ) : payment.status === "PAID" ? (
                  <Button
                    size="sm"
                    variant="outline"
                    className="w-full"
                    onClick={() =>
                      setRefundTarget({
                        id: payment.id,
                        amount: payment.amount,
                        currency: payment.currency,
                      })
                    }
                  >
                    <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                    Refund
                  </Button>
                ) : null}
              </article>
            ))}
            {!isPending && (payments ?? []).length === 0 ? (
              <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
                No payments recorded yet.
              </div>
            ) : null}
          </div>
          <div className="hidden w-full overflow-x-auto sm:block">
            <Table className="min-w-[760px]">
              <TableHeader>
                <TableRow>
                  <TableHead>Patient</TableHead>
                  <TableHead>Doctor</TableHead>
                  <TableHead>Amount</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Provider</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(payments ?? []).map((payment) => (
                  <TableRow key={payment.id}>
                    <TableCell className="font-medium">
                      {payment.patientName ?? payment.patientEmail ?? "—"}
                    </TableCell>
                    <TableCell>{payment.doctorName ?? "—"}</TableCell>
                    <TableCell>
                      {payment.currency === "PHP"
                        ? "₱"
                        : `${payment.currency} `}
                      {payment.amount.toFixed(2)}
                    </TableCell>
                    <TableCell>
                      <PaymentStatusBadge status={payment.status} />
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-col gap-1">
                        <span>{payment.providerLabel ?? payment.provider}</span>
                        {payment.providerMode === "test" ? (
                          <Badge variant="outline" className="w-fit">
                            Test mode
                          </Badge>
                        ) : null}
                      </div>
                    </TableCell>
                    <TableCell>
                      {new Date(payment.createdAt).toLocaleDateString("en-PH")}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-2">
                        {payment.status === "PENDING" ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={reconcile.isPending}
                            onClick={() => handleReconcile(payment.id)}
                          >
                            <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                            Reconcile
                          </Button>
                        ) : null}
                        {payment.status === "PAID" ? (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              setRefundTarget({
                                id: payment.id,
                                amount: payment.amount,
                                currency: payment.currency,
                              })
                            }
                          >
                            <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                            Refund
                          </Button>
                        ) : null}
                        {payment.status !== "PENDING" &&
                        payment.status !== "PAID" ? (
                          <span className="text-xs text-muted-foreground">
                            —
                          </span>
                        ) : null}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
                {!isPending && (payments ?? []).length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={7}
                      className="py-8 text-center text-sm text-muted-foreground"
                    >
                      No payments recorded yet.
                    </TableCell>
                  </TableRow>
                ) : null}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      <Dialog
        open={refundTarget !== null}
        onOpenChange={(open) => {
          if (!open) {
            setRefundTarget(null)
            setReason("")
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Refund payment</DialogTitle>
            <DialogDescription>
              The money is returned to the patient through the payment provider.
              This cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="refund-reason">Reason</Label>
            <Input
              id="refund-reason"
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="Doctor unavailable"
            />
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setRefundTarget(null)}
              disabled={refund.isPending}
            >
              Cancel
            </Button>
            <Button
              size="sm"
              disabled={refund.isPending || reason.trim().length < 3}
              onClick={handleRefund}
            >
              <CreditCard className="mr-1.5 h-3.5 w-3.5" />
              {refund.isPending ? "Refunding…" : "Refund"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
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
    default:
      return <Badge variant="outline">{status}</Badge>
  }
}
