# Software Requirements Specification (SRS)

## Telehealth Application — WC Launchpad Builder Round

| Field            | Details                                          |
| ---------------- | ------------------------------------------------ |
| **Project Name** | Telehealth App                                   |
| **Version**      | 1.0                                              |
| **Date**         | 2026-05-30                                       |
| **Status**       | Final — Submitted for WC Launchpad Builder Round |
| **Deadline**     | 11:59 PM, May 30, 2026                           |

---

## Table of Contents

1. [Introduction](#1-introduction)
   - 1.1 Purpose
   - 1.2 Product Scope
   - 1.3 Definitions, Acronyms, and Abbreviations
   - 1.4 References
2. [Overall Description](#2-overall-description)
   - 2.1 Product Perspective
   - 2.2 Product Functions
   - 2.3 User Characteristics
   - 2.4 Constraints
   - 2.5 Assumptions and Dependencies
3. [System Features and Requirements](#3-system-features-and-requirements)
   - 3.1 User Authentication and Role Management
   - 3.2 Patient Profile Management
   - 3.3 Doctor Profile Management
   - 3.4 Doctor Discovery and AI Recommendation
   - 3.5 Appointment Booking
   - 3.6 Consultation Payments
   - 3.7 Consultation Session
   - 3.8 Medical Records & Prescriptions
   - 3.9 Notifications and Reminders
4. [External Interface Requirements](#4-external-interface-requirements)
   - 4.1 User Interfaces
   - 4.2 Hardware Interfaces
   - 4.3 Software Interfaces
   - 4.4 Communications Interfaces
5. [Non-Functional Requirements](#5-non-functional-requirements)
   - 5.1 Performance
   - 5.2 Security and Privacy
   - 5.3 Reliability and Availability
   - 5.4 Usability
   - 5.5 Scalability
   - 5.6 Production Readiness
6. [Appendices](#6-appendices)
   - Appendix A: Data Models (Prisma)
   - Appendix B: API Route Map
   - Appendix C: Error Codes
   - Appendix D: Production Readiness
   - Appendix E: Deliverables Checklist (Submission)

---

## 1. Introduction

### 1.1 Purpose

This Software Requirements Specification (SRS) defines the complete functional and non-functional requirements for a Telehealth Application built for the **WC Launchpad Builder Round**. The system enables patients to connect with licensed healthcare professionals through video consultations, secure messaging, and integrated health record management, with privacy and security controls planned for the product.

The application is designed as a **minimal viable product (MVP)** with three primary modules:

- **Patient Module** — account management, doctor discovery, appointment booking, video consultations, and health records
- **Doctor Module** — profile management, schedule management, virtual consultations, consultation notes, and prescriptions
- **Admin Module** — user and doctor management, doctor approval and verification, audit logs, security alerts, and platform reports

### 1.2 Product Scope

| Feature                     | Description                                                                                                          | Status                                                           |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| Patient Account             | Register using email and password                                                                                    | ✅ Implemented                                                   |
| Patient Profile             | Name, birthday, weight, height, profile picture, contact details, basic medical history                              | ✅ Implemented                                                   |
| Doctor Discovery            | Browse doctors, view availability, filter by specialization                                                          | ✅ Implemented                                                   |
| AI Recommendation           | AI recommends doctors based on patient symptoms/needs via NVIDIA NIM                                                 | ✅ Implemented                                                   |
| Appointment Booking         | Book, reschedule, cancel consultations online                                                                        | ✅ Implemented                                                   |
| Real-time Notifications     | Push notifications for booked, upcoming, and updated appointments                                                    | ✅ Implemented                                                   |
| Consultation Session        | Join video call for virtual consultation (LiveKit)                                                                   | ✅ Implemented (requires LIVEKIT_* credentials)                  |
| Appointment History         | View past consultations and records                                                                                  | ✅ Implemented                                                   |
| Medical Records             | View basic medical records and prescriptions                                                                         | ✅ Implemented                                                   |
| Doctor Account              | Register using email and password                                                                                    | ✅ Implemented                                                   |
| Doctor Profile              | Add profile details, bio, and specialization                                                                         | ✅ Implemented                                                   |
| Schedule Management         | Manage consultation schedules, restrict unavailable time slots                                                       | ✅ Implemented                                                   |
| Consultation Notes          | Add medical notes and/or prescriptions after appointments                                                            | ✅ Implemented                                                   |
| In-app Chat                 | Secure real-time messaging between patient and doctor                                                                | ✅ Implemented                                                   |
| Doctor Reviews              | Rate and review doctors after consultations                                                                          | ✅ Implemented                                                   |
| Admin Dashboard             | Manage users, approve doctors, view audit logs                                                                       | ✅ Implemented                                                   |
| Privacy Consent at Sign-up  | Explicit consent checkbox + ConsentLog on registration (F-AUTH-07)                                                   | ✅ Implemented                                                   |
| Consultation Consent        | Versioned, appointment-scoped data-sharing consent enforced server-side at booking (F-APPT-10)                       | ✅ Implemented                                                   |
| Remote Consultation Consent | Versioned, appointment-scoped acknowledgement that the patient consents to a remote (video) consultation (F-APPT-13) | ✅ Implemented                                                   |
| Consent Withdrawal          | Patients can withdraw the consent of an upcoming appointment and export their consent history (F-APPT-11/12)         | ✅ Implemented                                                   |
| Consultation Payments       | Consultation fee collected through a payment gateway before the consultation (F-PAY)                                 | ✅ Implemented (provider-agnostic: PayMongo, Stripe, local test) |
| Account Deletion            | `users.deleteAccount` tRPC procedure; deactivates user, removes direct identifiers, retains clinical records.        | ✅ Implemented                                                   |
| Server-side Route Guard     | Next.js 16 proxy.ts session check on protected areas                                                                 | ✅ Implemented                                                   |
| Standardized Error Codes    | SRS Appendix C codes in every error response (NFR-REL-03)                                                            | ✅ Implemented                                                   |

### 1.3 Definitions, Acronyms, and Abbreviations

| Term           | Definition                                                                          |
| -------------- | ----------------------------------------------------------------------------------- |
| **Patient**    | End-user who books and attends consultations                                        |
| **Doctor**     | Medical professional who manages schedules, consultations, prescriptions, and notes |
| **Admin**      | System administrator managing the platform                                          |
| **PRC**        | Professional Regulation Commission — issues and regulates professional licenses     |
| **PDEA**       | Philippine Drug Enforcement Agency — regulates controlled substances                |
| **PhilHealth** | Philippine Health Insurance Corporation                                             |
| **S2 License** | PDEA license required to prescribe controlled substances                            |
| **eRx**        | Electronic Prescription                                                             |
| **EHR**        | Electronic Health Record                                                            |
| **OTP**        | One-Time Password                                                                   |
| **RBAC**       | Role-Based Access Control                                                           |
| **GCash**      | Leading mobile wallet in the Philippines                                            |
| **Maya**       | Mobile wallet / digital bank (formerly PayMaya)                                     |
| **PHP**        | Philippine Peso                                                                     |
| **PHT**        | Philippine Time (UTC+8)                                                             |

### 1.4 References

| Reference                 | Source                      |
| ------------------------- | --------------------------- |
| PRC Online Services       | https://www.prc.gov.ph      |
| Better Auth Documentation | https://www.better-auth.com |
| Next.js Documentation     | https://nextjs.org/docs     |
| NestJS Documentation      | https://docs.nestjs.com     |

---

## 2. Overall Description

### 2.1 Product Perspective

The Telehealth Application is a web-based platform connecting patients with licensed Philippine healthcare providers through video consultations. It is built with a monorepo architecture using:

- **Frontend**: Next.js 16 + React 19 + Tailwind CSS v4 + Base UI (`apps/web`)
- **Backend**: NestJS 12 (Express 5) — hybrid tRPC (`/api/trpc`) + REST (`api/*`) API (`apps/api`)
- **Database**: PostgreSQL 16 via Prisma ORM 8 (`@telehealth/db`)
- **Auth**: Better Auth (email/password, 2FA)
- **AI Recommendation**: model-provider agnostic — any endpoint that speaks the OpenAI chat API (NVIDIA NIM, OpenAI, Azure OpenAI, OpenRouter, Groq, DeepSeek, Mistral, vLLM, Ollama, LiteLLM, …) or Anthropic's Messages API. The provider, model and endpoint are configuration (`AI_PROVIDER`, `AI_BASE_URL`, `AI_MODEL`).
- **Monorepo**: Turborepo + pnpm workspaces
- **Video**: LiveKit
- **Notifications**: WebSocket via Socket.io (server attached in `apps/api/src/create-app.ts`)
- **File Storage**: Local filesystem (S3-compatible interface for future swap)

### 2.2 Product Functions

The system supports the following high-level functions:

1. **User Registration and Authentication**
   - Patient and Doctor registration with email/password
   - Role-based access control (Patient, Doctor)
   - Two-factor authentication (TOTP via authenticator apps)

2. **Patient Profile Management**
   - Personal information: name, birthday, weight, height, profile picture, contact details
   - Basic medical history
   - View medical records and prescriptions

3. **Doctor Discovery and AI Recommendation**
   - Browse available doctors by specialty
   - Filter/search doctors by specialization
   - AI-powered doctor recommendation based on patient symptoms and needs

4. **Appointment Lifecycle**
   - Doctor availability management (weekly schedule, time-off)
   - Patient browsing and booking
   - Appointment confirmation, rescheduling, and cancellation
   - Real-time push notifications for appointment updates

5. **Video Consultations**
   - Real-time video/audio calls in-browser (via third-party service)
   - Join consultation session from appointment
   - View appointment history

6. **Medical Records & Prescriptions**
   - Doctor access to patient consultation history
   - Consultation notes and prescriptions after each appointment
   - Patient view of basic medical records

7. **Notifications**
   - Real-time push notifications for booked, upcoming, and updated appointments
   - Schedule change alerts

8. **Administration**
   - Admin dashboard with platform metrics and recent activity
   - User search, role changes, and ban/unban
   - Doctor approval and PRC verification
   - Audit log review and security alert management

9. **Chat**
   - Real-time, persistent messaging between patients and their doctor with read tracking

### 2.3 User Characteristics

#### 2.3.1 Patient

| Attribute             | Description                                                              |
| --------------------- | ------------------------------------------------------------------------ |
| Technical proficiency | Low to moderate; many first-time telehealth users                        |
| Primary goal          | Obtain convenient, affordable healthcare without visiting a clinic       |
| Devices               | Smartphone (mobile web) primarily; desktop secondary                     |
| Internet connectivity | Metro Manila/urban — stable 4G/5G; Provincial/rural — intermittent 3G/4G |
| Frequency of use      | Occasional (once per episode of care)                                    |
| Language preference   | Filipino, Taglish, or English                                            |

#### 2.3.2 Doctor

| Attribute               | Description                                                                              |
| ----------------------- | ---------------------------------------------------------------------------------------- |
| Typical providers       | General practitioners, internists, pediatricians, OB-GYNs, psychiatrists, dermatologists |
| Technical proficiency   | Moderate                                                                                 |
| Primary goal            | Efficiently see patients, document visits                                                |
| Devices                 | Desktop primarily (may use tablet for notes)                                             |
| Frequency of use        | Daily during clinic hours                                                                |
| Regulatory requirements | Must maintain active PRC license                                                         |

#### 2.3.3 Admin

| Attribute             | Description                                                 |
| --------------------- | ----------------------------------------------------------- |
| Technical proficiency | High                                                        |
| Primary goal          | Manage users, verify doctor credentials, monitor operations |
| Devices               | Desktop                                                     |

### 2.4 Constraints

1. **Production readiness** — Formal privacy, regulatory, and data-residency work is outside the current MVP scope and must be completed before a production launch.

2. **Browser Support** — Must support the last two major versions of Chrome, Firefox, Safari, and Edge. Mobile Safari and Chrome on Android are primary targets.

3. **Monorepo Architecture** — All code must live within the existing `telehealth-app` structure and adhere to its conventions (Turborepo, Biome linting, shared packages).

4. **Database** — PostgreSQL; schema changes managed via Prisma 8 migrations in the `packages/db` workspace.

5. **Authentication** — Must use Better Auth as the authentication provider.

### 2.5 Assumptions and Dependencies

- **Assumptions**
  - Users have a stable internet connection (minimum 1 Mbps download).
  - Doctors are properly licensed by the PRC and in good standing.
  - Credential verification (PRC license validation) may be manual in MVP.

- **Dependencies**
- Better Auth library for authentication flows.
- LiveKit for video consultations (self-hosted or cloud).
- A language-model provider for AI-powered doctor recommendations. The provider is chosen by configuration: any OpenAI-compatible chat endpoint (NVIDIA NIM, OpenAI, Azure OpenAI, OpenRouter, Groq, DeepSeek, Mistral, vLLM, Ollama, LiteLLM, …) or Anthropic's Messages API. A deployment that carries only the legacy `NIM_API_KEY` keeps working against NVIDIA NIM.
- Local filesystem for file storage (profile photos, attachments).
- PostgreSQL database availability (development).
- Socket.io for real-time WebSocket notifications.

---

## 3. System Features and Requirements

### 3.1 User Authentication and Role Management

**ID:** F-AUTH

**Description:** The system shall provide registration, login, and role-based access control for Patient and Doctor users.

**Priority:** Critical

#### Functional Requirements

| ID        | Requirement                                                                                                                                      | Verification                                                     |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------- |
| F-AUTH-01 | The system shall allow users to register as a Patient or Doctor using email and password (minimum 8 characters, must include letter and number). | Test: Registration form submits successfully, user created in DB |

| F-AUTH-03 | The system shall enforce role-based access control: Patients access only patient routes; Doctors access only doctor routes; Admins access admin dashboard. | Test: Role mismatch returns 403 |
| F-AUTH-04 | The system shall allow users to reset their password via a secure email link. | Test: Password reset sent, link works once |
| F-AUTH-05 | The system shall maintain session tokens with a configurable expiry (default: 7 days). | Test: Session expires as configured |
| F-AUTH-06 | The system shall allow Doctors to complete a profile with: full name, PRC license number, PRC license expiry date, specialty, bio, profile photo. | Test: Profile update persists |
| F-AUTH-07 | The system shall display a privacy notice during registration, requiring explicit consent. | Test: Consent checkbox required; without it, registration blocked |
| F-AUTH-08 | The system shall allow Admins to verify and approve Doctor registrations by validating PRC license details. | Test: Pending doctor cannot offer appointments |
| F-AUTH-09 | The system shall log login attempts with IP address and timestamp for operational review. | Test: Audit log entry created on each attempt |
| F-AUTH-10 | The system shall support two-factor authentication (2FA) via TOTP authenticator apps with backup codes. | Test: 2FA enable/disable/verify works correctly |

### 3.2 Patient Profile Management

**ID:** F-PATIENT

**Description:** The system shall allow Patients to manage their personal profile, book appointments, join video consultations, and access medical records.

**Priority:** Critical

#### Functional Requirements

| ID           | Requirement                                                                                                                      | Verification                              |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| F-PATIENT-01 | The system shall allow Patients to input personal information: name, birthday, weight, height, profile picture, contact details. | Test: Profile fields save and persist     |
| F-PATIENT-02 | The system shall allow Patients to add basic medical history (allergies, chronic conditions, current medications).               | Test: Medical history saved and displayed |
| F-PATIENT-03 | The system shall display a patient profile view with all personal information and medical history.                               | Test: Profile page renders correctly      |
| F-PATIENT-04 | The system shall allow Patients to update their profile information at any time.                                                 | Test: Updates persist after page refresh  |

### 3.3 Doctor Profile Management

**ID:** F-DOCTOR

**Description:** The system shall allow Doctors to manage their professional profile, including credentials and specialization.

**Priority:** Critical

#### Functional Requirements

| ID          | Requirement                                                                                                      | Verification                                             |
| ----------- | ---------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| F-DOCTOR-01 | The system shall allow Doctors to register with email and password.                                              | Test: Doctor account created with default PENDING status |
| F-DOCTOR-02 | The system shall allow Doctors to add profile details: bio, specialization, PRC license number, profile picture. | Test: Profile details persist                            |
| F-DOCTOR-03 | The system shall display a doctor's public profile with credentials and specialization.                          | Test: Public profile visible to unauthenticated users    |
| F-DOCTOR-04 | The system shall prevent unapproved Doctors from being listed publicly or accepting appointments.                | Test: Pending doctor not visible in search results       |

### 3.4 Doctor Discovery and AI Recommendation

**ID:** F-DISCOVERY

**Description:** The system shall enable Patients to discover licensed doctors and receive AI-powered recommendations based on their healthcare needs.

**Priority:** Critical

#### Functional Requirements

| ID             | Requirement                                                                                                                                                                                                                                                                                                                                                         | Verification                                                                                                                                                                                                                                        |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F-DISCOVERY-01 | The system shall allow Patients to browse all approved doctors and view their availability.                                                                                                                                                                                                                                                                         | Test: Approved doctors listed with schedules                                                                                                                                                                                                        |
| F-DISCOVERY-02 | The system shall allow Patients to filter doctors by specialization (e.g., Cardiology, Pediatrics, Dermatology).                                                                                                                                                                                                                                                    | Test: Filter returns matching results                                                                                                                                                                                                               |
| F-DISCOVERY-03 | The system shall allow Patients to search doctors by name or specialty.                                                                                                                                                                                                                                                                                             | Test: Search returns matching doctors                                                                                                                                                                                                               |
| F-DISCOVERY-04 | The system shall provide an AI-powered recommendation feature that suggests doctors based on patient-described symptoms or healthcare needs. The model provider shall be selected by configuration and shall be interchangeable without a code change.                                                                                                              | Test: AI recommendation returns relevant doctors; the provider contract suite passes for every registered provider                                                                                                                                  |
| F-DISCOVERY-05 | The system shall display doctor profiles with: name, specialty, bio, PRC credentials, price per visit, and available time slots.                                                                                                                                                                                                                                    | Test: All fields render on profile page                                                                                                                                                                                                             |
| F-DISCOVERY-06 | The system shall support more than one model provider for the AI features: any endpoint that speaks the OpenAI chat-completions API and Anthropic's Messages API. The provider, endpoint, model and fallback chain shall be configuration, and a provider shall be added without changing the feature code.                                                         | Test: The provider contract suite passes for every registered provider; the registry refuses an unknown or half-configured provider                                                                                                                 |
| F-DISCOVERY-07 | The system shall let the deployment constrain where patient data may be processed: it shall refuse to start when the configured provider processes data outside the allowed countries, or cannot sign an agreement covering health data, when the corresponding guard is enabled. It shall strip direct identifiers from the text before it leaves the application. | Test: The environment validation rejects a provider outside `AI_ALLOWED_REGIONS` and a provider that is not health-data eligible when `AI_REQUIRE_PHI_ELIGIBLE=true`; the service test proves identifiers are removed before the provider is called |

### 3.5 Appointment Booking

**ID:** F-APPT

**Description:** The system shall enable Doctors to manage availability and Patients to discover, book, and manage appointments — operating in Philippine Time (PHT, UTC+8).

**Priority:** Critical

#### Functional Requirements

| ID        | Requirement                                                                                                                                                                                                                                                           | Verification                                                                                                                                                                                                      |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| F-APPT-01 | The system shall allow Doctors to set recurring weekly availability with configurable time slots (15, 30, or 60 minutes).                                                                                                                                             | Test: Availability saved, slots generated                                                                                                                                                                         |
| F-APPT-02 | The system shall allow Doctors to block specific dates/times for personal time or admin work.                                                                                                                                                                         | Test: Blocked slots not visible to patients                                                                                                                                                                       |
| F-APPT-03 | The system shall allow Patients to book an appointment by selecting a Doctor, slot, and providing reason for visit.                                                                                                                                                   | Test: Appointment created, confirmation displayed                                                                                                                                                                 |
| F-APPT-04 | The system shall prevent double-booking by locking the slot during the booking transaction.                                                                                                                                                                           | Test: Concurrent booking attempts — one succeeds, one fails                                                                                                                                                       |
| F-APPT-05 | The system shall allow Patients to cancel an appointment.                                                                                                                                                                                                             | Test: Cancelled appointment status updated                                                                                                                                                                        |
| F-APPT-06 | The system shall allow Patients to reschedule an appointment to another available slot.                                                                                                                                                                               | Test: Original slot freed, new slot booked                                                                                                                                                                        |
| F-APPT-07 | The system shall allow Doctors to mark an appointment as: booked, confirmed, in_progress, completed, or cancelled.                                                                                                                                                    | Test: Status transitions follow valid state machine                                                                                                                                                               |
| F-APPT-08 | The system shall display an appointment history timeline for both Patient and Doctor.                                                                                                                                                                                 | Test: History page shows past and future appointments                                                                                                                                                             |
| F-APPT-09 | The system shall operate entirely in Philippine Time (PHT, UTC+8).                                                                                                                                                                                                    | Test: All times displayed in PHT                                                                                                                                                                                  |
| F-APPT-10 | The system shall require explicit, appointment-scoped consent to share the Patient's health data with the selected Doctor before a consultation is booked. The consent shall reference the notice version shown to the Patient and be stored with the appointment.    | Test: Booking without a current consent grant returns `PRIVACY_CONSENT_REQUIRED` (403) and creates no appointment; granted consent is persisted against the appointment                                           |
| F-APPT-11 | The system shall allow a Patient to withdraw the consent of an upcoming appointment. The withdrawal shall be recorded against the same appointment and notice version, and the consultation shall be cancelled because it can no longer take place.                   | Test: The revocation is stored as a `granted = false` consent log, the appointment becomes `CANCELLED` and its pending payment is closed                                                                          |
| F-APPT-12 | The system shall allow a Patient to export their complete consent history (type, scope, notice version, timestamp) as a machine-readable file.                                                                                                                        | Test: `consent.export` returns a JSON or CSV file containing the Patient's own consent records only                                                                                                               |
| F-APPT-13 | The system shall require explicit, appointment-scoped consent to a remote consultation before a consultation is booked. The consent shall reference the notice version shown to the Patient, and the notice text shall be kept in the repository next to its version. | Test: Booking without a current remote-consultation grant returns `REMOTE_CONSENT_REQUIRED` (403) and creates no appointment; the granted consent is persisted against the appointment under its own consent type |

#### State Machine

```
booked ──→ confirmed ──→ in_progress ──→ completed
  │                         │
  └──→ cancelled            └──→ cancelled
```

### 3.6 Consultation Payments

**ID:** F-PAY

**Description:** The system shall collect the doctor's consultation fee through an external payment gateway before the consultation takes place, and shall keep an auditable record of every payment.

**Priority:** High

#### Functional Requirements

| ID       | Requirement                                                                                                                                                                                       | Verification                                                                                                                      |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| F-PAY-01 | The system shall derive the payable amount from the Doctor's listed consultation fee. The client shall never send an amount.                                                                      | Test: The checkout is created for the doctor's listed price; a client-supplied amount is ignored                                  |
| F-PAY-02 | The system shall open a hosted checkout session with the configured payment provider and redirect the Patient to it.                                                                              | Test: `payments.createCheckout` returns the provider's checkout URL                                                               |
| F-PAY-03 | The system shall mark a payment as settled only after the provider confirms it (signed webhook).                                                                                                  | Test: An unsigned webhook is rejected; a signed webhook settles the matching payment                                              |
| F-PAY-04 | The system shall apply webhook events idempotently (providers retry deliveries).                                                                                                                  | Test: A repeated "paid" event does not change the payment again                                                                   |
| F-PAY-05 | The system shall close pending payments when the appointment is cancelled so a cancelled consultation cannot be paid for.                                                                         | Test: Cancelling the appointment moves the pending payment to `CANCELLED`                                                         |
| F-PAY-06 | The system shall allow an administrator to refund a settled payment through the provider and record the refund in the audit log.                                                                  | Test: `payments.refund` calls the provider, marks the payment `REFUNDED` and writes an audit entry                                |
| F-PAY-07 | The system shall never expose clinical data to the payment provider. Only the amount, a description and the Patient's contact details leave the system.                                           | Test: The checkout payload carries the reference, amount and billing details only                                                 |
| F-PAY-08 | The system shall refuse the local test payment flow outside development.                                                                                                                          | Test: The API refuses to boot with `PAYMENTS_PROVIDER=mock` in production                                                         |
| F-PAY-09 | The system shall integrate with payment providers through a provider-agnostic adapter layer: the booking flow, the webhook handling and the admin console shall not depend on a specific gateway. | Test: The provider contract suite passes for every registered gateway (local test, PayMongo, Stripe)                              |
| F-PAY-10 | The system shall normalize each gateway's webhooks into a canonical event model and shall verify the gateway's signature over the unmodified request body before applying an event.               | Test: Each adapter translates its own payload into a canonical event; a broken signature is rejected                              |
| F-PAY-11 | The system shall allow the payment provider to be replaced by configuration alone, without a code change to the booking or payment flow.                                                          | Test: `PAYMENTS_PROVIDER` selects the gateway; the configuration validation asks the provider registry which credentials it needs |

#### Payment lifecycle

```
pending ──→ paid ──→ refunded
   │
   ├──→ failed
   └──→ cancelled
```

#### Provider integration (provider-agnostic)

The consultation fee is collected through an **adapter layer** instead of a
gateway-specific service. Every gateway implements one contract
(`PaymentProvider`) and is registered in `apps/api/src/payments/payment-providers.ts`:

```
                 ┌──────────────────────────────┐
  booking ─────▶ │ PaymentsService (canonical)  │ ─────▶ payments table
                 └──────────────┬───────────────┘
                                │  PaymentProvider contract
              ┌─────────────────┼─────────────────┐
              ▼                 ▼                 ▼
        local test         PayMongo            Stripe
        (test mode)      (GCash/Maya)      (cards/wallets)
```

| Layer                  | Responsibility                                                                                            |
| ---------------------- | --------------------------------------------------------------------------------------------------------- |
| `payment-provider.ts`  | The canonical contract: checkout, refund, `fetchPayment`, canonical webhook events, declared capabilities |
| `payment-providers.ts` | The registry: the only place that knows gateway ids, labels and required credentials                      |
| `providers/*.ts`       | One adapter per gateway: API shape, signature scheme and event translation                                |
| `payments.service.ts`  | Gateway-agnostic logic: amount, state transitions, idempotency, audit trail                               |

Rules that keep the layer honest:

- The service asks **capabilities** (`refunds`, `webhooks`, `manualConfirmation`,
  `testMode`) instead of comparing gateway names.
- Webhook payloads are translated into canonical events (`paid`, `failed`,
  `refunded`, `pending`, `expired`); the service never parses a gateway's
  own event names.
- Signatures are verified over the unmodified raw body in constant time.
- A missed webhook is recovered with `payments.reconcile`, which asks the
  gateway for the current state (gateways rarely replay missed deliveries).
- Every adapter must pass the shared provider contract suite
  (`payment-provider.contract.spec.ts`) before it is accepted.

### 3.7 Consultation Session

**ID:** F-CONSULT

**Description:** The system shall facilitate real-time video consultations between Patients and Doctors directly in the browser, optimized for Philippine internet conditions.

**Priority:** Critical

> **Implementation note:** Video is fully implemented in the backend via `livekit-server-sdk` (`createRoom`, `generateToken`, `joinRoom`, `endRoom`) and the web uses `@livekit/components-react`. It requires `LIVEKIT_URL` / `LIVEKIT_API_KEY` / `LIVEKIT_API_SECRET` to be configured; when unconfigured the endpoints return `403 Video consultation is not configured`.

#### Functional Requirements

| ID           | Requirement                                                                                    | Verification                                                |
| ------------ | ---------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| F-CONSULT-01 | The system shall generate a unique video room for each appointment.                            | Test: Room created at appointment start time                |
| F-CONSULT-02 | The system shall allow the Patient to join the video room at the appointment start time.       | Test: Join button activates at scheduled time               |
| F-CONSULT-03 | The system shall allow the Doctor to admit the Patient into the call.                          | Test: Patient's screen transitions to active call           |
| F-CONSULT-04 | The system shall provide controls for: mute/unmute, camera on/off, and end call on both sides. | Test: Each control functions independently                  |
| F-CONSULT-05 | The system shall redirect both parties to a post-visit screen when the call ends.              | Test: After end call, users see respective post-visit pages |
| F-CONSULT-06 | The system shall store call metadata (duration, participants, timestamps) for records.         | Test: Call record created in DB                             |

### 3.8 Medical Records & Prescriptions

**ID:** F-RECORDS

**Description:** The system shall allow Doctors to document findings, recommendations, and prescriptions after each consultation, and Patients to view their basic medical records.

**Priority:** Critical

#### Functional Requirements

| ID           | Requirement                                                                                                      | Verification                                    |
| ------------ | ---------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| F-RECORDS-01 | The system shall allow Doctors to add consultation notes after each appointment.                                 | Test: Notes saved and linked to appointment     |
| F-RECORDS-02 | The system shall allow Doctors to write electronic prescriptions with medication name, dosage, and instructions. | Test: Prescription saved and visible to patient |
| F-RECORDS-03 | The system shall allow Patients to view their basic medical records and prescriptions from past consultations.   | Test: Patient sees records list                 |
| F-RECORDS-04 | The system shall allow Doctors to view a patient's consultation history and previously issued records.           | Test: Doctor sees patient's past appointments   |

### 3.9 Notifications and Reminders

**ID:** F-NOTIF

**Description:** The system shall notify users of important events via real-time push notifications.

**Priority:** Critical

#### Functional Requirements

| ID         | Requirement                                                                                        | Verification                                        |
| ---------- | -------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| F-NOTIF-01 | The system shall send real-time push notifications for booked, upcoming, and updated appointments. | Test: Push notification received on schedule change |
| F-NOTIF-02 | The system shall notify users when an appointment is booked, rescheduled, or cancelled.            | Test: Notification sent within 5 seconds of event   |
| F-NOTIF-03 | The system shall send a notification to the Doctor when a Patient has booked an appointment.       | Test: Doctor receives booking notification          |
| F-NOTIF-04 | The system shall allow users to configure their notification preferences.                          | Test: Toggling notifications on/off works           |

### 3.9 Admin Module

**ID:** F-ADMIN

**Description:** The system shall provide an administration interface for platform-wide management: user and doctor management, doctor approval and verification, audit logs, security alerts, and platform reports.

**Priority:** Critical

#### Functional Requirements

| ID         | Requirement                                                                                                                     | Verification                                          |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| F-ADMIN-01 | The system shall provide an admin dashboard with platform metrics (users, doctors, appointments, security) and recent activity. | Test: Dashboard renders metrics and recent activity   |
| F-ADMIN-02 | The system shall allow admins to search users, change their roles, and ban/unban accounts.                                      | Test: Role changes and bans persist in the user table |
| F-ADMIN-03 | The system shall allow admins to approve, reject, or verify doctors (PRC license verification) and unverify them.               | Test: Approval/rejection/verification status updates  |
| F-ADMIN-04 | The system shall provide audit logs searchable by actor, action, and date range with pagination.                                | Test: Logs filter by actor/action/date and paginate   |
| F-ADMIN-05 | The system shall provide date-range reports for appointments and platform activity.                                             | Test: Reports render for the selected date range      |
| F-ADMIN-06 | The system shall allow admins to review security alerts and manage admin notification preferences.                              | Test: Alerts marked read; notification toggles work   |

### 3.10 Chat Module

**ID:** F-CHAT

**Description:** The system shall provide real-time, persistent messaging between patients and their doctor, with read tracking.

**Priority:** High

#### Functional Requirements

| ID        | Requirement                                                                                                  | Verification                                         |
| --------- | ------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------- |
| F-CHAT-01 | The system shall deliver messages in real time via Socket.IO between patients and their doctor.              | Test: Sent message appears on both sides immediately |
| F-CHAT-02 | The system shall persist messages, track read state, and let users mark conversations as read.               | Test: Reload shows history; unread counts update     |
| F-CHAT-03 | The system shall sanitize message content before storage to prevent markup injection (isomorphic-dompurify). | Test: Script tags in messages are stripped           |

---

## 4. External Interface Requirements

### 4.1 User Interfaces

#### General Requirements

- **UI-01** — All pages shall be built using the shared `@workspace/ui` component library (Base UI + Tailwind CSS).
- **UI-02** — The UI shall support light and dark themes, with theme preference stored and respected.
- **UI-03** — The UI shall be responsive and functional on screen sizes from 320px (mobile) to 2560px (ultrawide desktop). **Mobile-first design is mandatory**.
- **UI-04** — All forms shall display validation errors inline, below the relevant input.
- **UI-05** — Loading states shall be indicated by skeleton placeholders or spinners.
- **UI-06** — Error states shall display a user-friendly message with a retry action where applicable.

#### Key Screens

**Patient Screens:**

| Screen          | Purpose                                                      |
| --------------- | ------------------------------------------------------------ |
| Landing / Home  | Search doctors by specialty, featured doctors, quick actions |
| Doctor Search   | Filter by specialty, availability; AI recommendation         |
| Doctor Profile  | PRC credentials, specialty, bio, available slots             |
| Booking Flow    | Select doctor and slot → confirm                             |
| My Appointments | Upcoming and past appointments with status                   |
| Video Call      | In-call interface optimized for mobile                       |
| Medical Records | View basic medical records and prescriptions                 |
| Settings        | Profile, notification preferences                            |

**Doctor Screens:**

| Screen               | Purpose                                 |
| -------------------- | --------------------------------------- |
| Dashboard            | Today's schedule, upcoming appointments |
| Availability Manager | Weekly calendar, set/block slots        |
| Patient Queue        | Waiting patients, upcoming visits       |
| Video Call           | In-call interface                       |
| Consultation Notes   | Add notes and prescriptions after visit |
| Appointment History  | Past consultations and patient records  |
| Settings             | Profile, PRC license, schedule          |

### 4.2 Hardware Interfaces

| Interface      | Description                                                                                               |
| -------------- | --------------------------------------------------------------------------------------------------------- |
| **Camera**     | The system shall access the user's webcam via the browser's `getUserMedia()` API for video consultations. |
| **Microphone** | The system shall access the user's microphone via the browser's `getUserMedia()` API for audio.           |
| **Speaker**    | The system shall output audio through the device's default speaker, headset, or earphones.                |

### 4.3 Software Interfaces

#### External Services

| Service                           | Interface Type                                       | Purpose                                                  | Data                                                              |
| --------------------------------- | ---------------------------------------------------- | -------------------------------------------------------- | ----------------------------------------------------------------- |
| **Better Auth**                   | REST API + SDK                                       | Authentication, session management, RBAC                 | User credentials, roles, sessions                                 |
| **LiveKit**                       | JavaScript SDK + REST API                            | Video room creation and management                       | Room tokens, participant identities                               |
| **Model provider** (configurable) | OpenAI-compatible chat API or Anthropic Messages API | AI doctor recommendation based on symptoms               | Symptom description, doctor specialty data, recommendation result |
| **Local Filesystem**              | Filesystem API                                       | File storage for attachments (profile photos, documents) | File binaries, metadata                                           |
| **PostgreSQL**                    | Prisma ORM + SQL                                     | Primary data storage                                     | All application data                                              |
| **Socket.io**                     | WebSocket (Socket.IO server on the HTTP server)      | Real-time push notifications                             | Appointment events, notification payloads                         |

#### Internal Packages

| Package             | Purpose                                     | Location          |
| ------------------- | ------------------------------------------- | ----------------- |
| `@workspace/ui`     | Shared UI components (Base UI)              | `packages/ui`     |
| `@workspace/shared` | Shared types, validation schemas, utilities | `packages/shared` |

### 4.4 Communications Interfaces

| Protocol            | Usage                                                         |
| ------------------- | ------------------------------------------------------------- |
| **HTTPS (TLS 1.3)** | All client-server communication                               |
| **WebRTC**          | Peer-to-peer video/audio streaming (via LiveKit server relay) |
| **WebSocket**       | Real-time notifications via Socket.io (raw Socket.IO server)  |
| **REST (JSON)**     | Standard CRUD operations via API                              |

---

## 5. Non-Functional Requirements

### 5.1 Performance

| ID          | Requirement                                      | Target                                                    |
| ----------- | ------------------------------------------------ | --------------------------------------------------------- |
| NFR-PERF-01 | Page load time (initial, Metro Manila broadband) | < 2 seconds                                               |
| NFR-PERF-02 | Page load time (initial, provincial 3G)          | < 5 seconds                                               |
| NFR-PERF-03 | API response time (p95)                          | < 300ms for read operations, < 500ms for write operations |
| NFR-PERF-04 | Notification delivery latency                    | < 5 seconds                                               |
| NFR-PERF-05 | Total page weight                                | < 500 KB (critical for data-capped mobile users)          |

#### 5.1.1 Measured page weight and bundle budget

The web app is built with `next build` and ships compressed (gzip/brotli)
JavaScript. The table below records the measured initial JavaScript payload
per route, taken from the production build (`apps/web/scripts/check-bundle-budget.mjs`).
Modern browsers skip the `noModule` legacy polyfill bundle, so it is excluded.

| Route                        | Initial JS (gzip) | Budget (gzip) |
| ---------------------------- | ----------------- | ------------- |
| `/`                          | 159 KB            | 175 KB        |
| `/about`                     | 161 KB            | 185 KB        |
| `/sign-in`                   | 134 KB            | 185 KB        |
| `/doctors`                   | 167 KB            | 195 KB        |
| `/patient/dashboard`         | 174 KB            | 210 KB        |
| `/patient/appointments`      | 179 KB            | 220 KB        |
| `/patient/appointments/[id]` | 220 KB            | 275 KB        |
| `/patient/appointments/book` | 218 KB            | 285 KB        |
| `/doctor/dashboard`          | 172 KB            | 210 KB        |
| `/doctor/consultations/[id]` | 194 KB            | 240 KB        |
| `/admin/dashboard`           | 172 KB            | 210 KB        |
| `/admin/users`               | 189 KB            | 230 KB        |
| `/patient/chat`              | 185 KB            | 225 KB        |

The sizes are read from the CI build (Turbopack, the toolchain the Docker
image uses); a webpack build of the same tree is ~10% larger.

Rules that keep the numbers in place:

- The LiveKit SDK (~560 KB raw) is only fetched when a consultation room is
  opened; it is never part of a page's initial payload.
- The browser bundle imports `@workspace/shared` through deep paths only, so
  Zod and the schema barrel stay out of the client bundle.
- CI runs `pnpm --filter web check:budget` after the build and fails when a
  route exceeds its budget (`scripts/check-bundle-budget.mjs`).
- The API compresses JSON responses (gzip/brotli, threshold 1 KB), so tRPC
  payloads are transferred compressed.

### 5.2 Security and Privacy

| ID         | Requirement                                                                                                   |
| ---------- | ------------------------------------------------------------------------------------------------------------- |
| NFR-SEC-01 | Sensitive data protections are a production-hardening requirement and require formal review before launch.    |
| NFR-SEC-02 | All data in transit shall be encrypted using TLS 1.3.                                                         |
| NFR-SEC-03 | Passwords shall be hashed using scrypt (Better Auth default, via node:crypto).                                |
| NFR-SEC-04 | Session tokens shall be cryptographically random and stored as HTTP-only, SameSite=Lax cookies.               |
| NFR-SEC-05 | API endpoints shall enforce rate limiting (30 requests per 60-second window).                                 |
| NFR-SEC-06 | All database queries shall use parameterized queries to prevent SQL injection.                                |
| NFR-SEC-07 | Access to health records shall be logged with: user ID, timestamp, IP address, action performed, resource ID. |
| NFR-SEC-08 | Audit-log retention requirements will be finalized during production hardening.                               |
| NFR-SEC-09 | A support contact and privacy-governance process will be defined before production launch.                    |
| NFR-SEC-10 | The system shall provide account data access, correction, and deletion controls.                              |

### 5.3 Reliability and Availability

| ID         | Requirement                                   | Target                                                                                                                                                                                                                                        |
| ---------- | --------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| NFR-REL-01 | System uptime (excluding planned maintenance) | 99.9% uptime                                                                                                                                                                                                                                  |
| NFR-REL-02 | Graceful degradation                          | Video call continues in audio-only mode if video fails; messaging remains available if video service is down — ⚠️ Partial (messaging/Socket.io operational; video graceful-degradation not yet exercisable because backend video is stubbed). |
| NFR-REL-03 | Error handling                                | All API errors return consistent JSON structure: `{ error: string, code: string, details?: any }` — ✅ Implemented (HttpExceptionFilter emits { error, code, details } with SRS Appendix C codes).                                            |
| NFR-REL-04 | Retry policy                                  | Transient failures (network timeouts, 5xx) shall retry up to 3 times with exponential backoff                                                                                                                                                 |

### 5.4 Usability

| ID        | Requirement                                                                                      |
| --------- | ------------------------------------------------------------------------------------------------ |
| NFR-UX-01 | No more than 3 taps/clicks to reach any core action (book appointment, join call, view records). |
| NFR-UX-02 | All error messages shall be written in plain language (not technical jargon).                    |
| NFR-UX-03 | Critical actions (booking, ending call) shall require explicit confirmation.                     |
| NFR-UX-04 | The video call interface shall have a maximum of 5 large, easy-to-tap controls on mobile.        |
| NFR-UX-05 | Touch targets (buttons, links) shall be at least 44x44px on mobile for easy tapping.             |

### 5.5 Scalability

| ID          | Requirement                                                                                 |
| ----------- | ------------------------------------------------------------------------------------------- |
| NFR-SCAL-01 | The system shall support 10,000 registered users in the first year.                         |
| NFR-SCAL-02 | The API layer shall scale horizontally without requiring code changes.                      |
| NFR-SCAL-03 | The database shall support read replicas for scaling read-heavy operations.                 |
| NFR-SCAL-04 | Static assets shall be served via CDN for low-latency access across all Philippine regions. |

### 5.6 Production Readiness

Formal privacy, regulatory, data-residency, and certification work is not part of this MVP and must be completed before production launch.

---

## 6. Appendices

### Appendix A: Data Models (Prisma)

The complete schema is maintained at `packages/db/src/prisma/contract.prisma` (the `@telehealth/db` workspace). All primary keys use `uuid()` (migrated from `cuid()`). Key models:

**User Model:**

```
- id: String @id @default(uuid())
- email, emailVerified, mobile, mobileVerified
- name, image, role (PATIENT/DOCTOR/ADMIN)
- banned, banReason, banExpires
- failedLoginAttempts, lockoutUntil          // Account lockout
- twoFactorEnabled, twoFactorSecret, twoFactorBackupCodes  // 2FA
- Relationships: sessions, accounts, securityAlerts,
  patientProfile, doctorProfile, consentLogs,
  appointments (as Patient), notifications,
  sentMessages/receivedMessages, reviews
```

**PatientProfile Model:**

```
- id, userId (unique), dob, sex, phone, address
- philhealthNumber, weight, height, medicalHistory (Json?)
```

**DoctorProfile Model:**

```
- id, userId (unique), specialty, prcLicenseNumber
- prcLicenseExpiry, philhealthAccreditation
- pdeaS2License, pdeaS2Expiry, bio, clinicAddress
- pricePerVisit (Decimal), isApproved (default false)
- Relationships: appointments, availabilitySchedule, reviews
```

**AvailabilitySchedule Model:**

```
- id, doctorId (unique)
- monday..sunday: String (JSON array of time slots, default "[]")
- slotDuration: Int (default 30)
- Relationships: appointments, timeOffs
```

**TimeOff Model:**

```
- id, scheduleId, startDate, endDate, reason?
```

**Appointment Model:**

```
- id @default(uuid()), patientId, doctorId, scheduleId
- startTime, endTime, status (AppointmentStatus)
- reason?, symptoms?, type (VIDEO/PHONE/IN_PERSON)
- roomUrl?, notes?
- Relationships: patient, doctor, schedule, consultation,
  chatMessages[], reviews[]
```

**Consultation Model:**

```
- id, appointmentId (unique)
- patientNotes?, doctorNotes?, diagnosis?, plan?
- Relationships: appointment, prescriptions[]
```

**Prescription Model:**

```
- id, consultationId, medicationName, dosage
- frequency, duration, instructions?
```

**Review Model:**

```
- id @default(uuid()), patientId, doctorId, appointmentId
- rating (Int 1-5), comment?
- @@unique([patientId, appointmentId])
```

**ChatMessage Model:**

```
- id @default(uuid()), senderId, receiverId
- appointmentId?, content, isRead (default false)
```

**Notification Model:**

```
- id @default(uuid()), userId, type (NotificationType enum)
- title, body?, isRead, readAt?
```

**NotificationPreference Model:**

```
- id, userId (unique)
- appointmentReminder, appointmentConfirmation, appointmentCancelled
- newMessage, scheduleUpdated, system (all Boolean @default(true))
- pushEnabled (Boolean @default(true))
```

**PushSubscription Model:**

```
- id, userId, endpoint (unique), p256dh, auth, userAgent?
```

**NotificationType enum:** APPOINTMENT_REMINDER, APPOINTMENT_CONFIRMATION, APPOINTMENT_CANCELLED, NEW_MESSAGE, SCHEDULE_UPDATED, SYSTEM

**SecurityAlert Model:**

```
- id, userId, title, message, ipAddress?, userAgent?, read
```

**AuditLog Model:**

```
- id, action, actorId, actorEmail, targetId?, targetEmail?, reason?, timestamp
```

**ConsentLog Model:**

```
- id, userId, consentType, granted, ipAddress?
- appointmentId?   // set for appointment-scoped consent (consultation_data_sharing, remote_consultation)
- policyVersion?   // notice version the patient accepted
```

### Appendix B: API Route Map

> **Decision (2026-11-30):** the REST/tRPC split is now **permanent**, not a
> migration in progress. The two surfaces are separated by purpose, not by
> legacy:
>
> - **tRPC** (`/api/trpc`) — the **domain surface**. Everything the app
>   itself calls: appointments, availability, admin and audit, chat, consent,
>   doctors, documents, notifications, patients, payments, push,
>   recommendations, records, reviews, security alerts and users.
> - **REST** (`/api/**`) — the **edge surface**. Better Auth, multipart and
>   binary transfers (document upload, avatar upload, file download),
>   third-party integrations (LiveKit tokens, payment provider webhooks) and
>   the public doctor directory.
>
> The admin and audit-log surface is on tRPC (`admin`, `auditLogs`). See
> B.1 for the rule, B.2 for the reasoning and B.6 for the known costs.

#### B.1 The rule

| The endpoint is…                                                                                  | It goes on… |
| ------------------------------------------------------------------------------------------------- | ----------- |
| A domain procedure the web app calls (appointments, availability, admin, audit, chat, consent, …) | tRPC        |
| Part of the admin / compliance area                                                               | tRPC        |
| A multipart upload or a file stream                                                               | REST        |
| A third-party callback or integration token                                                       | REST        |
| Owned by Better Auth                                                                              | REST        |
| Public, unauthenticated directory data                                                            | REST        |

A module may have both: `documents` exposes tRPC procedures for the metadata
and a REST controller for the multipart upload and the authenticated file
download; `payments` exposes tRPC procedures for checkout, listing and
refunds, and a REST controller for the provider webhooks. Both are
deliberate — a webhook needs the raw body and a download needs a stream,
neither of which tRPC handles.

#### B.2 Why the admin surface is on tRPC

1. **One contract for the whole domain.** The admin procedures are inferred
   from the server's Zod schemas exactly like the rest of the app, so the
   web no longer hand-writes the admin response types.
2. **Server-side filtering is part of the contract.** Search, filtering and
   pagination over `admin.listUsers`, `admin.listAllDoctors`,
   `admin.reports` and `auditLogs.list` live in the router inputs and are
   covered by contract tests.
3. **The compliance surface is read by the admin console, which is a tRPC
   client.** Keeping a second REST surface for it would mean two validation
   paradigms and two response-type registries for the same data.
4. **The contract drift is closed.** The admin responses are declared as
   Zod contracts in the API (`admin.contracts.ts`,
   `audit-logs.contracts.ts`), so the web infers them instead of restating
   them.

#### B.3 REST routes

Global prefix `/api`. Health lives at `/` (no prefix). Socket.IO is mounted
on the raw server at `/socket.io` (outside the prefix).

```
# Health
GET  /                              # Liveness + database probe

# Authentication (Better Auth — owns /api/auth/*)
# The exact sub-paths are Better Auth's route set; the web calls them
# through the Better Auth client SDK, never by hand.
POST /api/auth/sign-in
POST /api/auth/sign-up
POST /api/auth/sign-out
POST /api/auth/reset-password
POST /api/auth/forgot-password
POST /api/auth/change-password
GET  /api/auth/session
POST /api/auth/two-factor/verify
POST /api/auth/two-factor/enable
POST /api/auth/two-factor/disable
POST /api/auth/two-factor/backup-codes

# Documents — multipart upload and authenticated binary download
POST /api/documents                # Multipart, 10 MB cap + MIME/magic-byte check
GET  /api/documents/:id/file       # Authenticated stream — never public

# Users — multipart avatar and public directory
POST /api/users/me/avatar          # Multipart upload
GET  /api/users/public             # Public doctor directory (no PHI)

# Payments — provider webhooks (raw body + signature verification)
POST /api/payments/webhook
POST /api/payments/webhook/:provider

# Video consultation (LiveKit) — third-party token minting
POST /api/video/join               # Get token to join the appointment room
POST /api/video/end                # End consultation
```

#### B.4 tRPC procedures

Mounted at `/api/trpc`. 87 procedures across 17 routers. Role restrictions
are enforced by `RolesMiddleware`; 2FA is required for DOCTOR and ADMIN
procedures.

```
admin           dashboard, reports, listUsers, getUser, updateUser, banUser,
                unbanUser, setRole, listAllDoctors, approveDoctor,
                rejectDoctor, verifyDoctor, unverifyDoctor
appointments    create, findMine, findUpcoming, findHistory, findOne,
                updateStatus, cancel, reschedule, sendReminders
auditLogs       list
availability    setAvailability, getMyAvailability, addTimeOff, getTimeOff,
                deleteTimeOff, getAvailableSlots, getSchedule
chat            conversations, conversation, contacts, unreadCount, send,
                markAsRead
consent         list, record, export, revokeForAppointment
doctors         list, byId, register, myProfile, updateMyProfile
documents       byAppointment, mine
notifications   list, unreadCount, preferences, updatePreferences,
                markAllRead, markAsRead
patients        me, updateMe
payments        createCheckout, myPayments, byId, list, refund, reconcile,
                activeProvider, providers, confirm
push            vapidPublicKey, subscribe, unsubscribe
recommendations recommend, checkSymptoms
records         create, byAppointment, myRecords, myPrescriptions,
                doctorPatients, doctorPatientRecords
reviews         create, byDoctor, myReviews, hasReviewed
securityAlerts  list, markAllRead
users           me, updateMe, sessions, revokeSession, revokeOtherSessions,
                deleteAccount
```

#### B.5 What is authoritative where both exist

For the same domain data, the **tRPC procedure is authoritative for the
web client**. The REST path is not a second implementation — it calls the
same service. Two modules deliberately expose both: `documents` (tRPC
queries the metadata, the REST controller owns the multipart upload and
the authenticated download) and `payments` (tRPC owns checkout, listing
and refunds, the REST controller owns the provider webhooks).

#### B.6 Known costs of the dual surface

These are accepted deliberately, not overlooked:

1. **Dates cross the two surfaces differently.** tRPC responses keep real
   `Date` objects (the shared `dateTransformer`); REST responses carry
   ISO-8601 strings. The web normalizes with `toDate()` in
   `apps/web/lib/dates.ts` — never `new Date(obj.createdAt)`.
2. **One validation paradigm, one hand-written OpenAPI schema.** Every
   input is validated with Zod: the tRPC procedures through their
   contracts, the two remaining REST bodies through
   `ZodValidationPipe`. The cost is that the OpenAPI schema for those
   two bodies is written by hand with `@ApiBody` instead of being derived
   from a DTO class.
3. **Swagger covers REST only**, and is disabled in production. The admin
   and compliance surface is therefore not in the OpenAPI document; it is
   specified here and enforced by the generated router contracts.
4. **The REST surface is small by design.** Every new domain endpoint
   lands on tRPC unless it needs a raw body, a stream or a third-party
   signature.

### Appendix C: Error Codes

| Code                           | HTTP Status | Description                                                                   |
| ------------------------------ | ----------- | ----------------------------------------------------------------------------- |
| `UNAUTHORIZED`                 | 401         | Missing or invalid authentication token                                       |
| `FORBIDDEN`                    | 403         | Authenticated but insufficient permissions                                    |
| `NOT_FOUND`                    | 404         | Resource does not exist                                                       |
| `VALIDATION_ERROR`             | 422         | Request body failed validation                                                |
| `CONFLICT`                     | 409         | Resource conflict (e.g., double-booking)                                      |
| `RATE_LIMITED`                 | 429         | Too many requests                                                             |
| `SLOT_UNAVAILABLE`             | 409         | Requested time slot is no longer available                                    |
| `CANCELLATION_WINDOW`          | 422         | Cannot cancel outside allowed window                                          |
| `LICENSE_EXPIRED`              | 403         | Doctor's PRC license is expired                                               |
| `PRIVACY_CONSENT_REQUIRED`     | 403         | Required privacy/consultation consent not granted                             |
| `REMOTE_CONSENT_REQUIRED`      | 403         | The patient has not consented to the remote consultation                      |
| `PAYMENT_NOT_CONFIGURED`       | 400         | The requested payment procedure is not available with the configured provider |
| `PAYMENT_REFUND_REJECTED`      | 400         | The payment provider rejected the refund request                              |
| `PAYMENT_REFUND_UNSUPPORTED`   | 400         | The payment provider that handled the payment does not support refunds        |
| `PAYMENT_PROVIDER_UNKNOWN`     | 400         | The webhook names a payment provider that is not registered                   |
| `PAYMENT_PROVIDER_UNAVAILABLE` | 400         | The payment provider could not be reached (reconcile failed)                  |
| `INTERNAL_ERROR`               | 500         | Unexpected server error                                                       |

### Appendix D: Production Readiness

Formal privacy, regulatory, certification, and data-residency review remains out of scope for this MVP.

### Appendix E: Deliverables Checklist (WC Launchpad Submission — SE Track)

| Deliverable              | Details                                                 | Status                |
| ------------------------ | ------------------------------------------------------- | --------------------- |
| Pair Programming Session | Schedule via booking link                               | ⬜ To be scheduled    |
| Video Recording          | Max 15 min — app walkthrough, code overview, challenges | ⬜ To be recorded     |
| Local Development Setup  | pnpm dev                                                | ✅ Ready              |
| Git Repository           | https://github.com/leodyversemilla07/telehealth-app     | ✅ Private/accessible |

**Deadline:** 11:59 PM, May 30, 2026  
**Submission:** https://forms.gle/2QrDQ17KBhHqWqBK9

### Bonus Features Implemented

| Feature                         | Description                                                                             |
| ------------------------------- | --------------------------------------------------------------------------------------- |
| In-app Chat                     | Real-time secure messaging via Socket.io between patient and doctor                     |
| Doctor Reviews & Ratings        | Patients can rate (1-5) and review doctors post-consultation                            |
| AI Symptom Checker              | Model-provider-agnostic symptom analysis with condition assessment                      |
| Two-Factor Authentication (2FA) | TOTP via authenticator apps with backup codes                                           |
| Account Lockout                 | Auto-lock after 5 failed login attempts                                                 |
| Admin Dashboard                 | User management, doctor approval, audit logs, security alerts, reports                  |
| Appearance/Theme Toggle         | Light/dark mode across all roles (admin, doctor, patient)                               |
| Dynamic Breadcrumbs             | Context-aware navigation breadcrumbs                                                    |
| Design System                   | Custom telehealth-themed design system (oklch color palette)                            |
| Shared UI Components            | Empty states, spinners, date pickers, navigation menus                                  |
| Notification Preferences        | Per-type in-app and push notification toggles for all roles                             |
| Waiting Room Overlay            | Patient sees waiting state until doctor admits; doctor sees "Patient is waiting" banner |
| PRC Auto-Reverification         | Daily cron that deactivates expired licenses and warns expiring ones                    |
| Bundle Analyzer                 | @next/bundle-analyzer for monitoring page weight (NFR-PERF-04/05)                       |

---

**Document Version History**

| Version | Date       | Author | Changes                                                                                                                                                                                                                                                                                               |
| ------- | ---------- | ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1.0     | 2026-05-30 | System | Updated for WC Launchpad Builder Round — focused MVP with Patient/Doctor modules, AI recommendation, and real-time notifications                                                                                                                                                                      |
| 1.1     | 2026-05-27 | System | Provider→Doctor rename throughout; updated Appendix A (normalized Consultation/Prescription models); updated Appendix B (API routes to match implementation: /doctors, /availability, /records, /video, /notifications, /consent)                                                                     |
| 1.2     | 2026-05-29 | System | Added Doctor Reviews/Ratings schema and JSON structures in Appendix A.                                                                                                                                                                                                                                |
| 1.3     | 2026-05-30 | System | Updated schema to uuid(); added lockout, 2FA, chat, review, security models. Added bonus features. Final deliverable checklist.                                                                                                                                                                       |
| 1.4     | 2026-07-20 | System | Added notification preferences, PRC auto-reverification cron, waiting room overlay, post-visit redirect, and bundle analyzer.                                                                                                                                                                         |
| 1.5     | 2026-11-20 | System | Added Admin Module (F-ADMIN-01..06) and Chat Module (F-CHAT-01..03); refreshed to match the current implementation.                                                                                                                                                                                   |
| 1.6     | 2026-11-28 | System | Added F-APPT-10 (appointment-scoped, versioned consultation data-sharing consent enforced server-side at booking) and extended the ConsentLog model with `appointmentId`/`policyVersion`.                                                                                                             |
| 1.7     | 2026-11-29 | System | Added §3.6 Consultation Payments (F-PAY-01…F-PAY-08): the consultation fee is collected through a payment gateway, settled by signed webhooks and refunded by administrators. Added the `payments` router and the Payment model.                                                                      |
| 1.8     | 2026-11-29 | System | Added F-APPT-11 (withdrawal of the consultation consent for an upcoming appointment) and F-APPT-12 (export of the consent history as JSON/CSV). Added `consent.revokeForAppointment` and `consent.export`, plus the notice-version bump tooling (`pnpm consent:notice:bump`).                         |
| 1.9     | 2026-11-30 | System | Made the payment layer provider-agnostic (F-PAY-09…F-PAY-11): a canonical provider contract, a provider registry, a shared adapter contract suite, a Stripe adapter, canonical webhook events, a webhook route per provider and a reconcile procedure for missed webhooks.                            |
| 1.10    | 2026-11-30 | System | Recorded the REST/tRPC boundary (Appendix B): tRPC is the domain surface (admin and audit logs included); REST is limited to the edge surface (Better Auth, multipart/binary transfers, payment webhooks, LiveKit tokens, public directory). See B.6.                                                 |
| 1.11    | 2026-12-01 | System | Added F-APPT-13 (appointment-scoped, versioned consent to the remote consultation, enforced server-side at booking next to the data-sharing consent) and the `REMOTE_CONSENT_REQUIRED` error code. The notice text is versioned in `packages/shared`.                                                 |
| 1.12    | 2026-12-01 | System | Made the AI features model-provider agnostic (F-DISCOVERY-06/07): a provider contract, a registry and adapters for the OpenAI-compatible chat API and Anthropic's Messages API, with the provider, endpoint, model and fallback chain chosen by configuration, plus residency and health-data guards. |

---

_End of Software Requirements Specification_
