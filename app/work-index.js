// TB-30. Find past work without recording everything.
//
// Everything here is local and dependency free. The caller decides what may be
// kept and hands over finished entries; nothing in this module reads a screen,
// listens to audio, watches keystrokes, opens a network socket, calls a
// provider or sends desktop input.
//
// What is kept is deliberately small. An entry holds a task title, an output,
// a date, a path, a fingerprint and, only when a person approved it, a short
// summary. Any field named after raw screen history, audio or keystrokes is
// refused, and any field that is not on the stored list is dropped and
// reported, so a caller can never widen the record by passing more.
//
// Searching is offline and exact: a query is split into words, every word must
// appear as a whole word in one of the searchable fields, and results are
// ordered by weight, then by date, then by id. That makes the order something a
// person can predict and a test can write down by hand.
//
// Files move and disappear. `reconcile()` takes the list of files that exist
// now and marks each entry as present, moved or missing, so a moved artifact is
// still found under its new path and a deleted one is still found and clearly
// labelled instead of silently vanishing.
//
// Recording is opt-in per call and per project: an excluded project is refused
// at the door, removed from the index when it is excluded, and dropped again if
// it ever turns up in a stored file.

const fs = require("node:fs");
const path = require("node:path");

const VERSION = 1;

const LIMITS = {
  id: 64,
  project: 64,
  run: 64,
  title: 200,
  output: 4000,
  summary: 1000,
  path: 260,
  fingerprint: 128,
  query: 200,
  tokens: 12,
  limit: 50,
  entries: 5000,
};

// The only fields an entry keeps, and the weight of each one in a search.
const SEARCHABLE = [
  ["title", 4],
  ["summary", 2],
  ["project", 2],
  ["output", 1],
  ["path", 1],
  ["date", 1],
];

const STORED = [
  "id",
  "project",
  "run",
  "kind",
  "title",
  "output",
  "summary",
  "date",
  "path",
  "fingerprint",
  "state",
  "previousPaths",
];

// Fields a caller might pass that are never kept, whatever their content.
const DENIED = new Set([
  "screen",
  "screens",
  "screenshot",
  "screenshots",
  "frames",
  "audio",
  "recording",
  "transcript",
  "keystrokes",
  "keys",
  "clipboard",
  "history",
]);

// What an entry may be. Anything else is refused outright.
const KINDS = new Set(["task", "artifact"]);

const KNOWN = new Set([...STORED, "approved"]);

function fail(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

const isPlainObject = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);

function text(value, max, { allowEmpty = true } = {}) {
  if (typeof value !== "string") return null;
  const cut = value.length > max ? value.slice(0, max) : value;
  if (!allowEmpty && !cut.trim()) return null;
  return cut;
}

// `2026-03-02` only, and only a real calendar day. Nothing is guessed.
function normalizeDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value ?? "").trim());
  if (!match) return null;
  const [year, month, day] = match.slice(1).map(Number);
  const at = Date.UTC(year, month - 1, day);
  const back = new Date(at);
  if (
    back.getUTCFullYear() !== year ||
    back.getUTCMonth() !== month - 1 ||
    back.getUTCDate() !== day
  )
    return null;
  return `${match[1]}-${match[2]}-${match[3]}`;
}

const toDay = (date) => {
  const [year, month, day] = date.split("-").map(Number);
  return Date.UTC(year, month - 1, day);
};

// Moves a `YYYY-MM-DD` day by whole days, in UTC, so no time zone shifts it.
function shiftDate(date, days) {
  const day = normalizeDate(date);
  if (!day) return null;
  const moved = new Date(toDay(day) + days * 86400000);
  const pad = (number) => String(number).padStart(2, "0");
  return `${moved.getUTCFullYear()}-${pad(moved.getUTCMonth() + 1)}-${pad(moved.getUTCDate())}`;
}

// Whole words, lower case. A query word matches a field word exactly, so
// "report" does not silently find "reported".
const words = (value) =>
  String(value ?? "")
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu) ?? [];

function createIndex() {
  return { version: VERSION, entries: [], excluded: [] };
}

// --- recording --------------------------------------------------------------

// Keeps one finished piece of work. Nothing is kept unless the caller passes
// `optedIn: true`, and a summary is kept only with `approved: true`.
function record(index, entry, { optedIn = false, approved = false } = {}) {
  if (!optedIn)
    throw fail("ENotOptedIn", "Nothing is indexed unless the person opted in.");
  if (!isPlainObject(entry)) throw fail("EBadEntry", "An entry is an object.");
  if (
    !isPlainObject(index) ||
    !Array.isArray(index.entries) ||
    !Array.isArray(index.excluded)
  )
    throw fail("EBadIndex", "This is not a work index.");

  const project = text(entry.project, LIMITS.project, { allowEmpty: false });
  const id = text(entry.id, LIMITS.id, { allowEmpty: false });
  const title = text(entry.title, LIMITS.title, { allowEmpty: false });
  const date = normalizeDate(entry.date);
  if (!project || !id || !title || !date)
    throw fail(
      "EBadEntry",
      "An entry needs a project, an id, a title and a date.",
    );
  if (index.excluded.includes(project))
    throw fail("EExcluded", `${project} is excluded from the index.`);
  if (index.entries.some((kept) => kept.id === id))
    throw fail("EDuplicate", `${id} is already in the index.`);
  if (index.entries.length >= LIMITS.entries)
    throw fail("EFull", "The index is full. Prune or forget before recording.");

  const kind = entry.kind === undefined ? "task" : String(entry.kind);
  if (!KINDS.has(kind))
    throw fail("ENotIndexed", `A ${kind} is never indexed.`);

  const refused = [];
  const dropped = [];
  for (const key of Object.keys(entry)) {
    if (DENIED.has(key.toLowerCase())) refused.push(key);
    else if (!KNOWN.has(key)) dropped.push(key);
  }

  const stored = {
    id,
    project,
    run: text(entry.run, LIMITS.run, { allowEmpty: false }) ?? id,
    kind,
    title,
    output: text(entry.output, LIMITS.output) ?? "",
    date,
    path: text(entry.path, LIMITS.path) ?? "",
    fingerprint: text(entry.fingerprint, LIMITS.fingerprint) ?? "",
    state: "present",
    previousPaths: [],
  };
  if (entry.summary !== undefined) {
    if (approved) stored.summary = text(entry.summary, LIMITS.summary) ?? "";
    else dropped.push("summary");
  }

  return {
    index: { ...index, entries: [...index.entries, stored] },
    entry: stored,
    refused,
    dropped,
  };
}

// --- searching --------------------------------------------------------------

function score(entry, token) {
  let total = 0;
  for (const [field, weight] of SEARCHABLE) {
    const value = entry[field];
    if (typeof value !== "string") continue;
    if (words(value).includes(token)) total += weight;
  }
  return total;
}

const shown = (entry, weight) => ({
  id: entry.id,
  project: entry.project,
  run: entry.run,
  kind: entry.kind,
  title: entry.title,
  summary: entry.summary ?? null,
  date: entry.date,
  path: entry.path,
  state: entry.state,
  score: weight,
});

// Every word of the query has to be found, and results come back heaviest
// first, then newest, then by id, so the order never depends on insertion.
function search(index, query, options = {}) {
  if (!isPlainObject(index) || !Array.isArray(index.entries))
    throw fail("EBadIndex", "This is not a work index.");
  const { project, limit = 10, includeMissing = true } = options;
  const tokens = words(text(query, LIMITS.query) ?? "").slice(0, LIMITS.tokens);
  if (tokens.length === 0) return [];

  const wanted = project === undefined ? null : String(project).toLowerCase();
  const found = [];
  for (const entry of index.entries) {
    if (index.excluded.includes(entry.project)) continue;
    if (wanted !== null && entry.project.toLowerCase() !== wanted) continue;
    if (!includeMissing && entry.state === "missing") continue;
    let total = 0;
    let matched = true;
    for (const token of tokens) {
      const weight = score(entry, token);
      if (weight === 0) {
        matched = false;
        break;
      }
      total += weight;
    }
    if (matched) found.push(shown(entry, total));
  }

  found.sort(
    (a, b) =>
      b.score - a.score ||
      (a.date < b.date ? 1 : a.date > b.date ? -1 : 0) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  return found.slice(0, Math.max(0, Math.min(limit, LIMITS.limit)));
}

// --- comparing runs ---------------------------------------------------------

const lines = (value) =>
  String(value ?? "")
    .split(/\r?\n/)
    .filter((line) => line.length > 0);

// Line difference of two outputs. Very large outputs fall back to a plain
// added/removed comparison so a comparison never takes unbounded time.
function diffLines(before, after) {
  const a = lines(before);
  const b = lines(after);
  if (a.length * b.length > 250000) {
    const left = new Set(a);
    const right = new Set(b);
    return {
      added: b.filter((line) => !left.has(line)),
      removed: a.filter((line) => !right.has(line)),
    };
  }
  const table = Array.from({ length: a.length + 1 }, () =>
    new Array(b.length + 1).fill(0),
  );
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      table[i][j] =
        a[i] === b[j]
          ? table[i + 1][j + 1] + 1
          : Math.max(table[i + 1][j], table[i][j + 1]);

  const added = [];
  const removed = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
    } else if (table[i + 1][j] >= table[i][j + 1]) {
      removed.push(a[i++]);
    } else {
      added.push(b[j++]);
    }
  }
  while (i < a.length) removed.push(a[i++]);
  while (j < b.length) added.push(b[j++]);
  return { added, removed };
}

// Every run of one project and title, oldest first.
function runsOf(index, { project, title } = {}) {
  const wantedProject = String(project ?? "").toLowerCase();
  const wantedTitle = String(title ?? "").toLowerCase();
  return index.entries
    .filter(
      (entry) =>
        !index.excluded.includes(entry.project) &&
        entry.project.toLowerCase() === wantedProject &&
        entry.title.toLowerCase() === wantedTitle,
    )
    .sort(
      (a, b) =>
        (a.date < b.date ? -1 : a.date > b.date ? 1 : 0) ||
        (a.run < b.run ? -1 : a.run > b.run ? 1 : 0) ||
        (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );
}

function compare(previous, current) {
  const { added, removed } = diffLines(previous.output, current.output);
  return {
    previous: { ...previous },
    current: { ...current },
    added,
    removed,
    titleChanged: previous.title !== current.title,
    summaryChanged: (previous.summary ?? "") !== (current.summary ?? ""),
    pathChanged: previous.path !== current.path,
    reason: null,
  };
}

// "What changed since last run": the run before `id`, or before the newest run
// of that project and title when no id is given.
function whatChanged(index, { project, title, id } = {}) {
  const runs = runsOf(index, { project, title });
  const at =
    id === undefined ? runs.length - 1 : runs.findIndex((r) => r.id === id);
  if (at <= 0)
    return {
      previous: null,
      current: runs[at] ?? null,
      added: [],
      removed: [],
      titleChanged: false,
      summaryChanged: false,
      pathChanged: false,
      reason: at === -1 ? "no such run" : "no earlier run",
    };
  return compare(runs[at - 1], runs[at]);
}

// "Open yesterday's comparison": the newest run of `today` against the newest
// run of the day before, for one project and title.
function yesterdayComparison(index, { project, title, today } = {}) {
  const day = normalizeDate(today);
  if (!day) throw fail("EBadDate", "Give today as YYYY-MM-DD.");
  const before = shiftDate(day, -1);
  const runs = runsOf(index, { project, title });
  const current = runs.filter((run) => run.date === day).at(-1) ?? null;
  const previous = runs.filter((run) => run.date === before).at(-1) ?? null;
  if (!current || !previous)
    return {
      previous,
      current,
      added: [],
      removed: [],
      titleChanged: false,
      summaryChanged: false,
      pathChanged: false,
      reason: !current ? "no run today" : "no run yesterday",
    };
  return { ...compare(previous, current), yesterday: before, today: day };
}

// --- moved files and deletion ----------------------------------------------

// `present` is the list of files that exist right now, as
// `{ path, fingerprint }`. An entry whose fingerprint is found somewhere else
// is marked moved and follows its file; one that is not found at all is marked
// missing and keeps the path it had, so search can still show it.
function reconcile(index, present) {
  if (!isPlainObject(index) || !Array.isArray(index.entries))
    throw fail("EBadIndex", "This is not a work index.");
  const seen = new Map();
  for (const item of Array.isArray(present) ? present : []) {
    if (!isPlainObject(item)) continue;
    const fingerprint = text(item.fingerprint, LIMITS.fingerprint, {
      allowEmpty: false,
    });
    const at = text(item.path, LIMITS.path, { allowEmpty: false });
    if (!fingerprint || !at) continue;
    if (!seen.has(fingerprint)) seen.set(fingerprint, at);
  }

  const moved = [];
  const missing = [];
  const here = [];
  const entries = index.entries.map((entry) => {
    if (!entry.fingerprint) {
      here.push(entry.id);
      return entry;
    }
    const at = seen.get(entry.fingerprint);
    if (at === undefined) {
      missing.push(entry.id);
      return { ...entry, state: "missing" };
    }
    if (at === entry.path) {
      here.push(entry.id);
      // A file that was moved earlier stays labelled as moved, so the person
      // can still see that it does not live where it was first recorded.
      return {
        ...entry,
        state: entry.previousPaths.length > 0 ? "moved" : "present",
      };
    }
    moved.push(entry.id);
    return {
      ...entry,
      state: "moved",
      path: at,
      previousPaths: [...entry.previousPaths, entry.path],
    };
  });
  return { index: { ...index, entries }, moved, missing, present: here };
}

// --- retention and deletion -------------------------------------------------

// Removes one entry. Nothing else in the index changes.
function forget(index, id) {
  const kept = index.entries.filter((entry) => entry.id !== id);
  const removed = index.entries.length - kept.length;
  return { index: { ...index, entries: kept }, removed };
}

// Removes every entry of one project and refuses it from now on.
function exclude(index, project) {
  const name = text(project, LIMITS.project, { allowEmpty: false });
  if (!name) throw fail("EBadProject", "Name the project to exclude.");
  const kept = index.entries.filter((entry) => entry.project !== name);
  const removed = index.entries
    .filter((entry) => entry.project === name)
    .map((entry) => entry.id);
  const excluded = index.excluded.includes(name)
    ? index.excluded
    : [...index.excluded, name];
  return { index: { ...index, entries: kept, excluded }, removed };
}

// Drops every entry older than `before`, which is the retention limit the
// owner sets. `before` itself is kept.
function prune(index, { before } = {}) {
  const day = normalizeDate(before);
  if (!day) throw fail("EBadDate", "Give the retention limit as YYYY-MM-DD.");
  const kept = index.entries.filter((entry) => entry.date >= day);
  const removed = index.entries
    .filter((entry) => entry.date < day)
    .map((entry) => entry.id);
  return { index: { ...index, entries: kept }, removed };
}

// --- storing ----------------------------------------------------------------

const toJSON = (index) => JSON.stringify(index);

function revive(entry, excluded) {
  if (!isPlainObject(entry)) return null;
  const id = text(entry.id, LIMITS.id, { allowEmpty: false });
  const project = text(entry.project, LIMITS.project, { allowEmpty: false });
  const title = text(entry.title, LIMITS.title, { allowEmpty: false });
  const date = normalizeDate(entry.date);
  if (!id || !project || !title || !date) return null;
  if (excluded.includes(project)) return null;
  const kind = entry.kind === undefined ? "task" : String(entry.kind);
  if (!KINDS.has(kind)) return null;
  const kept = {
    id,
    project,
    run: text(entry.run, LIMITS.run, { allowEmpty: false }) ?? id,
    kind,
    title,
    output: text(entry.output, LIMITS.output) ?? "",
    date,
    path: text(entry.path, LIMITS.path) ?? "",
    fingerprint: text(entry.fingerprint, LIMITS.fingerprint) ?? "",
    state: ["present", "moved", "missing"].includes(entry.state)
      ? entry.state
      : "present",
    previousPaths: Array.isArray(entry.previousPaths)
      ? entry.previousPaths
          .map((old) => text(old, LIMITS.path, { allowEmpty: false }))
          .filter(Boolean)
      : [],
  };
  if (typeof entry.summary === "string")
    kept.summary = text(entry.summary, LIMITS.summary) ?? "";
  return kept;
}

const bounded = (value, max) => text(value, max, { allowEmpty: false });

// Reads a stored index. A file of another version is refused rather than
// guessed at, and an entry that no longer passes the rules is reported and
// left out, so an old or edited file can never widen what is kept.
function fromJSON(source) {
  let parsed;
  try {
    parsed = JSON.parse(String(source ?? ""));
  } catch {
    throw fail("EBadFile", "This is not a stored work index.");
  }
  if (!isPlainObject(parsed) || parsed.version !== VERSION)
    throw fail("EVersion", "This is not a work index of this version.");
  const excluded = (Array.isArray(parsed.excluded) ? parsed.excluded : [])
    .map((name) => bounded(name, LIMITS.project))
    .filter(Boolean);
  const dropped = [];
  const entries = [];
  const seen = new Set();
  for (const entry of Array.isArray(parsed.entries) ? parsed.entries : []) {
    const kept = revive(entry, excluded);
    if (!kept || seen.has(kept.id)) {
      dropped.push(isPlainObject(entry) ? String(entry.id ?? "") : "");
      continue;
    }
    seen.add(kept.id);
    entries.push(kept);
  }
  return { index: { version: VERSION, entries, excluded }, dropped };
}

// Writes the index next to itself and swaps it in, so a failed write never
// leaves half a file. Nothing outside the given file is touched.
function saveIndex(file, index) {
  const temporary = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, toJSON(index), "utf8");
  fs.renameSync(temporary, file);
}

function loadIndex(file) {
  return fromJSON(fs.readFileSync(file, "utf8"));
}

module.exports = {
  DENIED,
  KINDS,
  LIMITS,
  SEARCHABLE,
  STORED,
  VERSION,
  createIndex,
  diffLines,
  exclude,
  forget,
  fromJSON,
  loadIndex,
  normalizeDate,
  prune,
  reconcile,
  record,
  runsOf,
  saveIndex,
  search,
  shiftDate,
  toJSON,
  whatChanged,
  yesterdayComparison,
};
