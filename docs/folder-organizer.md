# Organize a folder reversibly (TB-25)

`app/folder-organizer.js` proposes renames for a folder the caller already has
permission to read, and applies only the renames a person approved. It is a
pure, dependency-free module using Node built-ins only.

## What it does

- `plan(entries, { rule, insensitive })` returns the proposed operations, the
  collisions, the duplicates, the blocked names and a manifest. It never
  writes. An entry is `{ name, size, mtime, fingerprint, locked }`.
- `approve(planned, chosen)` keeps only the exact `from` and `to` pairs the
  person chose, so a re-planned or unapproved change is never applied.
- `createMover(root, { locked })` is the only code here that touches a disk. It
  is confined to one folder and refuses any name that is not a single file
  name inside it.
- `apply(operations, { move, journal, limit, shouldStop })` moves one file at a
  time, records each move in a journal, keeps going after a refusal, and stops
  early on `limit` or `shouldStop`. Passing the journal of an earlier run
  resumes it.
- `undo(journal, { move, read })` walks the journal backwards and puts back
  only the files whose content is still exactly what was moved.

Rules are `extension` (lower-case stem and extension), `lowercase`, `date`
(`YYYY-MM-DD` from the modification date) and `prefix` (`tb-`).

## Safety rules

- **Never overwrite.** A destination that already exists is refused with
  `EExists` and both files are left untouched, unless the destination is the
  same file under another spelling, which happens on a folder that ignores
  case. `plan` never proposes two moves onto one name, and never proposes a
  move onto a name another file already holds.
- **Reversible.** Every journal record keeps the fingerprint of the file as it
  was moved. `undo` restores a file only while the content still matches; a
  file edited since the move is reported as skipped with `EChanged` and left
  where it is, and a file deleted since the move is reported with `EMissing`.
- **Resumable.** `apply` skips operations already recorded as moved in the
  journal it was given, so an interrupted run can be continued with the same
  journal.
- **Confined.** The mover refuses `..`, separators, absolute names and anything
  that resolves outside its folder with `EOutsideFolder`. It reads the source,
  writes the destination with an exclusive create, checks the content it wrote
  and only then removes the source; a content mismatch mid-move is rolled back
  with `EChangedDuringMove`.
- **Blocked names.** Reserved device names (`con`, `LPT1` and the rest) are
  reported as blocked and never planned.

## What it deliberately does not do

- No app wiring. This is the plan, approval, apply, resume and undo contract
  for the desktop owner to review before integration.
- No screen reading, no desktop input, no clipboard, no network and no
  provider call.
- No deletion. A move removes a source only after the destination holds
  identical content; nothing is ever deleted without a copy in place.
- No undo record on disk. The journal stays in the caller's process unless the
  caller chooses to store it.

## Fixtures and tests

`test/fixtures/folder-organizer/folders.json` holds fictional names: Unicode
names (Bangla, Japanese, Greek, accented Latin, an emoji, padded spaces), a
folder of collisions, and reserved device names. Each entry states by hand
whether it should be planned, refused as a collision, blocked or left
unchanged. Those expectations come from the rule above, not from the module.

`test/folder-organizer.test.js` adds the acceptance fixture: one hundred files
built from ten stems, with ten collisions and a locked file. It plans, applies,
stops after forty moves, resumes from the journal, and undoes everything.
It also covers undo of an edited file, undo of a deleted file, a destination
that already exists, names outside the folder, a stopped run and every refusal.

Every test works in a disposable folder created with `mkdtempSync` and removed
afterwards. No real user folder and no part of the repository is ever a target.

```sh
node --test test/folder-organizer.test.js
```

## Deferred

- **Real OS file locks.** The locked file in the test is declared through the
  mover's `locked` set, which stands in for an operating-system lock. A real
  lock surfaces as `EBUSY`, `EPERM` or `EACCES` and is refused the same way
  with `ELocked`, but that path is not exercised locally.
- **Real folder selection and the review screen.** Choosing a folder and
  showing the proposed result are desktop work. They were not attempted on a
  personal machine and need the owner's review of this contract first.
