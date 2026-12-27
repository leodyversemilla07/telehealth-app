#!/usr/bin/env node
/**
 * Performance budget gate for the web app.
 *
 * Reads the client chunks Next.js assigns to each route and fails when a
 * route's initial JavaScript exceeds its budget. The budgets sit ~10-15%
 * above the current sizes, so an accidental dependency (or a library that
 * stops being code-split) fails CI instead of quietly making the app heavy.
 *
 * Run after `next build`:
 *   pnpm --filter web build && pnpm --filter web check:budget
 */
import { existsSync, readFileSync } from "node:fs"
import path from "node:path"
import process from "node:process"
import { runInNewContext } from "node:vm"
import { gzipSync } from "node:zlib"

// The script lives in the repo-root scripts/ directory; the web app is the
// workspace it measures.
const WEB_ROOT = path.resolve(import.meta.dirname, "..", "apps", "web")
const NEXT_DIR = path.join(WEB_ROOT, ".next")

/**
 * Budgets are the gzip size of the route's client chunks (the framework and
 * runtime chunks are shared by every route and are not counted per route).
 */
const BUDGETS = [
  // The home page statically imports all of its landing sections.
  { route: "/", dir: "", budgetKb: 220 },
  // The shared UI SDK runtime is larger than Base UI; raise deliberately.
  { route: "/about", dir: "about", budgetKb: 200 },
  { route: "/sign-in", dir: "(auth)/sign-in", budgetKb: 185 },
  { route: "/doctors", dir: "doctors", budgetKb: 195 },
  { route: "/patient/dashboard", dir: "patient/dashboard", budgetKb: 210 },
  {
    route: "/patient/appointments",
    dir: "patient/appointments",
    budgetKb: 220,
  },
  {
    route: "/patient/appointments/[id]",
    dir: "patient/appointments/[id]",
    budgetKb: 275,
  },
  {
    route: "/patient/appointments/book",
    dir: "patient/appointments/book",
    budgetKb: 285,
  },
  { route: "/doctor/dashboard", dir: "doctor/dashboard", budgetKb: 210 },
  {
    route: "/doctor/consultations/[appointmentId]",
    dir: "doctor/consultations/[appointmentId]",
    budgetKb: 240,
  },
  { route: "/admin/dashboard", dir: "admin/dashboard", budgetKb: 210 },
  { route: "/admin/users", dir: "admin/users", budgetKb: 230 },
  { route: "/patient/chat", dir: "patient/chat", budgetKb: 225 },
  { route: "/patient/payments", dir: "patient/payments", budgetKb: 220 },
  {
    route: "/patient/payments/checkout/[reference]",
    dir: "patient/payments/checkout/[reference]",
    budgetKb: 220,
  },
  { route: "/admin/payments", dir: "admin/payments", budgetKb: 225 },
]

if (!existsSync(NEXT_DIR)) {
  console.error(
    "No .next directory found — run `next build` before checking the budget.",
  )
  process.exit(1)
}

const results = []
let failed = false

for (const { route, dir, budgetKb } of BUDGETS) {
  const manifestPath = path.join(
    NEXT_DIR,
    "server",
    "app",
    dir,
    "page_client-reference-manifest.js",
  )
  if (!existsSync(manifestPath)) {
    console.error(`${route}: no client manifest found`)
    failed = true
    continue
  }

  // Turbopack can encode chunk paths as concatenations in the generated JS.
  // Read the resolved manifest from this project's build output.
  const context = {}
  runInNewContext(readFileSync(manifestPath, "utf8"), context, {
    filename: manifestPath,
    timeout: 1_000,
  })
  const manifest = JSON.stringify(context.__RSC_MANIFEST ?? {})
  const chunks = [
    ...new Set(manifest.match(/static\/chunks\/[^"']+\.js/g) ?? []),
  ]
  if (chunks.length === 0) {
    console.error(`${route}: no JavaScript chunks found in the client manifest`)
    failed = true
    continue
  }

  let raw = 0
  let gzip = 0
  for (const chunk of chunks) {
    const file = path.join(NEXT_DIR, chunk)
    if (!existsSync(file)) {
      console.error(`${route}: missing JavaScript chunk ${chunk}`)
      failed = true
      continue
    }
    const bytes = readFileSync(file)
    raw += bytes.length
    gzip += gzipSync(bytes).length
  }

  const gzipKb = Math.round(gzip / 1024)
  const over = gzipKb > budgetKb
  if (over) failed = true

  results.push({
    route,
    chunks: chunks.length,
    rawKb: Math.round(raw / 1024),
    gzipKb,
    budgetKb,
    over,
  })
}

console.log("Route                          chunks     raw    gzip  budget")
for (const result of results) {
  console.log(
    `${result.route.padEnd(30)} ${String(result.chunks).padStart(6)} ${`${result.rawKb}K`.padStart(8)} ${`${result.gzipKb}K`.padStart(8)} ${`${result.budgetKb}K`.padStart(7)} ${result.over ? "✗ over budget" : "✓"}`,
  )
}

if (failed) {
  console.error(
    "\nBundle budget check failed. Review the missing files or over-budget routes above.",
  )
  process.exit(1)
}

console.log("\nAll routes are within their JavaScript budget.")
