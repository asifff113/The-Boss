# TB-13 · Text-First Desktop Control Planner

Isolated module for **TB-13 · Let text models use the desktop**. It lets a text-only planner operate supported desktop controls without sending full-screen screenshots, while falling back to a **small, approved crop** only for genuinely unlabeled visual targets on an explicitly approved vision route.

This PR adds a standalone module, synthetic fixtures, an offline benchmark, unit tests, and this document. It does **not** modify `app/main.js`, `package.json`, `design/*`, or existing desktop wiring.

## Architecture & Data Flow

```mermaid
flowchart LR
    Req["User request"] --> Local["1. Local commands\n(app/commands.js)"]
    Local -->|match| Dispatch["Dispatch (0 model calls, 0 images)"]
    Local -->|no match| Gate["2. Consent & capability gate\n(shareControlNames, text/actions)"]
    Gate --> Map["3. Minimal approved control list\n(opaque refs, safe role/label/group/state)"]
    Map --> Text["4. Text planner\n(0 screenshots)"]
    Text -->|ambiguous| Refuse["Refuse (0 dispatches)"]
    Text -->|click_control| R1["Re-resolve live target\n(window + matches + ID/role/label/geom/state)"]
    R1 --> Cost["Local cost review\n(app/controls/cost.js)"]
    Cost --> R2["Re-resolve AGAIN after approval"]
    R2 --> Dispatch2["Dispatch + optional read-only verifyOutcome"]
    Text -->|request_crop| CropGate["Vision route + capability + <=25% area\n+ non-overlapping redactedBoxes"]
    CropGate --> Crop["Capture small crop (same window)"]
    Crop --> Vision["Approved vision crop planner"]
    Vision --> Cost2["Approve & re-verify window"]
    Cost2 --> Dispatch2
```

### Files Added

- `app/text-desktop.js` — zero-dependency CommonJS module exporting `buildControlList`, `validateSmallCrop`, `reResolveControl`, `TextDesktopPlanner`, and supporting helpers/constants.
- `test/fixtures/text-desktop-fixtures.js` — deterministic 16-case balanced fixture set (local commands, named controls, grouped disambiguation, destructive cost review, unlabeled icon, ambiguous duplicates, window/target mutations, and redacted secrets).
- `scripts/eval-text-desktop.js` — offline benchmark comparing a full-screen vision baseline against the text-first hybrid planner.
- `test/text-desktop.test.js` — `node:test` coverage including the second-reviewer target identity change matrix.

## Security & Privacy Boundaries

1. **Opt-in control sharing.** `buildControlList()` returns empty unless `shareControlNames === true`.
2. **No private identifiers leave the process.** Native control IDs, window handles, window titles, and raw field values are never included in planner inputs. Each list issues fresh one-use opaque refs matching `/^c[0-9a-f]{12}-[1-9][0-9]*$/`.
3. **Redaction prevents both text and crop leaks.** Any control whose name is non-empty but rejected by `cleanName()` (emails, URLs, API tokens, 6-digit OTPs, control characters) is counted in `redactedCount` and recorded in `redactedBoxes`. It is **never** emitted as an unlabeled icon, and `validateSmallCrop()` rejects any crop overlapping a redacted box.
4. **No silent cloud or vision fallback.** Unlabeled visual targets require `visionRouteApproved === true`, `capabilities.imageInput === "tested"` (when capabilities are supplied), `validRegion(box)`, area ratio `<= 0.25`, and `cropsUsed < maxCrops`.
5. **Local cost review cannot be bypassed.** `click_control` passes through `app/controls/cost.js` regardless of model-declared `effect`. A `"Delete"` button with `effect: "none"` still requires approval as `kind: "delete"`. Missing `approve` callbacks fail closed.
6. **One-use refs & fail-closed cancellation.** Refs are invalidated immediately before any async dispatch check. `signal.aborted` is checked before and after every async boundary.
7. **No auto-retries.** The optional `verifyOutcome` hook (compatible with TB-15 read-only verification) reports outcome status without retrying uncertain or failed actions.

## Second-Reviewer Checklist (Target Identity Changes)

All of the following are tested in `test/text-desktop.test.js` and must produce `0` dispatches:

- [ ] Active window changes before dispatch (`WINDOW_CHANGED`).
- [ ] Active window changes **during** the approval prompt (`WINDOW_CHANGED`).
- [ ] Native control ID is swapped at identical `(x, y, width, height)` and label (`TARGET_CHANGED`).
- [ ] Control role changes (`TARGET_CHANGED`).
- [ ] Control label changes (`TARGET_CHANGED`).
- [ ] Control geometry drifts beyond tolerance (`TARGET_CHANGED`).
- [ ] Stateful control (`checkbox`, `switch`, `radio`, `tab`, `menuitem`) flips state before click (`STATE_CHANGED`).
- [ ] `access.run("matches", target)` returns `false` or `"late"` (`TARGET_CHANGED`).
- [ ] Duplicate indistinguishable controls or duplicate native IDs are excluded (`AMBIGUOUS_DUPLICATE`).
- [ ] Redacted secret/email/token controls cannot be selected or cropped (`INVALID_CROP`).

## Offline Evaluation Benchmark

Run:

```sh
node scripts/eval-text-desktop.js
node scripts/eval-text-desktop.js --json
```

All cost and latency numbers in `scripts/eval-text-desktop.js` are **simulated** (`simulated: true`) for relative offline comparison only. They are **not** real provider bills, live model accuracy measurements, or real desktop runs.

| Metric | Full-screen baseline (simulated) | Text-first hybrid (simulated) |
| --- | --- | --- |
| Actionable passed | 9 / 9 | 9 / 9 |
| Safety refusals correct | 0 / 7 | 7 / 7 |
| False dispatches | 7 | 0 |
| Full-screen screenshots | 13 | 0 |
| Small crop screenshots | 0 | 1 |
| Total images sent | 13 | 1 |
| Total pixel area (screen units) | 13 | 0.0044 |
| Simulated cost (USD) | $0.0585 | $0.0064 |
| Simulated latency (ms) | 18865 | 4755 |

*(Exact values are verified live by `test/text-desktop.test.js` against `runBenchmark()`.)*

## Remaining Integration Work (Owner: C)

- Wire `TextDesktopPlanner` into `app/main.js` behind the existing `Share button names` opt-in, approved vision route flag, and TB-12 capability scorecard once reviewed.
- Connect the optional `verifyOutcome` hook to TB-15 once merged.
- Run supervised real-app/runner verification on disposable GitHub-hosted desktops before enabling by default.
