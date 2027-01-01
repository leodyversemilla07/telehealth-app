"use client"

import { Button } from "@workspace/ui/components/button"
import { Skeleton } from "@workspace/ui/components/skeleton"
import { toast } from "@workspace/ui/components/toast"
import { CheckCheck } from "lucide-react"
import { useMarkAlertsRead, useSecurityAlerts } from "@/hooks/use-users"
import { toDate } from "@/lib/dates"

export function AlertsContent() {
  const { data: alerts = [], isPending } = useSecurityAlerts()
  const markReadMutation = useMarkAlertsRead()
  const unreadCount = alerts.filter((alert) => !alert.read).length

  function handleMarkAllRead() {
    markReadMutation.mutate(undefined, {
      onSuccess: () => {
        toast({
          title: "Security alerts marked as read",
          type: "success",
        })
      },
      onError: () => {
        toast({
          title: "Failed to mark security alerts as read",
          type: "error",
        })
      },
    })
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">Security Alerts</h2>
          <p className="text-sm text-muted-foreground">
            Recent security events on your account
          </p>
        </div>
        {alerts.length > 0 && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleMarkAllRead}
            disabled={unreadCount === 0 || markReadMutation.isPending}
            aria-label="Mark all security alerts as read"
          >
            <CheckCheck className="h-4 w-4" aria-hidden="true" />
            {markReadMutation.isPending ? "Marking..." : "Mark all read"}
          </Button>
        )}
      </div>

      {isPending ? (
        <div className="space-y-2">
          {[1, 2].map((i) => (
            <Skeleton key={i} className="h-12 rounded-lg" />
          ))}
        </div>
      ) : alerts.length === 0 ? (
        <p className="text-sm text-muted-foreground">No security alerts.</p>
      ) : (
        <div className="space-y-2">
          {alerts.slice(0, 10).map((alert) => (
            <div
              key={alert.id}
              className={`p-3 rounded-lg border ${alert.read ? "opacity-60" : ""}`}
            >
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium">{alert.title}</p>
                <span className="text-xs text-muted-foreground">
                  {toDate(alert, "createdAt").toLocaleDateString()}
                </span>
              </div>
              <p className="text-xs text-muted-foreground mt-1">
                {alert.message}
              </p>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
