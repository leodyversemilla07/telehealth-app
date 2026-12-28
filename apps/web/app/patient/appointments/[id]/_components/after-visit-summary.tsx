import { Button } from "@workspace/ui/components/button"
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@workspace/ui/components/card"
import Link from "next/link"

const formatDate = new Intl.DateTimeFormat("en-PH", {
  dateStyle: "long",
  timeZone: "UTC",
})

export function AfterVisitSummary({
  instructions,
  followUpDate,
  doctorId,
}: {
  instructions: string | null
  followUpDate: string | null
  doctorId: string
}) {
  if (!instructions) return null

  return (
    <Card role="region" aria-labelledby="after-visit-title">
      <CardHeader>
        <CardTitle>
          <h2 id="after-visit-title">After-visit summary</h2>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <p className="whitespace-pre-wrap break-words">{instructions}</p>
        {followUpDate && (
          <p>
            Recommended follow-up:{" "}
            <time dateTime={followUpDate}>
              {formatDate.format(new Date(followUpDate))}
            </time>
          </p>
        )}
      </CardContent>
      <CardFooter>
        <Button
          render={
            <Link
              href={{
                pathname: "/patient/appointments/book",
                query: { doctorId },
              }}
            />
          }
        >
          Book follow-up
        </Button>
      </CardFooter>
    </Card>
  )
}
