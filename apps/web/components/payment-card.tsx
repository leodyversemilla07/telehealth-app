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
import { Spinner } from "@workspace/ui/components/spinner"
import { toast } from "@workspace/ui/components/toast"
import { CheckCircle, CreditCard, Receipt, XCircle } from "lucide-react"
import { useRouter } from "next/navigation"
import {
  useActivePaymentProvider,
  useCreateCheckout,
  useMyPayments,
} from "@/hooks/use-payments"

/**
 * Payment panel of an appointment.
 *
 * The consultation fee is charged before the consultation happens. The amount
 * comes from the doctor (the API derives it from the appointment), so this
 * component only opens a checkout and shows the resulting status. The
 * expected amount is passed in for display before a checkout exists.
 */
export function PaymentCard({
  appointmentId,
  amount,
  currency = "PHP",
}: {
  appointmentId: string
  amount?: number
  currency?: string
}) {
  const router = useRouter()
  const { data: payments, isPending } = useMyPayments()
  const { data: provider } = useActivePaymentProvider()
  const createCheckout = useCreateCheckout()

  const payment = payments?.find((item) => item.appointmentId === appointmentId)
  const isSettled = payment?.status === "PAID"
  const isCancelled = payment?.status === "CANCELLED"
  // The API reports whether the provider runs in test mode — the UI never
  // compares provider names. Before a payment exists the active provider
  // tells us.
  const isTestMode =
    payment?.providerMode === "test" || provider?.testMode === true
  // Before a checkout exists the fee comes from the doctor's listed price.
  const displayAmount = payment?.amount ?? amount
  const displayCurrency = payment?.currency ?? currency

  const handlePay = async () => {
    try {
      const checkout = await createCheckout.mutateAsync({ appointmentId })
      if (!checkout.checkoutUrl) {
        toast.add({
          title: "The payment provider did not return a checkout URL.",
          type: "error",
        })
        return
      }
      // The local test provider returns an internal page; a real gateway
      // returns an external URL the patient pays on.
      if (checkout.checkoutUrl.startsWith("/")) {
        router.push(checkout.checkoutUrl)
      } else {
        window.location.href = checkout.checkoutUrl
      }
    } catch (error) {
      toast.add({
        title:
          error instanceof Error
            ? error.message
            : "The payment could not be started.",
        type: "error",
      })
    }
  }

  return (
    <Card className="text-left">
      <CardHeader>
        <CardTitle className="flex items-center gap-1.5 text-base font-bold">
          <Receipt className="h-4 w-4 text-primary" />
          Consultation Fee
        </CardTitle>
        <CardDescription className="text-xs">
          Pay before the consultation to secure your slot.
        </CardDescription>
        {isTestMode ? (
          <p className="text-xs text-warning">
            Test mode — no real money is charged.
          </p>
        ) : null}
      </CardHeader>
      <CardContent className="space-y-3">
        {isPending ? (
          <p className="text-xs text-muted-foreground">Loading payment…</p>
        ) : isSettled && payment ? (
          <div className="space-y-2">
            <Badge className="gap-1" variant="secondary">
              <CheckCircle className="h-3.5 w-3.5" />
              Paid
            </Badge>
            <p className="text-sm font-semibold text-foreground">
              {formatAmount(payment.amount, payment.currency)}
            </p>
            {payment.paidAt ? (
              <p className="text-xs text-muted-foreground">
                Settled on{" "}
                {new Date(payment.paidAt).toLocaleDateString("en-PH")}
              </p>
            ) : null}
          </div>
        ) : isCancelled && payment ? (
          <div className="space-y-2">
            <Badge className="gap-1" variant="secondary">
              <XCircle className="h-3.5 w-3.5" />
              Payment cancelled
            </Badge>
            <p className="text-xs text-muted-foreground">
              This appointment is no longer payable. Contact support if you were
              charged.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {payment?.status === "FAILED" ? (
              <p className="text-xs text-destructive">
                The previous payment attempt failed. Please try again.
              </p>
            ) : null}
            {displayAmount ? (
              <p className="text-sm font-semibold text-foreground">
                {formatAmount(displayAmount, displayCurrency)}
              </p>
            ) : null}
            <Button
              size="sm"
              className="w-full"
              disabled={createCheckout.isPending}
              onClick={handlePay}
            >
              {createCheckout.isPending ? (
                <>
                  <Spinner className="mr-2 size-3.5" />
                  Opening checkout…
                </>
              ) : (
                <>
                  <CreditCard className="mr-2 h-3.5 w-3.5" />
                  Pay now
                </>
              )}
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

/** Format a minor-unit-free amount, e.g. 750 → "₱750". */
function formatAmount(amount: number, currency: string): string {
  const symbol = currency === "PHP" ? "₱" : `${currency} `
  return `${symbol}${amount.toLocaleString("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`
}
