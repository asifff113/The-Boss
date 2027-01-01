# Delegate work to another laptop (TB-34)

`app/task-handoff.js` writes a portable Markdown task package that a person can
copy to another machine, and checks the Markdown result that comes back. It is a
pure, dependency-free module using Node built-ins only.

There is no transport. `createTransport()` throws, and `delegate()` refuses
unless the caller supplies a transport with `send()`. Nothing in the module
opens a socket, starts a process or reaches a second device, and nothing reads
the screen or sends desktop input.

## What it does

- `createPackage({ task, branch, baseSha, goal, context, exclusions, tests, evidence })`
  returns `{ spec, revision, markdown }`. The Markdown carries the goal, the
  branch, the base commit, the accepted context, the exclusions, the tests and
  the evidence that must come back.
- `packageRevision(spec)` is the SHA-256 of the normalized package, printed in
  the Markdown as `Package revision`. An edited package no longer matches its
  own revision.
- `parsePackage(markdown)` and `readPackage(file)` read the Markdown back.
  `createIntake()` refuses a package whose text no longer matches its revision.
- `createIntake(package).offer(result)` records a result and reports what does
  not line up. The result stays **unverified**.
- `createIntake(package).verify(agent)` is the explicit check. It returns
  `verified` only when the report has no problem, and `rejected` otherwise.

## What is checked

| Check | Problem code |
| --- | --- |
| The result answers this task | `wrong-task` |
| The result answers this package revision | `package-revision` |
| The result used this branch | `wrong-branch` |
| The result started from the base commit | `stale-base` |
| No later confirmed result used another commit | `superseded` |
| A path was not edited differently elsewhere | `conflicting-edit` |
| The result changes something | `no-changes` |
| Every declared test ran, and no other | `missing-test`, `unexpected-test` |
| The reported exit code and failures match | `test-mismatch` |
| The evidence the package asked for came back | `missing-evidence` |
| No credential, account or personal path | `credentials` |

Two agents returning results out of order is the case the intake is built for:
an earlier sequence is `superseded` once a later one is confirmed on a
different commit, and two results that touch the same path with different
digests are a `conflicting-edit` whichever of them arrives first.

## Secrets and personal paths

`findSecrets(text)` reports the kinds found — `credential`, `path`, `account` —
without repeating any of the text. A package or result that would carry one is
refused, and the refusal names only the kind. A result with a credential is
reported and never kept, so it cannot be verified later.

## Files

`writePackage(directory, pkg)` writes `<task>-package.md` into a directory the
caller names. Nothing else is written, and no directory is created or removed.
