"use client"

import { Button } from "@workspace/ui/components/button"
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@workspace/ui/components/dialog"
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@workspace/ui/components/empty"
import { Separator } from "@workspace/ui/components/separator"
import { Spinner } from "@workspace/ui/components/spinner"
import { Switch } from "@workspace/ui/components/switch"
import { toast } from "@workspace/ui/components/toast"
import {
  AlertTriangle,
  ClipboardList,
  Download,
  FileText,
  History,
  ShieldCheck,
  Trash2,
} from "lucide-react"
import { useRouter } from "next/navigation"
import { useState } from "react"
import { SettingsLayout } from "@/components/settings-layout"
import type { ConsentType } from "@/hooks/use-consent"
import {
  CONSENT_HISTORY_LABELS,
  CONSENT_TYPES,
  useConsentExport,
  useConsentLogs,
  useConsentStatus,
  useRecordConsent,
} from "@/hooks/use-consent"
import { useDeleteAccount } from "@/hooks/use-users"
import { authClient } from "@/lib/auth-client"

export default function PrivacyConsentPage() {
  const { data: logs = [], isPending } = useConsentLogs()
  const consentStatus = useConsentStatus()
  const recordConsent = useRecordConsent()
  const exportJson = useConsentExport("json")
  const exportCsv = useConsentExport("csv")
  const [pendingChanges, setPendingChanges] = useState<Set<string>>(new Set())
  const [exporting, setExporting] = useState<"json" | "csv" | null>(null)

  const router = useRouter()
  const deleteAccount = useDeleteAccount()
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [deleteConfirmed, setDeleteConfirmed] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)

  const handleDeleteAccount = async () => {
    if (!deleteConfirmed) return
    setIsDeleting(true)
    try {
      await deleteAccount.mutateAsync()
      toast.add({
        title: "Your account has been deactivated and anonymized.",
        type: "success",
      })
      try {
        await authClient.signOut()
      } catch {
        // Session is already gone after deletion; ignore.
      }
      router.push("/")
    } catch (err) {
      toast.add({
        title: err instanceof Error ? err.message : "Failed to delete account.",
        type: "error",
      })
    } finally {
      setIsDeleting(false)
      setDeleteOpen(false)
      setDeleteConfirmed(false)
    }
  }

  const handleToggle = (consentType: string, granted: boolean) => {
    setPendingChanges((prev) => new Set(prev).add(consentType))

    recordConsent.mutate(
      { consentType: consentType as ConsentType, granted },
      {
        onSuccess: () => {
          toast.add({
            title: granted
              ? "Consent granted successfully"
              : "Consent revoked successfully",
            type: "success",
          })
        },
        onError: (err: { message?: string }) => {
          toast.add({
            title: err.message || "Failed to update consent preference",
            type: "error",
          })
        },
        onSettled: () => {
          setPendingChanges((prev) => {
            const next = new Set(prev)
            next.delete(consentType)
            return next
          })
        },
      },
    )
  }

  /**
   * Download the consent history.
   *
   * The API renders the file (JSON or CSV); the browser only saves it.
   */
  const handleExport = async (format: "json" | "csv") => {
    setExporting(format)
    try {
      const query = format === "csv" ? exportCsv : exportJson
      const result = await query.refetch()
      const file = result.data
      if (!file) {
        throw new Error("The export could not be generated.")
      }
      const blob = new Blob([file.content], { type: file.mimeType })
      const url = URL.createObjectURL(blob)
      const link = document.createElement("a")
      link.href = url
      link.download = file.filename
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
      toast.add({
        title: `Consent history exported (${file.recordCount} record(s)).`,
        type: "success",
      })
    } catch (err) {
      toast.add({
        title: err instanceof Error ? err.message : "The export failed.",
        type: "error",
      })
    } finally {
      setExporting(null)
    }
  }

  const formatDate = (date: Date | string) => {
    return new Date(date).toLocaleDateString("en-PH", {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Asia/Manila",
    })
  }

  return (
    <SettingsLayout>
      <div className="space-y-6">
        {/* Header */}
        <div>
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-primary" />
            Privacy &amp; Data Consent
          </h2>
          <p className="text-sm text-muted-foreground mt-1">
            Manage your data-sharing preferences. Your consent selections are
            recorded in your account history.
          </p>
        </div>

        <Separator />

        {/* Consent Toggles */}
        <div className="space-y-4">
          <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider">
            Consent Preferences
          </h3>

          {CONSENT_TYPES.map((consent) => {
            const isPendingChange = pendingChanges.has(consent.id)
            const isGranted = consentStatus[consent.id] ?? false

            return (
              <Card key={consent.id} className="border-border/60">
                <CardHeader className="pb-3">
                  <div className="flex items-center justify-between">
                    <CardTitle className="text-sm font-semibold">
                      {consent.label}
                    </CardTitle>
                    <div className="flex items-center gap-2">
                      {isPendingChange && (
                        <Spinner className="h-4 w-4 text-muted-foreground" />
                      )}
                      <Switch
                        checked={isGranted}
                        onCheckedChange={(checked) =>
                          handleToggle(consent.id, checked)
                        }
                        disabled={isPendingChange || recordConsent.isPending}
                        aria-label={`Toggle ${consent.label}`}
                      />
                    </div>
                  </div>
                  <CardDescription className="text-xs">
                    {consent.description}
                  </CardDescription>
                </CardHeader>
              </Card>
            )
          })}
        </div>

        <Separator />

        {/* Consent History */}
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider flex items-center gap-2">
              <History className="h-4 w-4" />
              Consent History
            </h3>
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                className="text-xs h-8"
                disabled={exporting !== null}
                onClick={() => handleExport("json")}
              >
                {exporting === "json" ? (
                  <Spinner className="mr-1.5 h-3.5 w-3.5" />
                ) : (
                  <Download className="mr-1.5 h-3.5 w-3.5" />
                )}
                Export JSON
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="text-xs h-8"
                disabled={exporting !== null}
                onClick={() => handleExport("csv")}
              >
                {exporting === "csv" ? (
                  <Spinner className="mr-1.5 h-3.5 w-3.5" />
                ) : (
                  <Download className="mr-1.5 h-3.5 w-3.5" />
                )}
                Export CSV
              </Button>
            </div>
          </div>

          {isPending ? (
            <div className="flex justify-center py-8">
              <Spinner className="h-6 w-6 text-muted-foreground" />
            </div>
          ) : logs.length === 0 ? (
            <Empty className="py-8">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <ClipboardList className="h-4 w-4" />
                </EmptyMedia>
                <EmptyTitle className="text-sm">
                  No consent records yet
                </EmptyTitle>
                <EmptyDescription className="text-xs">
                  Your consent preferences will appear here once you make a
                  selection.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <div className="space-y-2">
              {logs.slice(0, 20).map((log) => {
                const consentLabel =
                  CONSENT_HISTORY_LABELS[log.consentType] ?? log.consentType
                const scopeLabel = log.appointmentId
                  ? "Appointment-specific"
                  : "Account-wide"

                return (
                  <div
                    key={log.id}
                    className="flex items-center justify-between p-3 bg-muted/30 rounded-lg border border-border/20 text-xs"
                  >
                    <div className="flex items-center gap-3">
                      <div
                        className={`h-7 w-7 rounded-full flex items-center justify-center shrink-0 ${
                          log.granted
                            ? "bg-success/10 text-success"
                            : "bg-destructive/10 text-destructive"
                        }`}
                      >
                        <FileText className="h-3.5 w-3.5" />
                      </div>
                      <div>
                        <p className="font-medium text-foreground">
                          {consentLabel}
                        </p>
                        <p className="text-muted-foreground">
                          {log.granted ? "Granted" : "Revoked"} &middot;{" "}
                          {scopeLabel} &middot; {formatDate(log.createdAt)}
                        </p>
                        {log.policyVersion ? (
                          <p className="text-muted-foreground">
                            Notice version {log.policyVersion}
                          </p>
                        ) : null}
                      </div>
                    </div>
                    <span
                      className={`text-xs font-bold uppercase ${
                        log.granted ? "text-success" : "text-destructive"
                      }`}
                    >
                      {log.granted ? "Active" : "Inactive"}
                    </span>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        <Separator />

        {/* Delete Account */}
        <Card className="border-destructive/30">
          <CardHeader className="pb-3">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <CardTitle className="text-sm font-semibold flex items-center gap-2">
                  <Trash2 className="h-4 w-4 text-destructive" />
                  Delete Account
                </CardTitle>
                <CardDescription className="text-xs">
                  Deactivate your account and remove direct identifiers.
                  Clinical history required for care, audit, and legal retention
                  is kept in anonymized form. This action cannot be undone.
                </CardDescription>
              </div>
              <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
                <DialogTrigger
                  render={
                    <Button variant="destructive" size="sm">
                      Delete Account
                    </Button>
                  }
                />
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                      <AlertTriangle className="h-4 w-4 text-destructive" />
                      Delete your account?
                    </DialogTitle>
                    <DialogDescription>
                      This deactivates your account, removes direct identifiers
                      and sign-in access, and signs you out. Appointment and
                      medical-record history is retained in anonymized form for
                      care, audit, and legal retention.
                    </DialogDescription>
                  </DialogHeader>
                  <label className="flex items-start gap-2 text-xs text-muted-foreground">
                    <input
                      type="checkbox"
                      checked={deleteConfirmed}
                      onChange={(e) => setDeleteConfirmed(e.target.checked)}
                      className="mt-0.5"
                    />
                    I understand my account will be deactivated and cannot be
                    reactivated.
                  </label>
                  <DialogFooter>
                    <DialogClose
                      render={
                        <Button variant="outline" disabled={isDeleting}>
                          Cancel
                        </Button>
                      }
                    />
                    <Button
                      variant="destructive"
                      disabled={!deleteConfirmed || isDeleting}
                      onClick={handleDeleteAccount}
                    >
                      {isDeleting ? "Deleting..." : "Delete Account"}
                    </Button>
                  </DialogFooter>
                </DialogContent>
              </Dialog>
            </div>
          </CardHeader>
        </Card>
      </div>
    </SettingsLayout>
  )
}
