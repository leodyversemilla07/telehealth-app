# Data residency review brief

**Reviewer:** operations + legal
**Status:** ⬜ Not started (brief refreshed 2026-11-30)
**Blocks launch:** yes

The app stores patient data in a PostgreSQL database and an object store,
and it sends some of it to external service providers. This review decides
**where patient data physically lives**, which of those providers receive
it, and whether the arrangement is lawful.

---

## 1. Scope

**In scope**

- The physical location of every store that holds patient data.
- The region of every managed service the app depends on.
- Every third party that receives patient data, what it receives, and
  whether a processing agreement is in place.
- Whether any transfer takes patient data outside the Philippines.
- Encryption in transit and at rest, and who holds the keys.
- Backup and disaster-recovery locations.
- Operational access: who can reach the data, from where, and under what
  logging.

**Out of scope**

- The legality of the processing itself (see
  [PRIVACY-REVIEW.md](./PRIVACY-REVIEW.md)).
- Clinical and licensing rules (see
  [REGULATORY-REVIEW.md](./REGULATORY-REVIEW.md)).

---

## 2. Verified controls

Confirmed by reading the code on 2026-11-23. The reviewer confirms these in
the deployed environment — several of them are configuration, and the
configuration is what matters here.

| Control                                                          | Evidence                                                                                                                                                                                                              |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Database is operator-chosen                                      | `DATABASE_URL` (`apps/api/src/config/env.validation.ts:8`); TLS is auto-enabled for non-localhost hosts or `sslmode=require`, and `DATABASE_SSL_CA` supplies a PEM CA for managed certs (`packages/db/src/client.ts`) |
| Object store is operator-chosen                                  | `AWS_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` (`apps/api/src/config/env.validation.ts:77-79`); local disk is the default (`apps/api/src/storage/local.storage.ts`)                                       |
| Files are private by default                                     | Files are served only through the authenticated `GET /api/documents/:id/file` stream (`apps/api/src/documents/documents.controller.ts:94`); the static mount is dev-only and gated                                    |
| Identifiers stripped before the AI call                          | `stripPII` (`apps/api/src/common/utils/sanitize.ts:39`) redacts emails, labelled names, addresses and Philippine mobile numbers before the request to the model provider                                              |
| Uploads are validated server-side                                | MIME allowlist, magic-byte check, 10 MB cap (`apps/api/src/documents/documents.service.ts`)                                                                                                                           |
| Cross-origin requests are restricted                             | CORS allowlist from `CORS_ORIGIN` (`packages/auth/src/server.ts`); `trust proxy` is set to exactly one hop (`apps/api/src/create-app.ts`)                                                                             |
| Data at rest in the database is not encrypted by the application | There is no application-level encryption of clinical fields; encryption at rest depends entirely on the managed database and disk provider. **See finding D-3.**                                                      |

---

## 3. Findings from the code review

Surfaced while preparing this brief. Each needs a reviewer decision.
Re-checked against the current code on 2026-11-30: a **Status** line states
what changed since the brief was written, and a finding without one still
holds.

### D-1 — Health data is sent to an external model provider in another jurisdiction

**Status: 🟡 Mitigated in code, still needs a decision (2026-12-01)** — the
finding still holds for the current deployment, but the app is no longer
tied to one provider. The AI layer is now model-provider agnostic
(SRS F-DISCOVERY-06/07): the provider, endpoint, model and fallback chain
are configuration, and the app can be pointed at a self-hosted or
in-region model without a code change.

What that buys the reviewer:

- **The provider is a decision, not a dependency.** `AI_PROVIDER` selects
  `openai-compatible` (NVIDIA NIM, OpenAI, Azure OpenAI, OpenRouter, Groq,
  DeepSeek, Mistral, vLLM, Ollama, LiteLLM, …) or `anthropic`; a
  self-hosted endpoint is one base URL away.
- **The region can be enforced.** `AI_ALLOWED_REGIONS` makes the
  deployment refuse to start when the provider processes data outside the
  allowed countries; a self-hosted endpoint declares its own country with
  `AI_PROVIDER_RESIDENCY`.
- **The contract can be checked.** `AI_REQUIRE_PHI_ELIGIBLE=true` refuses
  to start unless the provider can sign an agreement covering health data.
  Public evidence of who can (as of late 2026): OpenAI API, Anthropic API,
  and the cloud platforms' HIPAA-eligible services (Bedrock, Vertex AI,
  Azure OpenAI is partial/sales-gated). NVIDIA's hosted NIM is not among
  the offerings with published BAA evidence.
- **Minimisation is centralised.** Direct identifiers are stripped in the
  provider layer, so every current and future call site benefits.

What did **not** change: the symptoms themselves are still health data, and
the current deployment still sends them to a foreign endpoint. Only the
patient's explicit `data_sharing` consent covers that transfer, and the
consent does not name a provider or a jurisdiction.

**Severity: high** · `apps/api/src/ai/` (was `apps/api/src/recommendations/`)

```ts
// before — the provider was hard-coded into the feature
const NIM_BASE_URL = "https://integrate.api.nvidia.com/v1"

// after — the provider is configuration; the feature asks for JSON and
// validates it itself
const provider = await this.llm.completeJson({
  system: SYMPTOM_CHECKER_PROMPT,
  user: `Patient symptoms: ${symptoms}`,
  schema: symptomResponseSchema,
})
```

A patient's free-text symptoms are sent to the configured model provider.
`stripPII` removes **identifiers** — names, emails, addresses, phone
numbers — but the symptoms themselves remain. Symptoms are health data.
The provider's own terms and region decide where they land, and the
repository references no data-processing agreement.

The request only happens for a patient who granted the account-wide
`data_sharing` consent, so the transfer is opt-in — but the consent covers
optional AI processing in general, not a specific cross-border transfer to
a specific provider.

**Open for the reviewer:** is a cross-border transfer of symptom data
acceptable, and on what legal basis and contractual terms? The code now
offers three ways to answer "no": point `AI_BASE_URL` at an in-region or
self-hosted model, set `AI_ALLOWED_REGIONS` so the deployment refuses to
start with a foreign provider, or turn the AI features off entirely
(`AI_PROVIDER=none`) and keep the rest of the app.

### D-2 — Every other processor also receives patient data

**Severity: high** · `apps/api/src/config/env.validation.ts`

| Provider                      | Env vars                                               | What it receives                                                                                                        |
| ----------------------------- | ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| **Resend** (email)            | `RESEND_API_KEY`, `EMAIL_FROM`                         | Patient name, the other party's name, and the appointment time (`apps/api/src/common/services/email.service.ts:72-101`) |
| **LiveKit Cloud** (video)     | `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` | Live media for the consultation — the most sensitive data in the system                                                 |
| **NVIDIA NIM** (AI)           | `NIM_API_KEY`                                          | Stripped symptoms (see D-1)                                                                                             |
| **Amazon S3** (files)         | `AWS_REGION` + credentials                             | Medical documents, avatars                                                                                              |
| **PostgreSQL** (records)      | `DATABASE_URL`                                         | Everything                                                                                                              |
| **Redis** (cache, rate limit) | `REDIS_URL`                                            | Session and rate-limit state; verify whether any patient data is cached                                                 |
| **Google / Apple** (OAuth)    | `GOOGLE_CLIENT_ID`, `APPLE_CLIENT_ID`                  | Identity claims from the provider                                                                                       |
| **Web push**                  | `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`                | Push subscription endpoints — browser push services are third parties                                                   |
| **Email domain**              | `EMAIL_FROM`                                           | The sending domain's DNS and reputation                                                                                 |

None of these has a region pinned in the code except `AWS_REGION`, and
`LIVEKIT_URL` is free-form. A deployment could point LiveKit at any
region in the world without the code or the configuration review noticing.

**Suggested fix:** pin the regions in the deployment configuration, record
them in the runbook, and put a processing agreement in place for each
provider that touches patient data.

### D-3 — No application-level encryption for clinical data

**Severity: high** · whole application

Clinical records, prescriptions, symptoms, chat messages and document
metadata are stored in plaintext columns. There is no envelope encryption,
no field-level encryption, and no key-management code anywhere in the
repository.

This is a common and defensible choice — encryption at rest is the
infrastructure provider's job — but it means **the entire protection
rests on the database and bucket configuration**, and a reviewer cannot
verify it from the code at all. It also means a database backup or a
read replica is a complete copy of the patient data set, unencrypted by
anything the app controls.

**Suggested fix:** confirm that encryption at rest is enabled and enforced
at the provider, that backups inherit it, and that the keys are managed
outside the application's access path.

### D-4 — The API's own logs may contain patient data

**Severity: medium** · `apps/api/src/create-app.ts` (logging interceptor)

The request logger records the method, path and status of each request.
Paths contain identifiers — `/api/users/me/security-alerts`,
`/api/documents/:id/file`, `/api/chat/conversation/:userId` — and the
web's error paths include exception messages. There is no log-redaction
layer and no documented policy for what may be logged.

**Suggested fix:** define a logging policy, confirm that the deployed log
sink has its own retention and access controls, and decide where the logs
physically live — which is itself a residency question.

### D-5 — The backup location is not controlled by the application

**Severity: for confirmation** · infrastructure, not code

Managed PostgreSQL and S3 both replicate and back up automatically, and
the replication region is a provider-side setting. The code has no way to
constrain it, and the review brief cannot see it.

**Open for the reviewer:** where do the backups live, who can restore
them, and is a restore drill performed?

### D-6 — The database is not logically partitioned by tenant or jurisdiction

**Severity: low** · `packages/db/src/prisma/contract.prisma`

All patients, doctors and records share one database with no tenant or
jurisdiction partitioning. If a second jurisdiction with different
residency rules is ever served, the data cannot be separated without a
migration.

**Suggested fix:** acceptable for a single-jurisdiction launch. Record it
as a constraint on any future expansion.

---

## 4. Open questions

Only the reviewer can answer these.

1. **Which jurisdiction's rules govern the operator**, and does the
   operator intend to serve patients outside the Philippines?
2. **Is a cross-border transfer of symptom data to NVIDIA acceptable?** If
   yes, under what agreement and safeguards? If no, the AI feature ships
   disabled.
3. **In which regions will the database, the object store, LiveKit and
   Redis run?** Pin each one.
4. **Is there a processing agreement with each provider in the D-2 table?**
   Which are missing?
5. **Is encryption at rest enabled and enforced**, and are the keys held
   outside the application's access path?
6. **Where do application logs live, who can read them, and how long are
   they kept?**
7. **Where do backups live, and has a restore been rehearsed?**
8. **What is the incident-response and breach-notification process, and
   who is notified when a processor is compromised?** See
   [PRIVACY-REVIEW.md](./PRIVACY-REVIEW.md) for the patient-facing side.

---

## 5. Deliverable

File a review memo in this folder as `DATA-RESIDENCY-REVIEW-FINDINGS.md`,
containing:

- A decision on each finding D-1 … D-6: **accepted**, **fix before
  launch**, or **not applicable**, with the reasoning.
- The confirmed region and provider for every store in the D-2 table.
- The list of processing agreements in place, and the gaps.
- The log and backup locations, with their retention periods.
- A sign-off line: name, role, date.

Update the status row in
[`docs/PRODUCTION-READINESS.md`](../PRODUCTION-READINESS.md) Section 1 when
the memo is filed.
