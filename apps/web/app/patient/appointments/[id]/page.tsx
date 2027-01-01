"use client"

import type { AvailableSlotDto } from "@workspace/shared"
import { toPHTDate } from "@workspace/shared/utils/pht.util"
import { Avatar, AvatarFallback } from "@workspace/ui/components/avatar"
import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card"
import { DatePicker } from "@workspace/ui/components/date-picker"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@workspace/ui/components/dialog"
import { Label } from "@workspace/ui/components/label"
import { Separator } from "@workspace/ui/components/separator"
import { Spinner } from "@workspace/ui/components/spinner"
import { Textarea } from "@workspace/ui/components/textarea"
import { toast } from "@workspace/ui/components/toast"
import {
  ArrowLeft,
  Calendar,
  CalendarClock,
  CheckCircle,
  ClipboardList,
  Clock,
  MapPin,
  Phone,
  RefreshCw,
  ShieldOff,
  Star,
  Trash2,
  User,
  Video,
} from "lucide-react"
import { useParams, useRouter } from "next/navigation"
import { useState } from "react"
import { ConsultationRoom } from "@/components/consultation-room"
import { ErrorAlert } from "@/components/error-alert"
import { MedicalDocumentsCard } from "@/components/medical-documents"
import { PaymentCard } from "@/components/payment-card"
import { StatusBadge } from "@/components/status-badge"
import { TimeSlotPicker } from "@/components/time-slot-picker"
import {
  useAppointment,
  useAvailableSlots,
  useCancelAppointment,
  useRescheduleAppointment,
} from "@/hooks/use-appointments"
import { useRevokeAppointmentConsent } from "@/hooks/use-consent"
import { useAppointmentConsultation } from "@/hooks/use-records"
import { useCheckReview, useCreateReview } from "@/hooks/use-reviews"
import { useJoinRoom } from "@/hooks/use-video"
import { toDate } from "@/lib/dates"
import { AfterVisitSummary } from "./_components/after-visit-summary"

/** Format a call duration (seconds) as "Xm Ys" (or "Xs" under a minute). */
function formatCallDuration(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  if (minutes === 0) return `${seconds}s`
  return seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`
}

export default function AppointmentDetailPage() {
  const params = useParams()
  const router = useRouter()
  const id = params.id as string

  // Video session states — persist across refreshes
  const [activeCallToken, setActiveCallToken] = useState<string | null>(() => {
    if (typeof window !== "undefined") {
      return sessionStorage.getItem(`call-token-${id}`)
    }
    return null
  })
  const [activeCallUrl, setActiveCallUrl] = useState<string | null>(() => {
    if (typeof window !== "undefined") {
      return sessionStorage.getItem(`call-url-${id}`)
    }
    return null
  })

  // Wrapper functions that persist to sessionStorage
  const saveCallToken = (token: string | null) => {
    setActiveCallToken(token)
    if (token) {
      sessionStorage.setItem(`call-token-${id}`, token)
    } else {
      sessionStorage.removeItem(`call-token-${id}`)
    }
  }
  const saveCallUrl = (url: string | null) => {
    setActiveCallUrl(url)
    if (url) {
      sessionStorage.setItem(`call-url-${id}`, url)
    } else {
      sessionStorage.removeItem(`call-url-${id}`)
    }
  }

  // Reschedule states
  const [showRescheduleDialog, setShowRescheduleDialog] = useState(false)
  const [rescheduleDate, setRescheduleDate] = useState("")
  const [rescheduleSlot, setRescheduleSlot] = useState<AvailableSlotDto | null>(
    null,
  )

  // Review states
  const [reviewRating, setReviewRating] = useState(5)
  const [reviewComment, setReviewComment] = useState("")

  // Cancel confirmation dialog state
  const [showCancelDialog, setShowCancelDialog] = useState(false)

  // Consent revocation dialog state
  const [showRevokeDialog, setShowRevokeDialog] = useState(false)

  // 1. Fetch appointment details (react-query)
  const { data: appt, isPending, error, refetch } = useAppointment(id)

  // 2. Fetch consultation record (if appointment is completed)
  const { data: consultation } = useAppointmentConsultation(
    appt?.status === "COMPLETED" ? id : "",
  )

  // 2b. Check if patient has reviewed this appointment
  const { data: reviewCheck } = useCheckReview(
    appt?.status === "COMPLETED" ? id : "",
  )
  const createReviewMutation = useCreateReview()

  // 3. Cancel mutation
  const cancelMutation = useCancelAppointment()

  // 3b. Withdraw the consultation data-sharing consent
  const revokeConsentMutation = useRevokeAppointmentConsent()

  // 4. Reschedule mutation
  const rescheduleMutation = useRescheduleAppointment()

  // 5. Join video room mutation
  const joinRoomMutation = useJoinRoom()

  // 6. Fetch available slots for reschedule
  const { data: rescheduleSlots = [], isPending: slotsLoading } =
    useAvailableSlots(appt?.doctorId ?? "", rescheduleDate)

  // Handle Join Session
  const handleJoinCall = () => {
    toast({
      title: "Initiating secure video consultation room...",
      type: "loading",
      ...{
        id: "video-join",
      },
    })

    joinRoomMutation.mutate(
      { appointmentId: id },
      {
        onSuccess: (data) => {
          toast.dismiss("video-join")
          if (data.token && data.url) {
            saveCallToken(data.token)
            saveCallUrl(data.url)
            toast({ title: "Joined video room!", type: "success" })
          } else {
            toast({
              title: "Invalid token payload returned from video room service",
              type: "error",
            })
          }
        },
        onError: (err) => {
          toast.dismiss("video-join")
          toast({
            title:
              err.message ||
              "Failed to initialize LiveKit room. Verify configurations.",
            type: "error",
          })
        },
      },
    )
  }

  // Handle Cancel Session
  const handleCancel = () => {
    setShowCancelDialog(false)
    toast({
      title: "Processing cancellation...",
      type: "loading",
      ...{ id: "cancel-appt" },
    })

    cancelMutation.mutate(
      { id },
      {
        onSuccess: () => {
          toast({
            title: "Appointment successfully cancelled",
            type: "success",
            ...{
              id: "cancel-appt",
            },
          })
        },
        onError: (err) => {
          toast({
            title: err.message || "Failed to cancel appointment",
            type: "error",
            ...{
              id: "cancel-appt",
            },
          })
        },
      },
    )
  }

  // Handle the withdrawal of the consultation data-sharing consent
  const handleRevokeConsent = () => {
    setShowRevokeDialog(false)
    toast({
      title: "Withdrawing your consent...",
      type: "loading",
      ...{ id: "revoke-consent" },
    })

    revokeConsentMutation.mutate(
      { appointmentId: id },
      {
        onSuccess: () => {
          toast({
            title:
              "Consent withdrawn — the appointment was cancelled and the doctor notified.",
            type: "success",
            ...{ id: "revoke-consent" },
          })
          refetch()
        },
        onError: (err) => {
          toast({
            title: err.message || "Failed to withdraw the consent",
            type: "error",
            ...{ id: "revoke-consent" },
          })
        },
      },
    )
  }

  // Handle Submit Review
  const handleSubmitReview = () => {
    if (reviewRating < 1 || reviewRating > 5) {
      toast({
        title: "Please select a rating between 1 and 5",
        type: "error",
      })
      return
    }

    toast({
      title: "Submitting review...",
      type: "loading",
      ...{ id: "review" },
    })

    createReviewMutation.mutate(
      {
        appointmentId: id,
        rating: reviewRating,
        comment: reviewComment.trim() || undefined,
      },
      {
        onSuccess: () => {
          toast({
            title: "Review submitted successfully!",
            type: "success",
            ...{ id: "review" },
          })
          setReviewRating(5)
          setReviewComment("")
        },
        onError: (err: { message?: string }) => {
          toast({
            title: err.message || "Failed to submit review",
            type: "error",
            ...{
              id: "review",
            },
          })
        },
      },
    )
  }

  // Handle Reschedule
  const handleReschedule = () => {
    if (!rescheduleSlot) {
      toast({ title: "Please select a new time slot", type: "error" })
      return
    }

    toast({
      title: "Rescheduling appointment...",
      type: "loading",
      ...{ id: "reschedule-appt" },
    })

    rescheduleMutation.mutate(
      {
        id,
        startTime: rescheduleSlot.startTime,
        endTime: rescheduleSlot.endTime,
      },
      {
        onSuccess: () => {
          toast({
            title: "Appointment rescheduled successfully",
            type: "success",
            ...{
              id: "reschedule-appt",
            },
          })
          setShowRescheduleDialog(false)
          setRescheduleDate("")
          setRescheduleSlot(null)
          refetch()
        },
        onError: (err) => {
          toast({
            title: err.message || "Failed to reschedule",
            type: "error",
            ...{
              id: "reschedule-appt",
            },
          })
        },
      },
    )
  }

  // Format price helper (PHP currency ₱)
  const formatPrice = (price: number) => {
    return new Intl.NumberFormat("en-PH", {
      style: "currency",
      currency: "PHP",
    }).format(price)
  }

  if (isPending) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <Spinner className="size-10 text-primary" />
          <p className="text-muted-foreground text-sm font-semibold animate-pulse">
            Retrieving appointment details...
          </p>
        </div>
      </div>
    )
  }

  if (error || !appt) {
    return (
      <ErrorAlert
        title="Failed to retrieve appointment"
        description={
          error?.message ||
          "This appointment details could not be found or you do not have permission to view it."
        }
        actionLabel="Back to appointments"
        onAction={() => router.push("/patient/appointments")}
        className="my-12"
      />
    )
  }

  const dateStr = toDate(appt, "startTime").toLocaleDateString(undefined, {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric",
    timeZone: "Asia/Manila",
  })

  const timeStr = toDate(appt, "startTime").toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
    timeZone: "Asia/Manila",
  })

  const endTimeStr = toDate(appt, "endTime").toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
    timeZone: "Asia/Manila",
  })

  const isCancellable = appt.status === "BOOKED" || appt.status === "CONFIRMED"
  const isJoinable =
    appt.status === "CONFIRMED" || appt.status === "IN_PROGRESS"

  // Render WebRTC Video Calling Screen directly if call is active
  if (activeCallToken && activeCallUrl) {
    return (
      <div className="flex h-full flex-1 flex-col gap-4 rounded-xl">
        {/* Call bar */}
        <div className="flex items-center justify-between bg-card border border-border/40 rounded-xl p-4 shadow-sm">
          <div className="flex items-center gap-3">
            <span className="relative flex h-3 w-3">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-destructive opacity-75"></span>
              <span className="relative inline-flex rounded-full h-3 w-3 bg-destructive"></span>
            </span>
            <span className="font-bold text-sm text-foreground">
              Live consultation session with {appt.doctor?.user?.name}
            </span>
          </div>
          <Button
            size="sm"
            variant="destructive"
            className="text-xs h-8 font-semibold shadow-xs"
            onClick={() => {
              saveCallToken(null)
              saveCallUrl(null)
              toast({ title: "Left the consultation room.", type: "info" })
              // F-CONSULT-05: Redirect to post-visit appointments list
              router.push("/patient/appointments")
            }}
          >
            Leave Consultation Room
          </Button>
        </div>

        {/* LiveKit Calling Container */}
        <div className="relative h-[70vh] rounded-2xl border border-border/50 bg-black overflow-hidden shadow-2xl">
          <ConsultationRoom
            token={activeCallToken}
            serverUrl={activeCallUrl}
            waitingVariant="overlay"
            waitingLabel="Your doctor will join the consultation shortly"
            onDisconnected={() => {
              saveCallToken(null)
              saveCallUrl(null)
              // F-CONSULT-05: Redirect to post-visit appointments list
              router.push("/patient/appointments")
            }}
          />
        </div>
      </div>
    )
  }

  return (
    <div className="flex h-full flex-1 flex-col gap-4 rounded-xl">
      {/* Premium Header */}
      <div className="flex items-center gap-3 text-left">
        <Button
          variant="ghost"
          size="icon"
          aria-label="Back to appointments"
          className="h-9 w-9 text-muted-foreground hover:text-foreground"
          onClick={() => router.push("/patient/appointments")}
        >
          <ArrowLeft className="h-5 w-5" />
        </Button>
        <Separator orientation="vertical" className="h-6" />
        <div>
          <span className="font-bold tracking-tight text-sm text-foreground flex items-center gap-1.5">
            Appointment Details
          </span>
          <p className="text-xs text-muted-foreground">
            Appointment ID: {appt.id}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Primary Details Card */}
        <Card className="lg:col-span-2 text-left">
          <CardHeader className="px-6 pt-6 pb-4">
            <div className="flex items-center justify-between gap-4 flex-wrap">
              <StatusBadge status={appt.status} />
              <span className="text-xs text-muted-foreground font-semibold flex items-center gap-1">
                {appt.type === "VIDEO" && <Video className="h-3.5 w-3.5" />}
                {appt.type === "PHONE" && <Phone className="h-3.5 w-3.5" />}
                {appt.type === "IN_PERSON" && (
                  <MapPin className="h-3.5 w-3.5" />
                )}
                {appt.type} Consultation
              </span>
            </div>
            <CardTitle className="text-xl font-bold mt-3">
              Consultation with {appt.doctor?.user?.name}
            </CardTitle>
            <CardDescription className="text-xs font-semibold">
              Specialization: {appt.doctor?.specialty}
            </CardDescription>
          </CardHeader>

          <CardContent className="p-6 space-y-6">
            <Separator className="bg-border/30" />

            {/* Time details in PHT */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 bg-muted/20 border border-border/20 rounded-xl p-4 text-sm">
              <div className="space-y-1">
                <span className="text-xs text-muted-foreground uppercase font-bold tracking-wider">
                  Date
                </span>
                <p className="font-semibold text-foreground flex items-center gap-2">
                  <Calendar className="h-4 w-4 text-primary" />
                  {dateStr}
                </p>
              </div>
              <div className="space-y-1">
                <span className="text-xs text-muted-foreground uppercase font-bold tracking-wider">
                  Scheduled Slot (PHT Timezone)
                </span>
                <p className="font-semibold text-foreground flex items-center gap-2">
                  <Clock className="h-4 w-4 text-primary" />
                  {timeStr} — {endTimeStr}
                </p>
              </div>
            </div>

            {/* Intake forms summaries */}
            <div className="space-y-4">
              <div className="space-y-1.5">
                <span className="text-xs text-muted-foreground uppercase font-bold tracking-wider">
                  Reason for Visit
                </span>
                <div className="bg-muted/10 border border-border/20 rounded-xl p-3.5 text-sm leading-relaxed text-foreground">
                  {appt.reason || "No summary provided."}
                </div>
              </div>

              {appt.symptoms && (
                <div className="space-y-1.5">
                  <span className="text-xs text-muted-foreground uppercase font-bold tracking-wider">
                    Symptom Intake Description
                  </span>
                  <div className="bg-muted/10 border border-border/20 rounded-xl p-3.5 text-sm leading-relaxed italic text-foreground/90">
                    &ldquo;{appt.symptoms}&rdquo;
                  </div>
                </div>
              )}
            </div>

            {/* Consultation Record (if completed) */}
            {appt.status === "COMPLETED" && consultation && (
              <>
                <AfterVisitSummary
                  instructions={consultation.afterVisitInstructions}
                  followUpDate={consultation.followUpDate}
                  doctorId={appt.doctorId}
                />
                <Separator className="bg-border/30" />
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-xs text-muted-foreground uppercase font-bold tracking-wider flex items-center gap-1">
                      <ClipboardList className="h-3.5 w-3.5" /> Consultation
                      Record
                    </span>
                    {appt.callMetadata && appt.callMetadata.duration > 0 && (
                      <span className="text-xs font-semibold text-muted-foreground bg-muted/30 border border-border/20 rounded-full px-2.5 py-0.5">
                        Call duration:{" "}
                        {formatCallDuration(appt.callMetadata.duration)}
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="bg-muted/20 border border-border/20 rounded-xl p-4 space-y-1">
                      <span className="text-xs text-muted-foreground uppercase font-bold tracking-wider">
                        Diagnosis
                      </span>
                      <p className="text-foreground font-medium text-sm">
                        {consultation.diagnosis || "Not specified"}
                      </p>
                    </div>
                    {consultation.plan && (
                      <div className="bg-muted/20 border border-border/20 rounded-xl p-4 space-y-1">
                        <span className="text-xs text-muted-foreground uppercase font-bold tracking-wider">
                          Treatment Plan
                        </span>
                        <p className="text-foreground text-sm">
                          {consultation.plan}
                        </p>
                      </div>
                    )}
                  </div>

                  {consultation.doctorNotes && (
                    <div className="bg-muted/10 border border-border/20 rounded-xl p-3.5 text-sm leading-relaxed text-foreground italic space-y-1">
                      <span className="text-xs text-muted-foreground uppercase font-bold tracking-wider not-italic">
                        Doctor&apos;s Notes
                      </span>
                      <p className="mt-1">
                        &ldquo;{consultation.doctorNotes}&rdquo;
                      </p>
                    </div>
                  )}

                  {consultation.prescriptions?.length > 0 && (
                    <div className="space-y-2">
                      <span className="text-xs text-muted-foreground uppercase font-bold tracking-wider">
                        Prescriptions ({consultation.prescriptions?.length})
                      </span>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {consultation.prescriptions?.map((rx) => (
                          <div
                            key={rx.id}
                            className="bg-primary/5 border border-primary/10 rounded-lg p-3 text-xs space-y-1"
                          >
                            <p className="font-bold text-foreground">
                              {rx.medicationName}
                            </p>
                            <p className="text-muted-foreground">
                              {rx.dosage} &middot; {rx.frequency} &middot;{" "}
                              {rx.duration}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}
          </CardContent>

          <CardFooter className="border-t border-border/15 py-4 px-6 flex justify-end gap-3 flex-wrap">
            {appt.status === "COMPLETED" ? (
              <Button
                variant="outline"
                size="sm"
                className="text-xs h-9 border-border/60"
                onClick={() => router.push("/patient/records")}
              >
                <ClipboardList className="h-4 w-4 mr-1.5" />
                View Full Medical Record
              </Button>
            ) : (
              <>
                {isCancellable && (
                  <>
                    <Button
                      variant="outline"
                      size="sm"
                      className="text-xs h-9 border-border/60 text-destructive hover:bg-destructive/5 hover:text-destructive hover:border-destructive/30"
                      disabled={cancelMutation.isPending}
                      onClick={() => setShowCancelDialog(true)}
                    >
                      <Trash2 className="h-4 w-4 mr-1.5" />
                      Cancel
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="text-xs h-9 border-border/60"
                      onClick={() => {
                        setRescheduleDate(toPHTDate(new Date()))
                        setShowRescheduleDialog(true)
                      }}
                    >
                      <CalendarClock className="h-4 w-4 mr-1.5" />
                      Reschedule
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="text-xs h-9 border-border/60"
                      disabled={revokeConsentMutation.isPending}
                      onClick={() => setShowRevokeDialog(true)}
                    >
                      <ShieldOff className="h-4 w-4 mr-1.5" />
                      Withdraw consent
                    </Button>
                  </>
                )}

                {isJoinable && (
                  <Button
                    size="sm"
                    className="text-xs h-9 font-bold flex items-center gap-1.5 shadow-sm"
                    disabled={joinRoomMutation.isPending}
                    onClick={handleJoinCall}
                  >
                    {joinRoomMutation.isPending ? (
                      <>
                        <Spinner className="size-4" />
                        Connecting...
                      </>
                    ) : (
                      <>
                        <Video className="h-4 w-4" />
                        Join Consultation Room
                      </>
                    )}
                  </Button>
                )}
              </>
            )}
          </CardFooter>
        </Card>

        {/* Reschedule Dialog */}
        <Dialog
          open={showRescheduleDialog}
          onOpenChange={setShowRescheduleDialog}
        >
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <RefreshCw className="h-5 w-5 text-primary" />
                Reschedule Appointment
              </DialogTitle>
              <DialogDescription className="text-xs">
                Select a new date and time slot for your consultation with{" "}
                <strong>{appt.doctor?.user?.name}</strong>.
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-4 py-2">
              <div className="space-y-2">
                <Label htmlFor="reschedule-date">New Date</Label>
                <DatePicker
                  id="reschedule-date"
                  min={toPHTDate(new Date())}
                  value={rescheduleDate}
                  onChange={(val) => {
                    setRescheduleDate(val)
                    setRescheduleSlot(null)
                  }}
                  placeholder="Pick a date"
                />
              </div>

              <div className="space-y-2">
                <Label>New Time Slot</Label>
                <TimeSlotPicker
                  slots={rescheduleSlots}
                  selectedSlot={rescheduleSlot}
                  onSelect={setRescheduleSlot}
                  isLoading={slotsLoading}
                />
              </div>
            </div>

            <DialogFooter>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setShowRescheduleDialog(false)
                  setRescheduleDate("")
                  setRescheduleSlot(null)
                }}
              >
                Cancel
              </Button>
              <Button
                size="sm"
                disabled={!rescheduleSlot || rescheduleMutation.isPending}
                onClick={handleReschedule}
              >
                {rescheduleMutation.isPending ? (
                  <>
                    <Spinner className="mr-2 size-3.5" />
                    Rescheduling...
                  </>
                ) : (
                  "Confirm Reschedule"
                )}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Cancel Confirmation Dialog */}
        <Dialog open={showCancelDialog} onOpenChange={setShowCancelDialog}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Cancel Appointment</DialogTitle>
              <DialogDescription>
                Are you sure you want to cancel this appointment with{" "}
                <strong>{appt.doctor?.user?.name}</strong>? This action cannot
                be undone.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter className="gap-2 sm:gap-0">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowCancelDialog(false)}
                disabled={cancelMutation.isPending}
              >
                Keep Appointment
              </Button>
              <Button
                variant="destructive"
                size="sm"
                onClick={handleCancel}
                disabled={cancelMutation.isPending}
              >
                {cancelMutation.isPending ? "Cancelling..." : "Yes, Cancel"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Consent revocation dialog */}
        <Dialog open={showRevokeDialog} onOpenChange={setShowRevokeDialog}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Withdraw data-sharing consent</DialogTitle>
              <DialogDescription>
                You gave explicit consent to share your patient profile, weight,
                height, allergies, medical history, reason for this visit and
                symptoms with <strong>{appt.doctor?.user?.name}</strong> for
                this consultation. Withdrawing it ends the consultation: the
                appointment will be cancelled, the doctor will be notified and
                the appointment will no longer be payable. The remote-
                consultation consent for this appointment is withdrawn with it.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter className="gap-2 sm:gap-0">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowRevokeDialog(false)}
                disabled={revokeConsentMutation.isPending}
              >
                Keep Consent
              </Button>
              <Button
                variant="destructive"
                size="sm"
                onClick={handleRevokeConsent}
                disabled={revokeConsentMutation.isPending}
              >
                {revokeConsentMutation.isPending
                  ? "Withdrawing..."
                  : "Withdraw Consent"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Medical Documents (private, shared with assigned doctor) */}
        <div className="lg:col-span-2">
          <MedicalDocumentsCard appointmentId={id} allowUpload />
        </div>

        {/* Doctor Summary Sidebar Card */}
        <div className="space-y-6">
          <PaymentCard
            appointmentId={id}
            amount={Number(appt.doctor?.pricePerVisit) || undefined}
          />
          <Card className="text-left">
            <CardHeader>
              <CardTitle className="text-base font-bold flex items-center gap-1.5">
                <User className="h-4 w-4 text-primary" />
                Doctor Specialist
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex gap-3 items-center">
                <Avatar className="border border-primary/20 shrink-0">
                  <AvatarFallback className="bg-primary/10 text-primary font-bold uppercase text-sm">
                    {appt.doctor?.user?.name?.[0] ||
                      appt.doctor?.user?.email?.[0]}
                  </AvatarFallback>
                </Avatar>
                <div>
                  <h4 className="font-semibold text-sm text-foreground">
                    {appt.doctor?.user?.name}
                  </h4>
                  <Badge
                    variant="secondary"
                    className="text-xs mt-0.5 leading-none"
                  >
                    {appt.doctor?.specialty}
                  </Badge>
                </div>
              </div>

              <Separator className="bg-border/30" />

              <div className="space-y-3 text-xs leading-relaxed text-muted-foreground">
                <div className="flex justify-between items-center">
                  <span>Consultation Price:</span>
                  <strong className="text-foreground text-sm font-bold">
                    {formatPrice(Number(appt.doctor?.pricePerVisit) || 0)}
                  </strong>
                </div>
                {appt.doctor?.clinicAddress && (
                  <div className="space-y-1">
                    <span>Clinic Address:</span>
                    <p className="text-foreground font-medium text-right truncate">
                      {appt.doctor?.clinicAddress}
                    </p>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Review Section (only for completed appointments) */}
        {appt.status === "COMPLETED" && (
          <div className="space-y-4">
            {reviewCheck?.hasReviewed ? (
              <Card>
                <CardContent className="pt-6">
                  <div className="flex items-center gap-2 text-sm text-muted-foreground">
                    <CheckCircle className="h-4 w-4 text-success" />
                    <span>You have already reviewed this consultation.</span>
                  </div>
                  {reviewCheck.review && (
                    <div className="mt-3 p-3 bg-muted/30 rounded-lg">
                      <div className="flex items-center gap-1 mb-1">
                        {Array.from({ length: 5 }).map((_, i) => (
                          <Star
                            key={i}
                            className={`h-4 w-4 ${
                              i < (reviewCheck.review?.rating ?? 0)
                                ? "text-warning fill-warning"
                                : "text-muted-foreground"
                            }`}
                          />
                        ))}
                        <span className="text-xs text-muted-foreground ml-1">
                          {reviewCheck.review?.rating}/5
                        </span>
                      </div>
                      {reviewCheck.review?.comment && (
                        <p className="text-sm text-muted-foreground">
                          {reviewCheck.review?.comment}
                        </p>
                      )}
                    </div>
                  )}
                </CardContent>
              </Card>
            ) : (
              <Card>
                <CardContent className="pt-6 space-y-4">
                  <div>
                    <h3 className="text-sm font-semibold flex items-center gap-2">
                      <Star className="h-4 w-4 text-warning" />
                      Rate Your Consultation
                    </h3>
                    <p className="text-xs text-muted-foreground">
                      Share your experience with Dr. {appt.doctor?.user?.name}
                    </p>
                  </div>

                  {/* Star Rating */}
                  <div className="flex items-center gap-1">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <Button
                        variant="ghost"
                        size="icon-lg"
                        key={star}
                        type="button"
                        onClick={() => setReviewRating(star)}
                        className="hover:bg-transparent"
                      >
                        <Star
                          className={`h-8 w-8 ${
                            star <= reviewRating
                              ? "text-warning fill-warning"
                              : "text-muted-foreground hover:text-warning"
                          }`}
                        />
                      </Button>
                    ))}
                    <span className="ml-2 text-sm text-muted-foreground">
                      {reviewRating}/5
                    </span>
                  </div>

                  {/* Comment */}
                  <div className="space-y-2">
                    <Label htmlFor="review-comment" className="text-xs">
                      Comments (optional)
                    </Label>
                    <Textarea
                      id="review-comment"
                      placeholder="How was your consultation experience?"
                      value={reviewComment}
                      onChange={(e) => setReviewComment(e.target.value)}
                      maxLength={500}
                    />
                  </div>

                  <Button
                    size="sm"
                    onClick={handleSubmitReview}
                    disabled={createReviewMutation.isPending}
                  >
                    {createReviewMutation.isPending ? (
                      <>
                        <Spinner className="mr-2 size-4" />
                        Submitting...
                      </>
                    ) : (
                      <>
                        <Star className="mr-2 h-4 w-4" />
                        Submit Review
                      </>
                    )}
                  </Button>
                </CardContent>
              </Card>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
