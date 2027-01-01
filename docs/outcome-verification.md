# Outcome Verification Contract (TB-15)

`app/outcome-verify.js` implements pure, read-only outcome verification for
three write families:

- **Saved drafts** (`verifySavedDraft`) — reopens the draft and compares its
  SHA-256 fingerprint (and optional `draftId` / `expectedRevision`) against the
  expected content.
- **Submitted records** (`verifySubmittedRecord`) — reads durable records and
  matches by `idempotencyKey`, or by newly created IDs (`!beforeIds.has(id)`)
  plus payload fingerprint.
- **Exported files** (`verifyExportedFile`) — stats, reopens, checks minimum
  byte size, confirms stability across polls while a file is growing, compares
  expected content/SHA-256, and optionally runs a `validateFormat` callback.

## Core Rules

1. **Surface signals are never proof.** Toasts, button visibility changes,
   timers, model claims, and visual diffs (`SURFACE_SIGNALS`) are ignored as
   verification evidence. A claiming toast without durable confirmation produces
   `status: "uncertain"`, `reason: "false_success_toast"`, `falseToast: true`.
2. **Never auto-retry writes.** `canAutoRetry()` always returns `false`. Every
   outcome returns `autoRetry: false` and `retryAllowed: false`.
   `executeVerifiedWrite({ write, verify })` calls `write()` at most once even
   when `write()` throws or verification returns `uncertain`, `duplicate`, or
   `failed`.
3. **Deterministic evidence shape.** `fingerprint(data)` returns
   `{ sha256, bytes }` matching the TB-37B research state record format (draft
   PR #23).
4. **Honest status values.** Only four statuses are emitted: `verified`,
   `uncertain`, `duplicate`, and `failed`. Delayed confirmations are supported
   via bounded read-only polling (`DEFAULT_POLL_INTERVALS_MS = [150, 350, 700]`)
   with `AbortSignal` support.

## Alignment & Integration Status

- **TB-06 (draft PRs #17 / #35):** Outcome checks are strictly read-only,
  idempotency-key aware, and never trigger automatic retries.
- **TB-37B (draft PR #23):** `fingerprint(data)` returns `{ sha256, bytes }` so
  verified file and draft evidence can attach directly to research state.
- **Not wired into `app/main.js` yet.** Wiring into the main process, IPC, and
  approval/checkpoint persistence is reserved for Role C (shared integrator).

## Tests

- Independent synthetic fixtures: `test/fixtures/outcome-fixtures.js` (zero
  provider calls, zero desktop input, zero imports from `app/outcome-verify.js`).
- Unit and temp-dir filesystem tests: `test/outcome-verify.test.js`.
