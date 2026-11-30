"use client"

import { Button } from "@workspace/ui/components/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card"
import { Spinner } from "@workspace/ui/components/spinner"
import { toast } from "@workspace/ui/components/toast"
import { CreditCard, ShieldCheck } from "lucide-react"
import { useParams, useRouter } from "next/navigation"
import { useEffect, useState } from "react"
import { useConfirmPayment, useMyPayments } from "@/hooks/use-payments"

/**
 * Local test checkout page.
 *
 * A real gateway hosts its own checkout page (GCash, Maya, cards) and the
 * patient returns to the appointment afterwards. The local test provider
 * keeps the same flow inside the app so the whole booking → payment →
 * receipt path can be exercised without a gateway account.
 */
export default function TestCheckoutPage() {
  const params = useParams()
  const router = useRouter()
  const reference = params.reference as string

  const { data: payments, isPending } = useMyPayments()
  const confirmPayment = useConfirmPayment()
  const [processed, setProcessed] = useState(false)

  const payment = payments?.find((item) => item.reference === reference)

  // A payment that is already settled goes straight back to the appointment.
  useEffect(() => {
    if (payment?.status === "PAID" && !processed) {
      router.replace(`/patient/appointments/${payment.appointmentId}`)
    }
  }, [payment, processed, router])

  const handlePay = async () => {
    try {
      const result = await confirmPayment.mutateAsync({ reference })
      setProcessed(true)
      toast.add({
        title: "Payment received. Thank you!",
        type: "success",
      })
      router.push(`/patient/appointments/${result.appointmentId}`)
    } catch (error) {
      toast.add({
        title: error instanceof Error ? error.message : "The payment failed.",
        type: "error",
      })
    }
  }

  return (
    <div className="mx-auto w-full max-w-lg py-8">
      <Card className="text-left">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-lg font-bold">
            <CreditCard className="h-5 w-5 text-primary" />
            Consultation payment
          </CardTitle>
          <CardDescription className="text-xs">
            This is the local test checkout. No real money is transferred.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {isPending ? (
            <p className="text-sm text-muted-foreground">Loading payment…</p>
          ) : !payment ? (
            <p className="text-sm text-destructive">
              This payment could not be found.
            </p>
          ) : (
            <>
              <div className="flex items-center justify-between text-sm">
                <span className="text-muted-foreground">Doctor</span>
                <span className="font-semibold text-foreground">
                  {payment.doctorName ?? "—"}
                </span>
              </div>
              <div className="flex items-center justify-between text-sm">
                <span className="text-muted-foreground">Amount</span>
                <span className="font-bold text-foreground">
                  {payment.currency === "PHP" ? "₱" : `${payment.currency} `}
                  {payment.amount.toLocaleString("en-PH", {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                </span>
              </div>
              <div className="flex items-center justify-between text-sm">
                <span className="text-muted-foreground">Status</span>
                <span className="font-semibold text-foreground">
                  {payment.status}
                </span>
              </div>
            </>
          )}
        </CardContent>
        <CardFooter className="flex-col gap-2">
          <Button
            className="w-full"
            disabled={
              !payment || confirmPayment.isPending || payment.status === "PAID"
            }
            onClick={handlePay}
          >
            {confirmPayment.isPending ? (
              <>
                <Spinner className="mr-2 size-3.5" />
                Processing…
              </>
            ) : (
              "Pay now"
            )}
          </Button>
          <p className="flex items-center justify-center gap-1 text-xs text-muted-foreground">
            <ShieldCheck className="h-3.5 w-3.5" />
            Payments are processed by the configured gateway.
          </p>
        </CardFooter>
      </Card>
    </div>
  )
}
