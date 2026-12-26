# Regulatory review brief (Philippine practice and licensing)

**Reviewer:** compliance / legal
**Status:** ⬜ Not started (brief refreshed 2026-11-30)
**Blocks launch:** yes

The app lets patients book and hold video consultations with physicians,
receive prescriptions, and exchange messages with them. It also lets
physicians register on the platform and be approved by an administrator.
This review decides whether the platform's behaviour is lawful under
Philippine telehealth practice rules and professional regulation, and what
must change before real patients use it.

---

## 1. Scope

**In scope**

- Who may use the platform as a provider, and how that is verified.
- Professional licensing: PRC registration number, expiry, and what the
  platform does when it lapses.
- Scope of practice: what a consultation on the platform may and may not
  cover, and how the platform surfaces that scope.
- Informed consent for a remote consultation.
- Clinical documentation: what a consultation record must contain, who
  may write to it, and how long it is kept.
- Prescribing: what may be prescribed remotely and by whom.
- The platform's own obligations as an intermediary (moderation,
  complaints, record access on request, reporting obligations).
- Patient safety: escalation, emergencies, out-of-scope presentations.

**Out of scope**

- Data protection law (see [PRIVACY-REVIEW.md](./PRIVACY-REVIEW.md)).
- Hosting and subprocessors (see
  [DATA-RESIDENCY-REVIEW.md](./DATA-RESIDENCY-REVIEW.md)).
- Accessibility (see [ACCESSIBILITY-REVIEW.md](./ACCESSIBILITY-REVIEW.md)).

---

## 2. Verified controls

Confirmed by reading the code on 2026-11-23. The reviewer confirms these in
the deployed environment and decides whether they satisfy the rules.

| Control                                         | Evidence                                                                                                                                                                                     |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Doctor registration requires a PRC number       | `prcLicenseNumber` is required at registration (`apps/api/src/doctors/doctors.service.ts`, `packages/db/src/prisma/contract.prisma`); the PRC number is unique                               |
| Approval is manual and admin-gated              | A registered doctor is not bookable until an administrator approves them (`isApproved`); the `admin.approveDoctor` mutation (`apps/api/src/admin/admin.router.ts`)                           |
| PRC details are not public                      | The public doctor listing uses an allowlist that excludes the PRC number and email (`apps/api/src/doctors/doctors.service.ts`)                                                               |
| Expired licences deactivate the doctor          | Daily 2 AM cron (`apps/api/src/retention/retention.service.ts:17`) deactivates doctors whose `prcLicenseExpiry` has passed and cancels their future appointments (`:58-103`)                 |
| Verification is a separate state                | `isVerified` / `verifiedAt` are distinct from `isApproved`; an administrator can revoke verification (`admin.unverifyDoctor`)                                                                |
| Doctors cannot act on another doctor's patients | The tRPC role middleware restricts `records.create` to DOCTOR; record access is scoped by the doctor–appointment relationship (`apps/api/src/records/records.service.ts`)                    |
| Patients cannot write clinical records          | `records.create` is DOCTOR-only; `records.myRecords` / `myPrescriptions` are PATIENT-only read paths                                                                                         |
| Appointment status is enforced                  | A transition map governs status changes (`apps/api/src/appointments/appointments.service.ts`); tRPC `records`/`appointments` procedures carry `meta.roles`                                   |
| 2FA is required for privileged roles            | `RolesMiddleware` on tRPC and `Require2FaInterceptor` on REST; the web role layouts force 2FA setup for DOCTOR and ADMIN (`apps/web/app/admin/layout.tsx`, `apps/web/app/doctor/layout.tsx`) |
| Clinical records survive account deletion       | Deliberate — see [PRIVACY-REVIEW.md](./PRIVACY-REVIEW.md) finding P-4                                                                                                                        |
| Document access is appointment-scoped           | The `documents.byAppointment` query and the `GET /api/documents/:id/file` stream are authenticated and never public (`apps/api/src/documents/`)                                              |

---

## 3. Findings from the code review

Surfaced while preparing this brief. Each needs a reviewer decision.
Re-checked against the current code on 2026-11-30: a **Status** line states
what changed since the brief was written, and a finding without one still
holds.

### R-1 — There is no in-platform consent to the remote consultation

**Status: ✅ Addressed in code (2026-12-01, SRS F-APPT-13)** — the booking
flow now collects a second, separately versioned consent: the patient reads
the remote-consultation notice and toggles an explicit acknowledgement on
the booking dialog, the API refuses a booking without it
(`requireRemoteConsultationConsent`,
`apps/api/src/appointments/appointments.service.ts` returns
`REMOTE_CONSENT_REQUIRED`) and records a `ConsentLog` row of type
`remote_consultation` against the appointment, in the same transaction as
the booking. Withdrawing the consent withdraws this one too, because the
appointment is cancelled with it.

**What the reviewer still has to do:** approve the wording. The notice text
is versioned in the repository next to its version
(`REMOTE_CONSULTATION_NOTICE_TEXT`,
`packages/shared/src/constants/consent.ts`) and is a draft — the reviewer
confirms or replaces it, and the version is bumped when the text changes.
The appointment-scoped data-sharing consent (F-APPT-10) is a separate
decision and remains in place.

**Severity: high** · `apps/api/src/appointments/appointments.service.ts`

A patient books a consultation by choosing a slot and entering a reason.
Nothing in the flow asked the patient to confirm that they consent to
receiving care remotely, that they understand the limitations of a video
consultation, or that they are in a state where a video consultation is
appropriate. The `ConsentLog` model and the consent endpoints existed, but
they were not wired into the booking path.

The platform already records a consent event for the privacy policy at
sign-up. A separate, consultation-scoped consent event is a different
thing, and it did not exist when this brief was written.

**Suggested fix:** add an explicit consent step to the booking flow,
recorded as a `ConsentLog` row scoped to the appointment, with a version
that the reviewer approves.

### R-2 — No emergency or out-of-scope escalation path

**Severity: high** · `apps/api/src/recommendations/recommendations.service.ts`

The AI symptom checker triages symptoms into a specialty. Nothing in the
app tells a patient what to do if they are in an emergency, and nothing
tells a doctor that a consultation was reached through the AI triage path.
A patient with chest pain who is routed to "pulmonology" and waits for a
scheduled video call has been given the opposite of what they needed.

**Suggested fix:** add an emergency banner to the symptom checker (the
reviewer supplies the wording and the Philippine emergency numbers), and
surface the triage source to the doctor on the consultation screen.

### R-3 — No emergency information in the consultation room

**Severity: medium** · `apps/web/components/consultation-room.tsx`

During a live consultation the screen shows the patient and the doctor.
There is no on-screen reminder of what to do in an emergency — no local
emergency number, no instruction to switch to an in-person facility, and
no way for a patient whose condition deteriorates to get help through the
platform while the session is live.

**Suggested fix:** include a persistent, dismissible notice in the
consultation room, supplied by the reviewer.

### R-4 — No complaint, incident or adverse-event channel

**Severity: medium** · whole application

There is no route for a patient to raise a complaint about a consultation
or a provider, no mechanism to report an adverse event, and no way for
the platform to suspend a doctor for conduct short of an administrator
editing the record. `SecurityAlert` covers account security events only.

**Suggested fix:** decide whether complaints arrive out of band (a
support inbox) or in product. If in product, the platform needs the
consent/record handling for a complaint to be built.

### R-5 — Prescribing is unrestricted beyond the doctor's licence

**Severity: for confirmation** · `apps/api/src/records/records.service.ts`

A doctor may add a prescription to any consultation they are authorised
for, with no check that the medication is within their registered scope,
no check against a controlled-substance list, and no check on the
doctor's PRC specialty. The `Prescription` model stores medication name
and dosage freely.

**Suggested fix:** the reviewer specifies the rule set. At minimum, the
app should be able to display the prescriber's specialty at the point of
prescribing, and flag a drug class that is out of scope.

### R-6 — The doctor's registered specialty is not checked against the request

**Severity: medium** · `apps/api/src/doctors/doctors.service.ts`

A patient may book with any approved doctor regardless of specialty. The
AI recommendation returns a suggested specialty, but nothing constrains
the booking.

**Suggested fix:** the reviewer decides whether the platform should steer
or restrict. If it should restrict, the booking path needs the specialty
check; if it should only inform, the UI must show the patient's stated
symptoms to the doctor before the consultation starts.

### R-7 — Consultation notes are free text with no required structure

**Severity: medium** · `apps/api/src/records/records.service.ts`

A consultation stores `notes` as free text. There is no required field
set, no structured diagnosis field, and no indication of what the
consultation was actually about beyond the appointment's `reason`.

**Suggested fix:** the reviewer specifies the minimum documentation set
that must be captured, and it becomes the schema.

### R-8 — No record of the consultation modality or the patient's consent to it

**Severity: medium** · `packages/db/src/prisma/contract.prisma`

`Appointment.type` records the visit modality (`VIDEO`, and any others),
which is good, and the remote-consultation consent added for R-1 now
records _that_ the patient acknowledged the limits of a remote
consultation. What is still not recorded: who was present, and whether the
consultation was within the doctor's authorisation to treat that patient
remotely.

---

## 4. Open questions

Only the reviewer can answer these.

1. **Which telehealth practice rules apply** — the PRC/Department of
   Health circular on telemedicine, the professional guidelines for the
   relevant specialties, and any guidance on the intermediaries who host
   the platform.
2. **May the platform be used at all for a patient's first consultation?**
   Many jurisdictions require a prior in-person relationship for certain
   services.
3. **What must the patient be told before the consultation** — the
   approved consent text, and where it must be displayed.
4. **What is the minimum clinical documentation set**, and who may amend
   or annotate it after the consultation closes?
5. **What may be prescribed remotely, and under what conditions?**
6. **Which emergency numbers and instructions must appear, and where?**
7. **What are the platform's reporting obligations** — to the PRC, to the
   national privacy registry, or to a professional body?
8. **What is the complaint and incident process, and what must the
   platform keep as evidence that it ran?**
9. **What is the required retention period for clinical records?** The
   code retains them indefinitely after account deletion.

---

## 5. Deliverable

File a review memo in this folder as `REGULATORY-REVIEW-FINDINGS.md`,
containing:

- A decision on each finding R-1 … R-8: **accepted**, **fix before
  launch**, or **not applicable**, with the reasoning.
- The approved wording for every piece of patient-facing text the review
  requires (consent, emergency notice, complaint channel).
- The minimum clinical documentation set, if it differs from the current
  schema.
- A sign-off line: name, role, date.

Update the status row in
[`docs/PRODUCTION-READINESS.md`](../PRODUCTION-READINESS.md) Section 1 when
the memo is filed.
