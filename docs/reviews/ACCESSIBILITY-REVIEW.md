# Accessibility review brief (WCAG 2.2 AA)

**Reviewer:** product / engineering
**Status:** ⬜ Not started (brief refreshed 2026-11-30)
**Blocks launch:** yes

The app is used by patients who are unwell, by doctors working between
consultations, and by administrators reviewing large tables for long
periods. Some of those users will use assistive technology or need the
interface to work without a mouse. The app's own README states that a
WCAG 2.2 AA review is required before production use with real patient
data.

This review decides whether the patient-facing and doctor-facing screens
conform to WCAG 2.2 Level AA, and produces the remediation plan.

---

## 1. Scope

**In scope**

- All screens reachable by a patient, a doctor and an administrator.
- Level A and Level AA success criteria of WCAG 2.2.
- Keyboard operability, focus visibility and focus management.
- Names, roles and values for every interactive element.
- Form labelling and error identification.
- Status messages and dynamic content.
- Colour contrast in both themes.
- Motion, and the response to user preferences.
- Zoom and reflow at 400 % (WCAG 1.4.10).
- Screen-reader testing with at least one desktop and one mobile
  combination.

**Out of scope**

- The admin area's internal data density (it is staff tooling), except
  where it uses shared components.
- The PDF/document viewer inside the medical documents component.
- Content quality — clinical wording is a
  [regulatory review](./REGULATORY-REVIEW.md) matter.

---

## 2. Verified controls

Confirmed by reading the code on 2026-11-23 and re-checked on 2026-11-30.
These are the baseline; the reviewer confirms them by testing.

| Control                               | Evidence                                                                                                                                                                                                                                                                   |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Document language declared            | `<html lang="en">` (`apps/web/app/layout.tsx:81`)                                                                                                                                                                                                                          |
| Visible focus ring                    | The button base includes `focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50` (`packages/ui/src/components/button.tsx`), and the same pattern is applied across the UI package                                                                      |
| Dark theme is a first-class mode      | `next-themes` with a `.dark` variant (`packages/ui/src/styles/globals.css`); the theme toggle is in the sidebar                                                                                                                                                            |
| Dialogs come from UI SDK              | `packages/ui/src/components/{dialog,alert-dialog,sheet}.tsx` — focus trapping, restoration and `aria-modal` come from the primitive                                                                                                                                        |
| Form fields use a field primitive     | `packages/ui/src/components/field.tsx` — `FieldLabel` / `FieldDescription` / `FieldError` are associated with the control by `htmlFor` (`apps/web/components/sign-in-form.tsx:358`)                                                                                        |
| Decorative icons are hidden           | The icon set marks icons `aria-hidden` where they are decorative (e.g. `apps/web/components/password-input.tsx:41`)                                                                                                                                                        |
| Admin pagination is keyboard-operable | The pagination widget renders real `<button>` elements with a `disabled` attribute at the ends of the range (`packages/ui/src/components/pagination.tsx`, fixed 2026-11-23)                                                                                                |
| Admin search fields are labelled      | Each admin search input has a visually hidden `<label>` (`apps/web/app/admin/users/page.tsx`, `.../doctors/page.tsx`, `.../audit-logs/page.tsx`)                                                                                                                           |
| Result counts are announced           | The pagination summary is a polite live region (`aria-live="polite"`) so the new total is announced when a server-driven result set changes                                                                                                                                |
| Skip link and main landmark           | The root layout renders a visually hidden "Skip to main content" link (`apps/web/components/skip-to-content.tsx`); every layout and public page renders its content in `<main id="main-content">` (fixed 2026-11-30)                                                       |
| Every form input has a name           | An audit of every `<Input>` in `apps/web` finds no unnamed field: each carries a `<label htmlFor>`, `FieldLabel` or `aria-label` (fixed 2026-11-30)                                                                                                                        |
| Reduced motion is honoured            | `packages/ui/src/styles/globals.css` overrides animations, transitions and scroll behaviour under `prefers-reduced-motion: reduce` (fixed 2026-11-30)                                                                                                                      |
| Automated check in CI                 | The web suite runs axe-core over the sign-in, sign-up, admin users, admin doctors, admin audit logs, admin reports, doctor patients and patient chat screens (`apps/web/test/a11y.test.tsx`, `apps/web/vitest.a11y.config.mts`) — it fails the build on any A/AA violation |

---

## 3. Findings from the code review

Surfaced while preparing this brief. Each needs a reviewer decision —
these are static findings, and the reviewer confirms them with a keyboard
and a screen reader. Re-checked against the current code on 2026-11-30: a
**Status** line states what changed since the brief was written, and a
finding without one still holds.

### A-1 — The password visibility toggle cannot be reached by keyboard

**Status: ✅ Fixed (2026-11-30, `38dfea1`)** — the `tabIndex={-1}` is gone and
the toggle is covered by `apps/web/test/password-input.test.tsx`. The reviewer
confirms the behaviour with a keyboard and a screen reader.

**Severity: high (Level A)** · `apps/web/components/password-input.tsx`

```tsx
// before
<button type="button" tabIndex={-1} … aria-label={visible ? "Hide password" : "Show password"}>

// after
<button type="button" … aria-label={visible ? "Hide password" : "Show password"}>
```

`tabIndex={-1}` removes the button from the tab order. A keyboard-only user
cannot reach the control at all, so the password field can never be
revealed without a mouse. `aria-label` on an unreachable control provides
no access. WCAG 2.1.1 Keyboard (Level A) and 4.1.2 Name, Role, Value
(Level A).

It was also the only `tabIndex={-1}` in the web app, so it was an isolated
mistake rather than a pattern.

**Suggested fix:** remove `tabIndex={-1}`. The button is already inside
the field and `type="button"`, so it will not submit the form.

### A-2 — No skip-to-content link

**Status: ✅ Fixed (2026-11-30, `d96a9ff`)** — the root layout renders the
skip link and every layout and public page has a `main` landmark for it to
target. The reviewer confirms that focus lands on the content and that the
link is visible when focused.

**Severity: high (Level A)** · `apps/web/app/layout.tsx`

There was no mechanism to bypass the repeated navigation (sidebar, header,
breadcrumbs) and jump to the main content. A keyboard user had to tab
through the entire navigation on every page. WCAG 2.4.1 Bypass Blocks
(Level A).

**Suggested fix:** add a visually hidden "Skip to main content" link that
becomes visible on focus, and give the `<main>` element an `id` to target.

### A-3 — Form inputs without a programmatic label

**Status: ✅ Fixed (2026-11-30, `158d791`)** — the fields listed below now
carry an `aria-label`, as do the three sign-up name inputs that the original
audit counted as labelled only because a group label sat above them. An
audit of every `<Input>` in `apps/web` now finds no unnamed field.

**Severity: high (Level AA / Level A)** · see the table below

An audit of every `<Input>` in `apps/web` found 60 inputs, of which **49
are correctly associated** with a `<label htmlFor>`, `FieldLabel` or an
`aria-label`. The rest were not:

| File                                                  | Input                                                             |
| ----------------------------------------------------- | ----------------------------------------------------------------- |
| `apps/web/components/chat-page.tsx`                   | The message composer and the conversation/contact search          |
| `apps/web/components/settings/two-factor-content.tsx` | Password to confirm disabling 2FA; current password; 6-digit code |
| `apps/web/app/doctor/schedule/page.tsx`               | Two `type="time"` inputs (schedule start and end) — now labelled  |
| `apps/web/app/doctor/patients/page.tsx`               | Patient search                                                    |
| `apps/web/app/doctors/page.tsx`                       | Doctor search                                                     |
| `apps/web/app/page.tsx`                               | Homepage doctor search                                            |
| `apps/web/components/password-input.tsx`              | The password field itself (labelled by its callers' `htmlFor`)    |
| `apps/web/components/sign-up-form.tsx`                | First, middle and last name (group label was not associated)      |

A placeholder is not a label: it disappears when the field has content and
is not reliably announced. WCAG 3.3.2 Labels or Instructions (Level AA)
and 4.1.2 Name, Role, Value (Level A).

**Suggested fix:** give each one a `FieldLabel` with an `htmlFor`, or an
`aria-label` where a visible label would be noise.

### A-4 — No response to `prefers-reduced-motion`

**Status: ✅ Fixed (2026-11-30, `1e3e2ac`)** — a global override in the UI
stylesheet stops animations and transitions and shows the scroll-reveal
sections in their end state. The reviewer confirms with the OS preference
enabled.

**Severity: medium (Level A, if anything auto-animates)** · whole app

There was no `prefers-reduced-motion` handling anywhere in `apps/web` or
`packages/ui`, while the UI layer imports `tw-animate-css` and uses Base
UI's animated primitives (dialogs, popovers, toasts, accordions). A user
with vestibular sensitivity had no way to suppress the motion. WCAG 2.3.3
Animation from Interactions is Level AAA, but WCAG 2.2.2 Pause, Stop,
Hide (Level A) applies to anything that moves for more than five seconds —
the reviewer must determine whether anything does.

**Suggested fix:** add a global reduced-motion rule and verify it against
the animation-heavy surfaces (toasts, dialogs, the consultation room).

### A-5 — Colour contrast has not been measured

**Status: ✅ Fixed (2026-11-30, before this refresh)** — the light palette
was rebuilt to WCAG AA and the token pairs are now measured in CI
(`apps/web/test/design-tokens-contrast.test.ts`). The reviewer confirms the
measured ratios and the dark theme.

**Severity: medium (Level AA)** · `packages/ui/src/styles/globals.css`

The theme defines `--muted-foreground`, `--border` and `--input` as CSS
custom properties, and the admin pages lean on `text-muted-foreground` and
`text-xs` for their metadata (counts, pagination summary, table
timestamps). No contrast measurement has been performed for either theme.

WCAG 1.4.3 Contrast (Minimum) (Level AA) requires 4.5:1 for text below
18 pt and 3:1 for large text; 1.4.11 Non-text Contrast (Level AA) adds
3:1 for focus indicators, form control borders and meaningful graphics.

**Suggested fix:** measure the token pairs with a contrast tool and adjust
the tokens, rather than adjusting individual call sites.

### A-6 — Small metadata text in the admin tables

**Severity: low (Level AA)** · `apps/web/components/admin/users/user-table.tsx` and the admin pages

Metadata is rendered at `text-xs` (12 px) in several places. WCAG does not
set a minimum font size, but 12 px at the default zoom is difficult to
read for the users most likely to need larger text, and it is a risk
against 1.4.4 Resize Text. The reviewer should check the pages at 200 %
zoom before deciding this is acceptable.

### A-7 — The consultation room has no keyboard-operable controls

**Severity: for confirmation** · `apps/web/components/consultation-room.tsx`

The consultation room is built on `livekit-client` and
`@livekit/components-react`. The LiveKit control bar is a third-party
component whose keyboard support is not verified here, and the
app's own overlay (the waiting indicator) must remain a child of
`LiveKitRoom` for the video to work — which constrains how focus can be
managed around it.

**Suggested fix:** the reviewer tests the room with a keyboard and a
screen reader, including mute, camera, screen-share and leave.

### A-8 — No automated accessibility check in CI

**Status: ✅ Fixed (2026-11-30, before this refresh)** — axe-core runs over
the auth, admin, doctor and patient screens as part of the web test suite
(`apps/web/test/a11y.test.tsx`, `apps/web/vitest.a11y.config.mts`) and fails the
build on any Level A/AA violation. The reviewer decides whether the covered
screens are enough.

**Severity: medium** · `apps/web/package.json`

There was no axe-core or equivalent in the toolchain. The web test suite
covered behaviour, not accessibility. A regression like the pagination
`<a>`-without-`href` defect (fixed 2026-11-23) would not have been caught
by any existing check.

**Suggested fix:** add `@axe-core/playwright` to the Playwright suite and
run it over the patient, doctor and admin screens, failing the build on
violations.

---

## 4. Open questions

Only the reviewer can answer these.

1. **Which conformance level is required in practice?** WCAG 2.2 AA is
   the stated target. Confirm whether the procurement or regulatory
   context requires AA, AAA, or the equivalent of the local
   accessibility regulation (for example, the Philippine ICT accessibility
   guidelines, or a hospital's own policy).
2. **Which assistive technologies must be supported?** The brief assumes
   at least one desktop and one mobile screen reader.
3. **Are there workflows that must be completable without a mouse?** The
   live consultation and the chat composer are the obvious candidates.
4. **Is there a house style for error presentation**, and does it meet
   3.3.1 Error Identification and 3.3.3 Error Suggestion?
5. **Is a 400 % zoom / 320 CSS-pixel reflow acceptable on the admin
   tables?** Wide tables are the usual failure point.
6. **What is the target for automated coverage**, and is a manual audit
   of every screen required before launch?

---

## 5. Deliverable

File a review memo in this folder as `ACCESSIBILITY-REVIEW-FINDINGS.md`,
containing:

- A decision on each finding A-1 … A-8: **accepted**, **fix before
  launch**, or **not applicable**, with the reasoning.
- The results of the manual test matrix: screen reader, browser, and the
  pages tested.
- The measured contrast ratios for the theme tokens, light and dark.
- The remediation plan, with an owner per item.
- A conformance statement, with any known exceptions listed.
- A sign-off line: name, role, date.

Update the status row in
[`docs/PRODUCTION-READINESS.md`](../PRODUCTION-READINESS.md) Section 1 when
the memo is filed.
