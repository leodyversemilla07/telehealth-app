#!/usr/bin/env node
/**
 * Bump the version of the patient-facing data-sharing notice.
 *
 * The notice version is part of the consent contract: the API only accepts
 * the CURRENT version, so a changed notice text (or a changed scope of the
 * authorized information) needs a new version — otherwise an old client can
 * silently reuse a stale consent.
 *
 * Usage:
 *   node scripts/bump-consent-notice.mjs --to 1.1
 *   node scripts/bump-consent-notice.mjs --bump patch
 *   node scripts/bump-consent-notice.mjs --check          # verify only
 *
 * The script updates every place where the version is pinned:
 *   - packages/shared/src/constants/consent.ts   (the source of truth)
 *   - apps/api/test/mocks/workspace-shared.ts    (the API test double)
 *
 * It then reports the places where the OLD version is still mentioned, so
 * the author can update the notice text itself (the booking page renders the
 * version dynamically, the human-readable notice copy does not).
 */
import { readFileSync, writeFileSync } from "node:fs"
import path from "node:path"
import process from "node:process"

const ROOT = path.resolve(import.meta.dirname, "..")

const CONSTANTS_FILE = path.join(
  ROOT,
  "packages/shared/src/constants/consent.ts",
)
const MOCK_FILE = path.join(ROOT, "apps/api/test/mocks/workspace-shared.ts")

/** Files that mention the version literally and must be reviewed by hand. */
const REVIEW_FILES = [
  "docs/SRS.md",
  "apps/api/README.md",
  "apps/web/README.md",
  "docs/OPERATIONS.md",
]

const VERSION_PATTERN = /^(\d+)\.(\d+)(?:\.(\d+))?$/

function fail(message) {
  console.error(`✗ ${message}`)
  process.exit(1)
}

function readCurrentVersion() {
  const source = readFileSync(CONSTANTS_FILE, "utf8")
  const match = source.match(
    /CONSULTATION_DATA_SHARING_NOTICE_VERSION\s*=\s*"([^"]+)"/,
  )
  if (!match?.[1]) {
    fail(`Could not read the notice version from ${CONSTANTS_FILE}`)
  }
  return match[1]
}

function parseVersion(version) {
  const match = version.match(VERSION_PATTERN)
  if (!match) {
    fail(`"${version}" is not a valid version (expected MAJOR.MINOR[.PATCH])`)
  }
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: match[3] === undefined ? 0 : Number(match[3]),
  }
}

function formatVersion({ major, minor, patch }) {
  return `${major}.${minor}.${patch}`
}

function bumpVersion(version, kind) {
  const parsed = parseVersion(version)
  if (kind === "major")
    return formatVersion({
      ...parsed,
      major: parsed.major + 1,
      minor: 0,
      patch: 0,
    })
  if (kind === "minor")
    return formatVersion({ ...parsed, minor: parsed.minor + 1, patch: 0 })
  return formatVersion({ ...parsed, patch: parsed.patch + 1 })
}

function replaceVersion(file, current, next) {
  const source = readFileSync(file, "utf8")
  const pattern = new RegExp(
    `(CONSULTATION_DATA_SHARING_NOTICE_VERSION\\s*=\\s*")${current}(")`,
  )
  if (!pattern.test(source)) {
    fail(`Could not find the version "${current}" in ${file}`)
  }
  writeFileSync(file, source.replace(pattern, `$1${next}$2`))
}

/** Files that still mention the old version literally. */
function findStaleMentions(current) {
  const stale = []
  for (const file of REVIEW_FILES) {
    const absolute = path.join(ROOT, file)
    let source
    try {
      source = readFileSync(absolute, "utf8")
    } catch {
      continue
    }
    source.split("\n").forEach((line, index) => {
      // Only notice-version mentions are relevant — the SRS also carries its
      // own document version, which is unrelated.
      const mentionsNotice =
        /notice\s*version/i.test(line) ||
        line.includes("CONSULTATION_DATA_SHARING_NOTICE_VERSION")
      if (mentionsNotice && line.includes(current)) {
        stale.push(`${file}:${index + 1}: ${line.trim().slice(0, 120)}`)
      }
    })
  }
  return stale
}

function parseArgs(argv) {
  const args = { to: null, bump: null, check: false }
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === "--to") {
      args.to = argv[++i]
    } else if (arg === "--bump") {
      args.bump = argv[++i]
    } else if (arg === "--check") {
      args.check = true
    } else if (arg === "--help" || arg === "-h") {
      console.log(
        "Usage: node scripts/bump-consent-notice.mjs [--to 1.1 | --bump patch|minor|major] [--check]",
      )
      process.exit(0)
    } else {
      fail(`Unknown argument "${arg}"`)
    }
  }
  if (args.to && args.bump) {
    fail("Use either --to or --bump, not both")
  }
  return args
}

const args = parseArgs(process.argv.slice(2))
const current = readCurrentVersion()

if (args.check) {
  const stale = findStaleMentions(current)
  if (stale.length > 0) {
    console.log(`Notice version: ${current}`)
    console.log("These files still mention the version — review them:")
    for (const line of stale) console.log(`  ${line}`)
  } else {
    console.log(`Notice version: ${current} — no stale references found.`)
  }
  process.exit(0)
}

const next = args.to
  ? args.to
  : args.bump
    ? bumpVersion(current, args.bump)
    : fail("Pass --to <version> or --bump <patch|minor|major>")

parseVersion(next)
if (next === current) {
  fail(`The notice version is already ${current}`)
}

replaceVersion(CONSTANTS_FILE, current, next)
replaceVersion(MOCK_FILE, current, next)

console.log(`✓ Notice version bumped: ${current} → ${next}`)
console.log("  packages/shared/src/constants/consent.ts")
console.log("  apps/api/test/mocks/workspace-shared.ts")

const stale = findStaleMentions(current)
if (stale.length > 0) {
  console.log("")
  console.log("Review these places — they still mention the old version:")
  for (const line of stale) console.log(`  ${line}`)
}
console.log("")
console.log("Next steps:")
console.log(
  "  1. Update the human-readable notice text (booking page + privacy page).",
)
console.log("  2. Update the SRS revision history (docs/SRS.md).")
console.log("  3. pnpm format:check && pnpm lint && pnpm typecheck")
console.log("  4. Regenerate the tRPC contract if a procedure changed.")
