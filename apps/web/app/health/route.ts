import { NextResponse } from "next/server"

/**
 * Liveness probe for the web container (Docker healthcheck, compose
 * dependency conditions, load balancer checks).
 *
 * Deliberately does NOT touch the database or the API: the API owns the
 * readiness signal (`/health` on the API container reports database
 * connectivity). Keeping the two probes independent means a database blip
 * cannot mark the stateless web tier as unhealthy.
 */
export const dynamic = "force-dynamic"

export function GET() {
  return NextResponse.json({
    status: "ok",
    service: "web",
    timestamp: new Date().toISOString(),
  })
}
