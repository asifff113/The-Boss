# Search past work without recording everything (TB-30)

`app/work-index.js` keeps a small, opt-in local record of finished work and
searches it offline. It is a pure, dependency-free module using Node built-ins
only.

## What it does

- `record(index, entry, { optedIn, approved })` keeps one finished piece of
  work. Nothing is kept unless `optedIn` is `true`. It returns the new index,
  the entry as kept, the fields it refused by name and the fields it dropped.
- `search(index, query, { project, limit, includeMissing })` returns matches
  for an offline query. Every word of the query has to be a whole word of one
  of the searchable fields; results are ordered by weight, then by date
  (newest first), then by id, so the order never depends on insertion.
- `whatChanged(index, { project, title, id })` compares a run with the run
  before it and returns the added lines, the removed lines and whether the
  title, summary or path changed.
- `yesterdayComparison(index, { project, title, today })` takes the newest run
  of `today` and the newest run of the day before, and reports which side is
  missing rather than guessing when there is none.
- `reconcile(index, present)` takes the files that exist now as
  `{ path, fingerprint }` and marks each entry `present`, `moved` or `missing`.
  A moved artifact follows its file and keeps the path it had; a deleted one
  keeps the path it had and is labelled instead of disappearing.
- `forget(index, id)`, `exclude(index, project)` and
  `prune(index, { before })` are the deletion and retention rules.
- `toJSON` / `fromJSON` / `saveIndex` / `loadIndex` store and read the index.

## What is kept

Only the fields in `STORED`: `id`, `project`, `run`, `kind`, `title`,
`output`, `summary`, `date`, `path`, `fingerprint`, `state` and
`previousPaths`. A summary is kept only when `approved` is `true`. Every other
field is dropped and reported by name.

Any field named after raw screen history, audio or keystrokes is refused
outright, whatever its content: `screen`, `screens`, `screenshot`,
`screenshots`, `frames`, `audio`, `recording`, `transcript`, `keystrokes`,
`keys`, `clipboard` and `history`. An entry kind other than `task` or
`artifact` is refused as well.

Search weights are `title` 4, `summary` 2, `project` 2, `output` 1, `path` 1 and
`date` 1. A word only matches a whole word, so `report` does not find
`reported`.

## Rules

- **Opt-in.** Nothing is recorded without `optedIn: true`, and a summary is
  recorded only with `approved: true`.
- **An excluded project never appears.** `exclude()` removes every entry of the
  project, refuses later records for it with `EExcluded`, hides it from every
  search, and `fromJSON` drops any entry of it that turns up in a stored file.
- **Moved files are followed, deleted ones are labelled.** A missing artifact
  keeps its last known path so search can still show where it was, and
  `includeMissing: false` leaves it out of the results.
- **Deletion is explicit and total.** `forget` removes one entry,
  `exclude` removes one project, `prune` removes everything older than the
  retention limit the owner sets and keeps the limit day itself.
- **Bounded.** Strings are cut to the limits in `LIMITS` and the index refuses
  new entries with `EFull` at `LIMITS.entries`.
- **Nothing is guessed.** A date is `YYYY-MM-DD` and a real calendar day; an
  entry without a project, id, title or date is refused with `EBadEntry`; a
  stored file of another version is refused with `EVersion`.

## What it deliberately does not do

- No app wiring. This is the record, search, comparison, retention and
  deletion contract for the desktop owner to review before integration.
- No screen reading, no audio, no keystrokes, no clipboard, no desktop input,
  no network and no provider call.
- No directory walking. The caller supplies the list of files that exist now,
  so the module never decides on its own what to look at.
- No re-indexing of a deleted file. A missing artifact is reported, never
  re-created or searched for on disk.

## Fixtures and tests

`test/fixtures/work-index/expected.json` holds the hand-written expected search
order, scores, comparison and retention results. They were written from the
five fictional entries in `test/work-index.test.js` and from the documented
weights, never produced by the code under test.

`test/work-index.test.js` covers the acceptance test: the right artifact among
similarly named items, a moved file, a deleted file, and an excluded project
that never appears in search. It also covers the refusal of raw screen, audio
and keystroke fields, opt-in and approval, comparison of runs, retention and
deletion, and storing inside a disposable `fs.mkdtempSync` folder that is
removed afterwards.
