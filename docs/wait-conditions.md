[← TB](../README.md) · [Code](../app/wait-conditions.js) · [Tests](../test/wait-conditions.test.js)

# Waits

**This is a contract for contributors, not a feature.** TB can’t wait for anything yet. Nothing in the app uses this module. It opens, runs and watches nothing, and its tests use a made-up clock, files and jobs.

A task may have to wait for a time, a file or a job. The module records what it waits for and says when it may go on. One rule decides the rest. A wait starts one continuation at most. The claim is saved before anything runs. A claim found again after a restart is an unknown outcome. Only the person or a report from that same run can close it, and it is never run again.

## Use it

Every function is pure. You pass in the time in milliseconds and the IDs. Keep the state that a call returns and drop the one you had. Only one caller may own the list.

| Call                              | Returns                                                                                                                |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `create()`                        | An empty state                                                                                                         |
| `apply(state, event)`             | `{ ok: true, state }`, or `{ ok: false, reason, state }` with the same state object you passed                         |
| `recover(state, now)`             | What to do about every wait                                                                                            |
| `nextLook(state, now)`            | When to send the next `tick`, or `null`                                                                                |
| `watching(state)`                 | The files and job IDs to listen for                                                                                    |
| `timesFor(date, time, zone)`      | The instants at which clocks in that zone show that time: none, one or two. `null` if the date, time or zone isn’t one |
| `serialize(state)` / `load(text)` | JSON text, or `{ ok, state }`. Always read saved state with `load`                                                     |

## A wait

```js
{
  waitId: "wait-1",       // never reused
  taskId: "task-1",       // the task that goes on
  external: true,         // could going on change something outside TB?
  condition,              // one of the three below
  expiresAt,              // required, up to 366 days ahead
}
```

| Condition       | Fields                                                                           | Rules                                                                            |
| --------------- | -------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| A time          | `{ kind: "time", date: "2027-03-08", time: "09:00", zone: "Asia/Dhaka", fold? }` | One time only, in the future and before `expiresAt`                              |
| A file arriving | `{ kind: "file", path }`                                                         | A full path to one file. Compared exactly, so report it as it was added          |
| A job finishing | `{ kind: "job", jobId }`                                                         | The ID of a job the person already approved. The module can’t check the approval |

The state keeps these fields, when things happened and the claim ID. There is no field for a file’s contents, a command, a screenshot, a secret or a model’s words, and extra fields are refused. A path can still be private, so store the state encrypted.

IDs are up to 64 letters, digits, dots, dashes and underscores. A path is up to 1,024 characters. Relative paths, `..`, network and device paths, Windows device names and alternate streams, control characters and characters that reorder text are refused. A mapped network drive looks like a local one, so check that before watching.

A task has one open wait at a time. A second is refused as `task_already_waiting`, so one task can’t get two continuations. The list holds 50 waits.

## States

| State       | Meaning                                            | Open? |
| ----------- | -------------------------------------------------- | ----- |
| `waiting`   | Nothing has happened yet                           | Yes   |
| `triggered` | It happened. No continuation has started           | Yes   |
| `started`   | Claimed. The continuation may be running           | Yes   |
| `uncertain` | Claimed before a restart. Nobody knows how it went | Yes   |
| `done`      | It ended, well or badly                            | No    |
| `expired`   | Nothing started before `expiresAt`                 | No    |
| `cancelled` | Stopped, or dropped by the person                  | No    |

No state leads back to an earlier one. `expired` and `cancelled` are final, also when their event arrives later.

## Events

Every event has `{ type, by, now }`, where `by` is `"person"` or `"runner"`. The module can’t check who sent it. **Never set `"person"` for a model’s reply, a timer, a file or a synthetic click.**

These look at every wait and return the `triggered` and `expired` IDs. A repeat, or news that no wait was expecting, is refused as `no_change`.

| Event      | Adds                 | What it does                                                              |
| ---------- | -------------------- | ------------------------------------------------------------------------- |
| `tick`     |                      | Triggers due times and expires what has ended                             |
| `arrived`  | `path`               | Triggers the waits for that file                                          |
| `finished` | `jobId`, `succeeded` | Triggers the waits for that job and keeps whether it succeeded            |
| `away`     |                      | Send it when TB couldn’t watch, such as after sleep. What came in is late |
| `ready`    |                      | Ends `away` or a restart, once you’ve reported what you found             |

The others name one wait with `waitId`.

| Event      | By                                       | Adds                                           | From → to                                                  |
| ---------- | ---------------------------------------- | ---------------------------------------------- | ---------------------------------------------------------- |
| `add`      | Either                                   | `taskId`, `external`, `expiresAt`, `condition` | New → `waiting`                                            |
| `approve`  | Person                                   |                                                | `triggered` → `triggered`                                  |
| `claim`    | Either                                   | `claimId`                                      | `triggered` → `started`                                    |
| `complete` | Either                                   | `claimId`                                      | `started`, `uncertain` → `done`                            |
| `settle`   | Person                                   | `outcome`                                      | `uncertain` → `done` for `done`, `cancelled` for `dropped` |
| `cancel`   | Either, but only the person once claimed |                                                | Any open state → `cancelled`                               |
| `forget`   | Either                                   |                                                | Removes an ended wait                                      |

Any other pair is refused. `TRANSITIONS` in the module holds the same table.

Events that happened before a wait was added aren’t remembered. After `add`, look once whether the file is already there or the job already ended.

## Claim, save, run

1. Apply `claim`.
2. Save with `serialize` and a flushed, atomic write such as [`saveFile`](../app/save-file.js). If saving fails, drop the new state and don’t run.
3. Run the continuation once. Never retry it.
4. Apply `complete` and save.

A crash between steps 2 and 4 comes back from `load` as `uncertain`, even if nothing ran. That is the price of never running twice. Stopping a run is the caller’s job. `cancel` only records it.

## When TB asks first

A trigger is **late** when:

- a time is handled more than a minute after it was due, for instance after sleep
- it wasn’t claimed within a minute
- it happened, or was found, after a restart or `away` and before `ready`
- TB restarted, or was away, before anything claimed it

If the wait is `external` and late, `claim` is refused as `needs_person` until an `approve`. The answer is good for one minute and doesn’t survive a restart or `away`. A clock that has jumped, either way, counts as more than a minute. Set `external: false` only when the continuation can’t change anything outside TB. Such a wait goes on without a question.

An answer here only says “still go on”. It doesn’t approve any action. The continuation still goes through TB’s usual approvals.

## After a restart

1. `load` the saved text. A `started` wait becomes `uncertain`. Claims are refused as `not_ready`.
2. Check the files and jobs from `watching`, and report them with `arrived` and `finished`.
3. Apply `ready` and save.
4. Show the person what `recover` returns. It has `{ waitId, taskId, state, late, action, reason }` for every wait.

| Found                                                      | `action`  | `reason`                                             |
| ---------------------------------------------------------- | --------- | ---------------------------------------------------- |
| Became due, or was never claimed, and could have an effect | `ask`     | `became_due_late`                                    |
| Triggered, free to go on                                   | `claim`   | `ready`                                              |
| Triggered, before `ready`                                  | `nothing` | `not_ready`                                          |
| `uncertain`                                                | `ask`     | `outcome_unknown`                                    |
| Ended before TB could act on it                            | `nothing` | `expired_unseen`                                     |
| The rest                                                   | `nothing` | `waiting`, `running`, `done`, `expired`, `cancelled` |

## Time

- **A time is one instant.** It’s worked out from the date, time and zone when the wait is added, and saved with them. The computer’s own zone is never read. After a flight, 09:00 in Dhaka is still 09:00 in Dhaka. A later change to a country’s time rules doesn’t move it either.
- **Clocks jump forward.** A time that doesn’t exist that day is refused as `no_such_time`. The person picks another.
- **Clocks go back.** A time that happens twice is refused as `repeated_time` until `fold` says `"earlier"` or `"later"`. It triggers once.
- **The clock is set back.** A wait that has triggered stays triggered. One that hasn’t waits for its instant again.
- **The clock is set forward, or the computer sleeps.** A due time triggers late. Past `expiresAt` the wait expires for good, even if the clock was wrong.
- A file or job report has no time of its own. Without a restart or `away`, TB takes it to be new.

## While nothing happens

Nothing needs polling and no model is needed. Set one timer for `nextLook`, send `tick` when it fires and set it again. Let `watching` drive file and job listeners. Call the planner only after a `claim` is saved.

A timer can’t wait longer than about 24 days, and it doesn’t see the clock being changed. Cap it, and send `away` then `ready` after sleep.

## Saved state

`load` refuses the whole text, and never repairs it, if it isn’t JSON, is over 256 KB, has another version, has an unknown or missing field, or holds parts that can’t be true together. `serialize` throws rather than write such a state.

It finds broken data. It can’t detect an edit that is consistent, or an older file put back. An older file could bring back a wait that had already run, so keep one file and replace it atomically.

## Not covered

- Storage, encryption, timers, file watchers, job reports, IPC and the caller lock.
- Anything the person sees. `PRODUCT.md`, `SECURITY.md` and the designs need to change with it.
- Repeating schedules, waiting for one of several things, and folders or name patterns.
- “09:00 wherever I am”.
