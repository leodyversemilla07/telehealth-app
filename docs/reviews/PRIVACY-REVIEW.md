# Privacy review brief

**Reviewer:** legal / privacy office
**Status:** ⬜ Not started (brief refreshed 2026-11-30)
**Blocks launch:** yes

The app handles health data — symptoms, consultations, prescriptions,
medical documents and chat between patients and doctors — which the
Philippine Data Privacy Act (RA 10173) classifies as **sensitive personal
information**. This review decides whether the app's data practices are
lawful, and what must change before it handles real patient data.

---

## 1. Scope

**In scope**

- What personal data is collected, and whether each collection is
  necessary and disclosed.
- The consent flow: what is asked, when, and what it covers.
- The lawful basis for each processing activity (consent, contract,
  legitimate interest, legal obligation).
- Retention: how long each category is kept, and whether that period is
  defensible.
- Who can read sensitive data, and whether that is narrower than the code
  requires.
- Data subject rights: access, correction, deletion, portability, the
  right to withdraw consent, and the right to be informed of processing.
- Third-party disclosure: every processor that receives patient data.
- Cross-border transfer, assessed in
  [DATA-RESIDENCY-REVIEW.md](./DATA-RESIDENCY-REVIEW.md).

**Out of scope**

- Security controls (see Section 2 of
  [`docs/PRODUCTION-READINESS.md`](../PRODUCTION-READINESS.md)).
- Clinical and licensing rules (see
  [REGULATORY-REVIEW.md](./REGULATORY-REVIEW.md)).
- Accessibility (see [ACCESSIBILITY-REVIEW.md](./ACCESSIBILITY-REVIEW.md)).

---

## 2. Verified controls

Confirmed by reading the code on 2026-11-23. These are the baseline — the
reviewer confirms them in the deployed environment, and decides whether
they are sufficient.

| Control                               | Evidence                                                                                                                                                                                                                                     |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Consent recorded at sign-up           | `packages/auth/src/server.ts:289-338` — `privacyPolicyAcceptedAt` is written in the same transaction as the account; `packages/db/prisma/schema.prisma:67`                                                                                   |
| Consent version pinned                | `privacyPolicyAcceptedVersion` stored alongside the timestamp, so a policy change is distinguishable from the original acceptance                                                                                                            |
| Consent history modelled              | `ConsentLog` model — the `consent.record` mutation and the `consent.list` query (`apps/api/src/consent/`), with `consent.export` and `consent.withdraw` for the patient's own entries                                                        |
| Identifiers stripped before AI        | `stripPII` in `apps/api/src/common/utils/sanitize.ts:39` redacts emails, labelled names, addresses and Philippine mobile numbers before any external call                                                                                    |
| Public doctor payload limited         | `apps/api/src/doctors/doctors.service.ts` — the public listing returns an allowlist; PRC credentials and email are not in it                                                                                                                 |
| Medical documents not public          | Files are served only through the authenticated `GET /api/documents/:id/file` stream (`apps/api/src/documents/documents.controller.ts:94`)                                                                                                   |
| Chat content sanitised                | `isomorphic-dompurify` in `apps/api/src/common/utils/sanitize.ts`; chat requires a shared appointment and excludes admins (`apps/api/src/chat/chat.service.ts`)                                                                              |
| Account deletion                      | `apps/api/src/users/users.service.ts:409-566` — deactivates the account, revokes auth/2FA/push/notification artifacts, redacts chat text and document filenames, pseudonymises audit emails. **Clinical records are deliberately retained.** |
| Retention enforcement                 | `apps/api/src/retention/retention.service.ts:17` — daily cron; notifications 90 d, security alerts 730 d, audit logs 2 555 d (`RETENTION_*_DAYS`, `apps/api/src/config/env.validation.ts:130-132`)                                           |
| Direct identifiers in the audit trail | `AuditLog` stores `actorEmail` and `targetEmail` (`packages/db/prisma/schema.prisma:458-466`). They are pseudonymised on account deletion, not on retention.                                                                                 |
| Security alerting                     | Lockout, ban and suspicious sign-in raise `SecurityAlert` rows; 730-day retention                                                                                                                                                            |

---

## 3. Findings from the code review

Surfaced while preparing this brief. Each needs a reviewer decision: is it
a defect, and what is the required fix? Re-checked against the current
code on 2026-11-30: a **Status** line states what changed since the brief
was written, and a finding without one still holds.

### P-1 — Prescription medication and dosage are copied into the audit trail

**Status: ✅ Fixed (2026-11-30, `9118af6`)** — the audit entry now records
`Prescription ${prescription.id}` instead of the medication and dosage; the
regression test is `apps/api/src/records/records.service.spec.ts` ("addPrescription
keeps the medication out of the audit trail"). Every other `createLog` call
site was checked for the same pattern — the remaining reasons are
administrative metadata (appointment type, status transitions, consent notice
version), not clinical payloads. The reviewer confirms the retained text.

**Severity: high** · `apps/api/src/records/records.service.ts`

```ts
// before — the medication and dosage were copied into the audit trail
await this.auditLogs.createLog(
  doctorUserId,
  "Added prescription",
  consultationId,
  `${dto.medicationName} ${dto.dosage}`,
)

// after — the trail points at the prescription, the record carries the data
await this.auditLogs.createLog(
  doctorUserId,
  "Added prescription",
  consultationId,
  `Prescription ${prescription.id}`,
)
```

The free-text `reason` field of an `AuditLog` row stores the medication
name and dosage. That is clinical data, and the audit trail is:

- readable by **any** admin through the `auditLogs.list` tRPC query, whereas a
  prescription should be readable only by the prescribing doctor and the
  patient;
- retained for **2 555 days (seven years)** by the retention cron — far
  longer than the audit event itself needs;
- searchable (`auditLogs.list` with a `search` filter) by medication name, so a
  clinician's prescribing pattern becomes retrievable by anyone with admin
  access;
- **not** pseudonymised on account deletion in the same way the clinical
  record is.

The consultation and prescription rows already record the same facts with
a narrower audience. The audit entry only needs to record _that_ a
prescription was added.

**Suggested fix:** replace the free text with a non-clinical reference —
`Prescription ${prescription.id}` — and let the consultation row carry the
medication and dosage. Audit every other `createLog` call site for the same
pattern.

### P-2 — The audit trail is readable by every admin, with no scoping

**Severity: medium** · `apps/api/src/audit-logs/audit-logs.router.ts`

The `auditLogs.list` tRPC query is gated on the `ADMIN` role only (and,
through the roles middleware, on 2FA). Every admin sees
every actor's actions across the whole platform, including the patient and
doctor identifiers in `actorEmail` / `targetEmail`. There is no
least-privilege distinction between, say, a support administrator and a
clinical administrator, and no per-admin scoping.

**Suggested fix:** decide whether the platform needs more than one admin
role. If not, document the decision and the accepted risk. If it does,
scope the audit list by role and record who read which audit entries.

### P-3 — Audit-log search exposes direct identifiers to the browser

**Severity: low** · `apps/api/src/audit-logs/audit-logs.service.ts:73-101`

The search matches `actorEmail`, `targetEmail` and `reason` with an
insensitive `contains`. An admin can therefore search by any patient's
email address and enumerate every action involving that patient. The
search is admin-gated and the endpoint is rate-limited, so the risk is
moderate rather than high.

**Suggested fix:** confirm that unrestricted email search is required. If
not, restrict the search to `action` and `reason`, or hash the search
term before comparing.

### P-4 — Deletion is deactivation, and the residual link is deliberate

**Severity: for confirmation** · `apps/api/src/users/users.service.ts:409-566`

The `users.deleteAccount` mutation deactivates and pseudonymises the account but
**retains clinical records linked to the pseudonym**. This is the correct
call for records that must be kept for care, audit and legal retention,
but it means the right to erasure is answered with "erased except where
we are required to keep it" — and the app does not currently record _why_
each retained record is retained.

**Open for the reviewer:** confirm the retention basis for each retained
category (consultations, prescriptions, documents, chat, audit entries),
and whether the retained set needs a per-category retention marker so the
basis is auditable.

### P-5 — No data-export or data-portability endpoint

**Status: 🟡 Partly addressed (2026-11-30)** — a consent export exists
(`consent.export`, JSON or CSV, own records only, with withdrawal) and the
appointment-scoped consent can be withdrawn and exported afterwards. It
exports the **consent history**, not the patient's clinical data.

**Severity: medium** · `apps/api/src/users/users.router.ts`

There is no endpoint that returns everything held about a requesting
patient in one portable artefact. `users.me` returns the account profile
only; records, prescriptions, documents, notifications and chat are each
behind their own endpoint, and chat history is only reachable per
conversation.

**Suggested fix:** add an export endpoint that assembles the patient's
data, and decide the delivery format and the retention window for the
generated artefact.

### P-6 — The consent text is not versioned in the repository

**Status: 🟡 Partly addressed (2026-11-30)** — the policy text is now in
the repository (`apps/web/app/privacy/page.tsx`, linked from the sign-up
form), and the accepted version is written from
`CURRENT_PRIVACY_POLICY_VERSION` in `packages/auth/src/server.ts`. What is
still missing is the tie between the two: the page carries no version
marker, so the constant cannot be checked against the document the patient
saw.

**Severity: low** · `packages/auth/src/server.ts`

`privacyPolicyAcceptedVersion` is written from a constant. The policy
document itself lived outside this repository, so the version string
could not be tied to the text the user actually saw.

**Suggested fix:** keep the policy documents in the repository (or in a
versioned store the code references), so a version string always resolves
to a document.

---

## 4. Open questions

Only the reviewer can answer these.

1. **What is the lawful basis for each processing activity?** Consent for
   the AI symptom checker? Legitimate interest for the audit trail?
   Contract performance for the clinical records?
2. **Is a separate, explicit consent needed for the AI symptom checker?**
   `stripPII` removes identifiers but the symptoms themselves remain
   health data, and they are sent to a third-party model provider. See
   [DATA-RESIDENCY-REVIEW.md](./DATA-RESIDENCY-REVIEW.md) Finding D-1.
3. **Does the seven-year audit-log retention apply to the data it
   contains?** If P-1 is fixed, seven years for an audit trail is
   defensible. With medication names in it, it is not.
4. **Who in the organisation may read the audit trail, and what does
   "admin" mean commercially?** See P-2.
5. **What must be disclosed to patients** about the AI feature, the
   processors, the retention periods, and the deletion behaviour?
6. **Is the privacy policy text current with the implemented behaviour?**
   It must cover the AI checker, the processors, the retention periods and
   the fact that clinical records survive account deletion.
7. **Is the organisation registered with the National Privacy Commission,
   and is a privacy manual in place?** This is an organisational
   requirement under RA 10173 that the code cannot satisfy.

---

## 5. Deliverable

File a review memo in this folder as `PRIVACY-REVIEW-FINDINGS.md`,
containing:

- A decision on each finding P-1 … P-6: **accepted**, **fix before
  launch**, or **not applicable**, with the reasoning.
- The answers to the open questions.
- A list of policy documents that must change (privacy policy, retention
  schedule, processor agreements).
- A sign-off line: name, role, date.

Update the status row in
[`docs/PRODUCTION-READINESS.md`](../PRODUCTION-READINESS.md) Section 1 when
the memo is filed.
