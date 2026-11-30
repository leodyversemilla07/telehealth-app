# Formal review briefs

Four formal reviews must be completed before this app handles real patient
data. They are **human reviews**: legal interpretation, regulatory judgment
and assistive-technology testing are outside what the code can settle. This
folder holds the briefing material so each reviewer starts from verified
evidence instead of from scratch.

| Brief                                                  | Reviewer            | Scope                                                                 |
| ------------------------------------------------------ | ------------------- | --------------------------------------------------------------------- |
| [PRIVACY-REVIEW.md](./PRIVACY-REVIEW.md)               | Legal / privacy     | Consent, data minimisation, retention, access to sensitive data       |
| [REGULATORY-REVIEW.md](./REGULATORY-REVIEW.md)         | Compliance/legal    | Philippine telehealth practice rules, PRC licensing, clinical records |
| [DATA-RESIDENCY-REVIEW.md](./DATA-RESIDENCY-REVIEW.md) | Ops + legal         | Where patient data physically lives, including subprocessors          |
| [ACCESSIBILITY-REVIEW.md](./ACCESSIBILITY-REVIEW.md)   | Product/engineering | WCAG 2.2 AA conformance of the patient- and doctor-facing screens     |

## How to use a brief

Each brief has the same shape:

1. **Scope** — what is and is not in the review.
2. **Verified controls** — controls already confirmed in the code, with
   file references. These are not findings; they are the baseline so the
   reviewer does not re-derive them. They still need confirming against
   the deployed environment.
3. **Findings from the code review** — issues surfaced while preparing the
   brief. Each has a severity and a suggested fix. The reviewer decides
   whether it is a blocker.
4. **Open questions** — decisions only the reviewer can make.
5. **Deliverable** — what to file, and where.

## Finding status

The briefs were written against the pre-migration code and refreshed on
2026-11-30. Each finding now carries a **Status** line saying whether it
still holds, has partly been addressed, or was fixed in code since the
brief was written; a finding without a status line was re-checked and
still holds. The status lines are the code's state, not the reviewer's
decision — the reviewer still signs off on each one.

## Rules for the reviewers

- **Verify against the deployed environment, not only the repository.**
  Every "verified control" below is a source-code fact. Configuration,
  infrastructure and the live data set can differ.
- **Do not treat the code-level controls as a substitute for the review.**
  They are a baseline. Section 2 of
  [`docs/PRODUCTION-READINESS.md`](../PRODUCTION-READINESS.md) says the same
  thing.
- **Record findings with the file or setting that produced them**, so they
  can be reproduced.
- **A finding without a recommendation is half a finding.** State the risk
  and the fix.

## Tracking

The status of each review is tracked in
[`docs/PRODUCTION-READINESS.md`](../PRODUCTION-READINESS.md) Section 1. Move
the rows to the team's issue tracker when the work starts — the checked-in
table is only a placeholder.
