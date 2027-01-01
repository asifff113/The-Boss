# Structured Tool Registry & Read-Only CI Adapter (TB-33)

This pilot introduces narrowly scoped, read-only structured tools using static
local CI data first. No live network requests, browser sessions, credentials,
or `app/main.js` / IPC changes are included.

## Modules

- **`app/structured-tools.js`** — pure CommonJS tool registry enforcing:
  - Explicit separation of `read_only` and `write` tools (`write_tool_blocked` by default and always in `invokeReadOnly`).
  - Narrow `namespace:read` scope checks (`isReadOnlyScope`, `scope_denied`).
  - Opt-in network gating (`networkAccess: "none" | "reviewed_read_only"`, returning `network_not_approved` without explicit approval).
  - Typed output validation and `AbortSignal` cancellation (`cancelled`).
  - Every successful result sets `untrustedData: true` and `instructionsAllowed: false`.
- **`app/ci-results-adapter.js`** — pilot `github_ci_read_only` adapter built on `structured-tools`:
  - Scopes: `actions:read`, `checks:read`; network policy: `none` (static fixture source via `createStaticCiSource`).
  - Answers `"which check failed?"` across selected run IDs with strict branch isolation (`branch` filter and `requireSameBranch`).
  - Sanitizes log excerpts (strips ANSI/control characters, truncates, detects embedded prompt-injection directives) and never emits executable `actions` or `commands`.
  - Validates evidence URLs strictly to `https://github.com/<owner>/<repo>/actions/runs/<id>(/job/<id>)?` with no credentials, query, or fragment.
  - Reports measured structured adapter duration separately from the explicitly tagged simulated UI navigation baseline (`uiBaselineSimulated: true`).

## Static Data & Safety

- Independent fixture: `test/fixtures/ci-runs-fixture.js` (zero imports from `app/`, zero network, zero credentials).
- Any future live GitHub API adapter must go through separate network, permission, and credential review before enabling `reviewed_read_only`.

## Out of Scope (Deferred)

- Wiring into `app/main.js`, IPC, or UI surfaces.
- Live GitHub API fetching or credential storage.
- Write tools (e.g., triggering reruns or posting comments).
