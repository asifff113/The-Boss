[← TB](../README.md) · [Code](../app/research-state.js) · [Tests](../test/research-state.test.js)

# Research project state

**This is a contract for contributors, not a feature.** TB can’t run a research brief yet. Nothing in the app uses this module, and its tests only simulate services. It is for the people who build the plan review (TB-37C), the report files (TB-37D) and the runner (TB-37E).

One rule decides the rest. Once TB may have sent a prompt, only a receipt, the sent message itself or the person can say what happened. Until then TB may look and may ask. It never sends that prompt again.

## Use it

Every function is pure. You pass in the time and the IDs. Keep the state that a call returns and drop the one you had. Only one runner may own a project.

| Call | Returns |
| --- | --- |
| `create({ projectId, at, rows, maxUnresolved? })` | `{ ok, state }` or `{ ok: false, reason, where }`. Each row is `{ rowId, order, content }` |
| `apply(state, event)` | `{ ok: true, state }`, or `{ ok: false, reason, state }` with the same state object you passed |
| `applyAll(state, events)` | The same, for all the events or none. A refusal also has `index` |
| `recover(state)` | What to do next for every row revision |
| `serialize(state)` / `load(text)` | JSON text, or a checked state. Always read saved state with `load` |
| `fingerprint(text)` | `{ sha256, bytes }` of the exact UTF-8 text. Everyone uses this one |

## Identifiers

| ID | Rule |
| --- | --- |
| `projectId` | One run of one brief. The 37A fixture calls it `planId` |
| `rowId` | One line of the plan, such as `row-5`. It never changes and is never reused |
| `revision` | 1, 2, 3… within a row. Its content never changes, approved or not. A correction adds a revision and keeps the old one with its results |
| `attemptId` | One try at sending one revision. Unique in the project. Pass it to the service as the idempotency key if it takes one |

IDs, `ref` and `identifier` are up to 64 letters, digits, dots, dashes and underscores, and start with a letter or digit. They are never paths.

A revision’s `content` has exactly these fields:

```js
{
  kind: "service",            // or "bot"
  label: "Gemini",            // what the person sees
  identifier: "gemini",       // the exact destination
  account: null,              // a label for the account, never a secret
  thread: null,               // null starts a new chat
  promptId: "prompt-common",
  prompt: { ref, sha256, bytes }, // never the text
  mode: "Deep Research",      // or "Search" or "Chat"
  sourcePages: [2, 3],
  dependsOn: [],              // row IDs that come earlier in the plan
}
```

The prompt text is stored elsewhere under `ref`. Text that is too long is refused. Nothing is cut.

Keep drafts in the plan editor. Create the project when the person can approve it, so that what they saw is revision 1.

## States

Each row revision has one state.

| State | Meaning | Sent? |
| --- | --- | --- |
| `planned` | Waiting for the person’s approval | No |
| `approved` | May be sent once it’s this row’s turn | No |
| `intent_recorded` | TB is about to send. In a saved file it means “may have been sent” | Not yet |
| `uncertain` | Dispatch began and nothing has confirmed it. Every send passes through here | Unknown |
| `submitted` | A receipt, the message or the person confirmed it | Yes |
| `collected` | The complete answer is saved | Yes |
| `verified` | Mode, brief and file are checked too | Yes |
| `blocked` | Needs the person. `resume` holds where it goes back to | As before |
| `skipped` | The person left it out before it was sent | No |
| `cancelled` | The person stopped it, or a correction replaced it before it was sent | See `effect` |

## Events

Every event has `{ type, projectId, by, at }`, where `by` is `"person"` or `"runner"` and `at` is in milliseconds. Row events add `rowId` and `revision`. Attempt events also add `attemptId`. **By** says who may send it. The module can’t check who really did, so never set `"person"` for a model’s reply, a timer or a synthetic click.

| Event | By | Adds | From → to |
| --- | --- | --- | --- |
| `approve` | Person | | `planned` → `approved` |
| `revise` | Person | `content` | Adds a `planned` revision. The old one becomes `cancelled` if it wasn’t sent, otherwise it stays as it is and carries on |
| `skip` | Person | `reason?` | `planned`, `approved`, `intent_recorded`, `blocked` before sending → `skipped` |
| `cancel` | Person | `reason?` | Any state except `verified`, `skipped`, `cancelled` → `cancelled` |
| `block` | Either | `reason` | `planned`, `approved`, `submitted`, `collected` → `blocked` |
| `unblock` | Person | `block` | `blocked` → where it was |
| `intend` | Either | `attemptId` | `approved` → `intent_recorded` |
| `dispatch` | Either | `attemptId`, `promptSha256` | `intent_recorded` → `uncertain` |
| `withdraw` | Either | `attemptId` | `intent_recorded` → `approved`. Only when `dispatch` was not accepted |
| `confirm` | Either | `attemptId`, `proof: { kind, id }` | `uncertain` → `submitted`. Elsewhere it’s kept with its attempt |
| `check` | Either | `attemptId`, `result` | `uncertain` stays. `not_found` or `unavailable` lets TB ask. `failed` is refused and settles nothing |
| `settle` | Person | `attemptId`, `outcome` | `uncertain` → `submitted` for `sent`. For `not_sent`, → `approved`, or `cancelled` if it was corrected meanwhile. Needs a finished `check` |
| `observe` | Either | `attemptId`, `kind`, `value`, `file?` | `submitted`, `collected` stay |
| `accept` | Person | `attemptId`, `kind`, `finding` | `submitted`, `collected` stay |
| `collect` | Either | `attemptId`, `result: { ref, sha256, bytes }` | `submitted` → `collected` |
| `verify` | Either | `attemptId` | `collected` → `verified` |
| `pause` | Either | No row | Stops new sends and adds 1 to `state.pauses`. Reading and local work go on |
| `resume` | Person | No row. `pause` | Allows new sends again |

To stop a project, apply `pause`, then `cancel` to each unfinished revision. Any other pair is refused. `TRANSITIONS` in the module holds the same table.

- **An answer names what the person saw.** Three answers can come up more than once, so each carries a number from the saved state:

  | Event | Field | Read it from | Goes up when |
  | --- | --- | --- | --- |
  | `resume` | `pause` | `state.pauses` | The project is paused, even if it already was |
  | `unblock` | `block` | `blocks` of the revision | The revision is blocked |
  | `accept` | `finding` | `evidence[kind].finding` | `observe` finds something other than last time |

  Take the number when you show the question and keep it with the button. Never fill it in from the newest state when the event arrives. An answer to an earlier one is refused as `stale_pause`, `stale_block` or `stale_finding`. `at` is never compared, so this also holds after a reload and when two events have the same time.
- **No answer from the person is taken twice.** A repeated `resume` or `accept` is refused as `duplicate`, and a repeated `unblock` as `not_allowed`. The other answers fit only once for the revision or attempt they name.
- **Seeing the same thing again is not a new finding.** It keeps its number and what was accepted. If something else was seen in between, it’s new and the person is asked again.
- **A blocked revision can’t be blocked again.** The first reason stays until the person answers it. If the new reason still holds after that, block it again.
- **Pause is never refused as old or repeated.** Each one counts, also while the project is paused, so a Resume made before it no longer fits. A Pause that arrives late can only stop TB. The person then has to resume again.
- **Proof** is a `providerReceipt` or a `messageIdentity`. The ID must belong to that one message or job, not to the thread. If it’s over 256 characters, use its hash. A model’s claim, elapsed time and a visible change are refused as `not_proof`.
- **One proof confirms one attempt.** The same kind and ID can’t appear twice for one `identifier` and `account`, in any row, revision or attempt. It’s refused as `proof_in_use`, by `apply` for a new proof and by `load` and `serialize` for a saved one. Another account or destination may use the same ID.
- **Late events** go to the revision and attempt they name, never to a newer one. A repeat is refused as `duplicate`. A different receipt or answer for the same attempt is a conflict, and the first stays.
- **A receipt after “not sent”** puts the row back to `submitted` if the next send hasn’t started. If it has, both stay on record.
- **“Not sent” lets TB send again** under the same approval. Say so where the person answers.

## Evidence

| Kind | `value` | Who can accept it otherwise |
| --- | --- | --- |
| Requested mode | In `content.mode`. It’s never copied to the observed mode | |
| `observedMode` | The mode that was seen, or `null` if it couldn’t be seen | Person, with its `finding` |
| `responseComplete` | `true` or `false`. Required for `collect` | Nobody |
| `briefSatisfied` | `true` or `false` | Person, with its `finding` |
| `fileVerified` | `true` with `file: { ref, sha256, bytes }`, or `false` | Nobody |

`verify` needs all four. Accepting a different mode keeps what was seen, so a report can still say so. A failed file is exported again from the saved answer. That never sends anything.

## Dependencies and order

- An input must exist and come earlier in the plan. Missing inputs, repeats and cycles are refused.
- A row waits until its inputs are verified. The attempt records which input revisions it used.
- When an input is corrected, everything approved or produced from it, directly or through another row, becomes `stale`. Stale rows aren’t sent and old outputs are kept. Revise and approve the row to run it again.
- Rows are sent in plan order, and one project has one unresolved submission at a time. That lasts until the answer is verified, the row is cancelled or the person says it wasn’t sent. `maxUnresolved` can raise this to 8, but a corrected row always waits for its own earlier send.

## After a restart

`load` turns a saved `intent_recorded` into `uncertain` and forgets earlier checks. Then `recover` returns `{ rowId, revision, attemptId, action, reason, effect }` for every revision. `effect` is `not_sent`, `unknown` or `confirmed`. Show it for cancelled rows too, because the service may still be working.

| Found | `action` | `reason` |
| --- | --- | --- |
| `planned` | `ask` | `needs_approval` |
| `approved`, its turn | `send` | `ready` |
| `approved`, not its turn | `nothing` | `paused`, `waiting_for_result`, `waiting_for_earlier_row`, `waiting_for_input` |
| `approved`, can’t go on | `ask` | `stale_input`, `input_unavailable`, `too_many_attempts` |
| `intent_recorded` or `uncertain` | `reconcile` | `outcome_unknown` |
| `uncertain` after a finished check | `ask` | `outcome_unknown` |
| `submitted` | `collect` | `answer_pending` |
| `collected` | `collect` | `saved_answer_unverified`. Work from the saved answer |
| `collected`, with a wrong mode or missing parts | `ask` | `mode_not_confirmed`, `brief_not_satisfied` |
| `blocked` | `ask` | `blocked` |
| `verified`, `skipped`, `cancelled` | `nothing` | `finished` or `stale_output` |

`reconcile` and `collect` only read or work locally. The runner can use the same answers while it runs.

### State saved by an earlier draft

`state.version` is now 2. Version 1, the first draft of this contract, had no `pauses`, `blocks` or `finding`, and let one saved proof confirm two attempts. `load` refuses it as `unknown_version` and changes nothing. There is no conversion, because the app has never saved a research project.

`blocks` and `finding` were added to version 2 while it was still in review. A file made by the draft without them is refused as `invalid_field`. It’s never read as if nothing had been blocked or seen.

Events made for version 1 don’t carry over either. A `resume`, `unblock` or `accept` without its number is refused as `invalid_event`.

## Save before you send

1. Check the account, bot, thread and mode. Read the prompt text and fingerprint it.
2. Apply `intend`. Save with `serialize` and a flushed, atomic write such as [`saveFile`](../app/save-file.js). If saving fails, apply `withdraw` and stop.
3. Apply `dispatch` to the newest state, with no wait between it and the send. If it’s refused, don’t send. Apply `withdraw` if the row is still `intent_recorded`.
4. Send once. Never retry.
5. Apply `confirm` when there is proof, and save. If there isn’t, leave the row `uncertain` and follow `recover`.

Save every answer from the person before acting on it. Save the answer’s text before `collect` and the report before `observe` with `fileVerified`. If a save fails after the send, keep the new state in memory and try the save again. Losing it is safe, because the saved intent comes back as unknown.

## Who needs what

- **37C** builds `content`, fingerprints the exact prompts and calls `create`. It shows `missing_input`, `cycle` and the other reasons next to the row in `where`. For a correction, send the skips and revisions with `applyAll`, show what changed, then send `approve`.
- **37D** reads the saved answer, checks it against `result`, writes the file and reports `fileVerified`. It never needs to send.
- **37E** owns the runner lock, the clock, the IDs, saving and the steps above.

## Not covered

- Storing the state, prompts, answers and files, and encrypting them. The loader finds broken or impossible state. It can’t detect an edit that is consistent, or an older file put back.
- Whether the number in an answer is the one the person really saw. Only the caller knows that.
- The order of the runner’s own events. An old `observe` that is applied late replaces a newer one. The runner must apply what it finds in the order it found it, and drop what belongs to an earlier look.
- Reading PDFs, output formats, changing the order of rows, and adding or removing rows after `create`.
- Progress shown to the person, adapters, costs, time limits and remote cancelling.
- The fixture’s `planRevision`, which counts reviews of the whole plan. Compare ledgers by row and row revision.
- State larger than 4 MB, 40 rows, 200 revisions or 4 attempts per revision is refused.
