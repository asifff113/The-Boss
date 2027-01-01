// TB-30. Every project, title, path and date here is fictional. The module
// keeps and searches a small local record of finished work; no test reads a
// screen, listens to audio, watches keystrokes, opens a network socket, calls
// a provider or sends desktop input.
//
// The expected values live in test/fixtures/work-index/expected.json and were
// written by hand from the entries below and from the documented weights
// (title 4, summary 2, project 2, output 1, path 1, date 1), never produced by
// the code under test.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  DENIED,
  LIMITS,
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
} = require("../app/work-index");

const EXPECTED = JSON.parse(
  fs.readFileSync(
    path.join(__dirname, "fixtures", "work-index", "expected.json"),
    "utf8",
  ),
);

// The five entries every case below is built from, in the order they are kept.
// `summary` is only kept when the person approved it.
const ENTRIES = [
  {
    id: "harbor-invoice-1",
    project: "Harbor",
    run: "run-1",
    kind: "task",
    title: "Draft the March invoice",
    output: "Total 1200\nTax 120\nDue 2026-03-31",
    summary:
      "March invoice for the harbor authority, due at the end of the month.",
    date: "2026-03-02",
    path: "harbor/2026-03-02-invoice.txt",
    fingerprint: "sha256:aaa1",
    approved: true,
  },
  {
    id: "harbor-invoice-2",
    project: "Harbor",
    run: "run-2",
    kind: "task",
    title: "Draft the March invoice",
    output: "Total 1200\nTax 150\nDue 2026-04-30",
    summary: "March invoice, second draft.",
    date: "2026-03-03",
    path: "harbor/2026-03-03-invoice.txt",
    fingerprint: "sha256:bbb2",
    approved: false,
  },
  {
    id: "ledger-invoice-1",
    project: "Ledger",
    run: "run-1",
    kind: "artifact",
    title: "Copy the old invoice",
    output: "Archived copy",
    date: "2026-03-02",
    path: "ledger/invoice-old.txt",
    fingerprint: "sha256:ccc3",
    approved: false,
  },
  {
    id: "ledger-invoice-0",
    project: "Ledger",
    run: "run-0",
    kind: "artifact",
    title: "Copy the old invoice",
    output: "Archived copy",
    date: "2026-02-20",
    path: "ledger/invoice-old.txt",
    fingerprint: "sha256:ddd4",
    approved: false,
  },
  {
    id: "harbor-report-1",
    project: "Harbor",
    run: "run-1",
    kind: "task",
    title: "Write the quarterly report",
    output: "Revenue up\nCosts flat",
    date: "2026-03-03",
    path: "harbor/2026-03-03-report.txt",
    fingerprint: "sha256:eee5",
    approved: false,
  },
];

function build() {
  let index = createIndex();
  for (const entry of ENTRIES)
    index = record(index, entry, {
      optedIn: true,
      approved: entry.approved,
    }).index;
  return index;
}

const brief = (found) =>
  found.map(({ id, score, state }) => ({ id, score, state }));

function withExpected(actual, expected) {
  assert.deepEqual(actual, expected);
}

test("nothing is kept unless the person opted in", () => {
  assert.throws(
    () =>
      record(createIndex(), {
        id: "a",
        project: "Harbor",
        title: "Draft the March invoice",
        date: "2026-03-02",
      }),
    /opted in/,
  );
  assert.throws(
    () =>
      record(
        createIndex(),
        { id: "a", project: "Harbor", title: "T", date: "2026-03-02" },
        { optedIn: false },
      ),
    (error) => error.code === "ENotOptedIn",
  );
});

test("an entry keeps only the listed fields, and names what it refused", () => {
  const kept = record(
    createIndex(),
    {
      id: "harbor-invoice-1",
      project: "Harbor",
      run: "run-1",
      kind: "task",
      title: "Draft the March invoice",
      output: "Total 1200\nTax 120\nDue 2026-03-31",
      summary:
        "March invoice for the harbor authority, due at the end of the month.",
      date: "2026-03-02",
      path: "harbor/2026-03-02-invoice.txt",
      fingerprint: "sha256:aaa1",
      screen: "pixels of the whole desktop",
      keystrokes: "h e l l o",
      audio: "raw microphone bytes",
      notes: "a field nobody asked for",
    },
    { optedIn: true, approved: true },
  );
  assert.deepEqual(kept.refused, EXPECTED.refused);
  assert.deepEqual(kept.dropped, EXPECTED.dropped);
  // The kept entry holds the listed fields and nothing else.
  assert.deepEqual(Object.keys(kept.entry).sort(), [...STORED].sort());
  // The refused values are reported by name and never stored.
  const text = JSON.stringify(kept.index);
  for (const secret of ["pixels of the whole desktop", "raw microphone bytes"])
    assert.ok(!text.includes(secret), secret);
});

test("a summary is kept only when a person approved it", () => {
  const unapproved = record(
    createIndex(),
    {
      id: "harbor-invoice-2",
      project: "Harbor",
      title: "Draft the March invoice",
      date: "2026-03-03",
      summary: "March invoice, second draft.",
    },
    { optedIn: true },
  );
  assert.equal(unapproved.entry.summary, undefined);
  assert.deepEqual(unapproved.dropped, ["summary"]);
  const approved = record(
    createIndex(),
    {
      id: "harbor-invoice-2",
      project: "Harbor",
      title: "Draft the March invoice",
      date: "2026-03-03",
      summary: "March invoice, second draft.",
    },
    { optedIn: true, approved: true },
  );
  assert.equal(approved.entry.summary, "March invoice, second draft.");
});

test("raw screen history, audio and keystrokes are refused by name", () => {
  for (const name of [
    "screen",
    "Screenshots",
    "AUDIO",
    "keystrokes",
    "transcript",
    "clipboard",
    "history",
  ])
    assert.ok(DENIED.has(name.toLowerCase()), name);
  const kept = record(
    createIndex(),
    {
      id: "a",
      project: "Harbor",
      title: "T",
      date: "2026-03-02",
      Screenshots: "x",
    },
    { optedIn: true },
  );
  assert.deepEqual(kept.refused, ["Screenshots"]);
});

test("a bad entry is refused rather than guessed at", () => {
  const entry = { id: "a", project: "Harbor", title: "T", date: "2026-03-02" };
  for (const change of [
    { id: "" },
    { project: "  " },
    { title: undefined },
    { date: "2026-02-30" },
    { date: "2 Mar 2026" },
    { date: "2026-3-2" },
    { kind: "screenshot" },
    { id: 7 },
  ])
    assert.throws(
      () => record(createIndex(), { ...entry, ...change }, { optedIn: true }),
      (error) => ["EBadEntry", "ENotIndexed"].includes(error.code),
      JSON.stringify(change),
    );
  assert.throws(() => record(createIndex(), null, { optedIn: true }), /object/);
  assert.throws(
    () => record({ entries: [] }, entry, { optedIn: true }),
    /not a work index/,
  );
});

test("the same id is never kept twice", () => {
  const index = build();
  assert.throws(
    () =>
      record(
        index,
        {
          id: "harbor-invoice-1",
          project: "Harbor",
          title: "Another",
          date: "2026-03-04",
        },
        { optedIn: true },
      ),
    (error) => error.code === "EDuplicate",
  );
});

test("the right artifact is found among similarly named items", () => {
  const index = build();
  for (const query of ["invoice", "march invoice harbor", "old invoice"])
    withExpected(brief(search(index, query, { limit: 10 })), EXPECTED[query]);
});

test("a whole word is required, so a part of a word finds nothing", () => {
  const index = build();
  // "in" is inside "invoice" and "harbor" is inside nothing here, but neither
  // is a word of its own in any field.
  assert.deepEqual(search(index, "in"), EXPECTED.in);
  assert.deepEqual(search(index, "repor"), []);
  assert.deepEqual(search(index, "nvoice"), []);
  // Punctuation and case do not matter.
  assert.deepEqual(brief(search(index, "INVOICE,")), EXPECTED.invoice);
});

test("a search can be held to one project and to what still exists", () => {
  const index = build();
  withExpected(
    brief(search(index, "invoice ledger", { limit: 10 })),
    EXPECTED["invoice ledger"],
  );
  assert.deepEqual(search(index, "invoice", { project: "ledger" }), [
    ...search(index, "invoice", { project: "LEDGER" }),
  ]);
  assert.deepEqual(
    search(index, "invoice", { project: "ledger" }).map((hit) => hit.id),
    ["ledger-invoice-1", "ledger-invoice-0"],
  );
  assert.deepEqual(search(index, "invoice", { project: "nowhere" }), []);
  assert.deepEqual(search(index, "   "), []);
  assert.deepEqual(search(index, ""), []);
  assert.deepEqual(search(index, undefined), []);
  assert.equal(search(index, "invoice", { limit: 2 }).length, 2);
  assert.deepEqual(search(index, "invoice", { limit: 0 }), []);
});

test("what changed since last run compares the two newest runs", () => {
  const index = build();
  const change = whatChanged(index, {
    project: "Harbor",
    title: "Draft the March invoice",
  });
  assert.equal(change.previous.id, EXPECTED.whatChanged.previous);
  assert.equal(change.current.id, EXPECTED.whatChanged.current);
  assert.deepEqual(change.added, EXPECTED.whatChanged.added);
  assert.deepEqual(change.removed, EXPECTED.whatChanged.removed);
  assert.equal(change.titleChanged, EXPECTED.whatChanged.titleChanged);
  assert.equal(change.summaryChanged, EXPECTED.whatChanged.summaryChanged);
  assert.equal(change.pathChanged, EXPECTED.whatChanged.pathChanged);
  assert.equal(change.reason, null);
  // The same answer whichever run is named as the current one.
  assert.deepEqual(
    whatChanged(index, {
      project: "Harbor",
      title: "Draft the March invoice",
      id: "harbor-invoice-2",
    }),
    change,
  );
});

test("the first run has nothing to compare with, and says so", () => {
  const index = build();
  const first = whatChanged(index, {
    project: "Harbor",
    title: "Draft the March invoice",
    id: "harbor-invoice-1",
  });
  assert.equal(first.previous, null);
  assert.equal(first.current.id, "harbor-invoice-1");
  assert.equal(first.reason, "no earlier run");
  const unknown = whatChanged(index, {
    project: "Harbor",
    title: "Draft the March invoice",
    id: "nope",
  });
  assert.equal(unknown.reason, "no such run");
  assert.equal(unknown.current, null);
});

test("yesterday's comparison takes the newest run of each day", () => {
  const index = build();
  const found = yesterdayComparison(index, {
    project: "Harbor",
    title: "Draft the March invoice",
    today: "2026-03-03",
  });
  assert.equal(found.previous.id, EXPECTED.yesterday.previous);
  assert.equal(found.current.id, EXPECTED.yesterday.current);
  assert.deepEqual(found.added, EXPECTED.yesterday.added);
  assert.deepEqual(found.removed, EXPECTED.yesterday.removed);
  assert.equal(found.yesterday, EXPECTED.yesterday.yesterday);
  assert.equal(found.today, EXPECTED.yesterday.today);

  // A day with no run says which side is missing instead of guessing.
  const gap = yesterdayComparison(index, {
    project: "Harbor",
    title: "Draft the March invoice",
    today: "2026-03-10",
  });
  assert.equal(gap.current, null);
  assert.equal(gap.reason, "no run today");
  const onlyToday = yesterdayComparison(index, {
    project: "Harbor",
    title: "Write the quarterly report",
    today: "2026-03-03",
  });
  assert.equal(onlyToday.previous, null);
  assert.equal(onlyToday.reason, "no run yesterday");
  assert.throws(
    () =>
      yesterdayComparison(index, {
        project: "Harbor",
        title: "Draft the March invoice",
        today: "3 March 2026",
      }),
    (error) => error.code === "EBadDate",
  );
});

test("a date is a real calendar day, and a shift never crosses a time zone", () => {
  assert.equal(normalizeDate("2026-03-02"), "2026-03-02");
  for (const bad of [
    "2026-02-30",
    "2026-13-01",
    "2026-00-10",
    "2026-3-2",
    "2026-03-02T00:00:00Z",
    "",
    undefined,
    null,
    20260302,
  ])
    assert.equal(normalizeDate(bad), null, String(bad));
  assert.equal(shiftDate("2026-03-01", -1), "2026-02-28");
  assert.equal(shiftDate("2024-03-01", -1), "2024-02-29");
  assert.equal(shiftDate("2026-01-01", -1), "2025-12-31");
  assert.equal(shiftDate("2026-12-31", 1), "2027-01-01");
  assert.equal(shiftDate("nope", -1), null);
});

test("a moved file is still found, and a deleted one is labelled", () => {
  const before = build();
  const after = reconcile(before, [
    { path: "harbor/2026-03-02-invoice.txt", fingerprint: "sha256:aaa1" },
    { path: "archive/2026-03-03-invoice.txt", fingerprint: "sha256:bbb2" },
    { path: "ledger/invoice-old.txt", fingerprint: "sha256:ddd4" },
    { path: "harbor/2026-03-03-report.txt", fingerprint: "sha256:eee5" },
  ]);
  assert.deepEqual(after.moved, EXPECTED.reconcile.moved);
  assert.deepEqual(after.missing, EXPECTED.reconcile.missing);
  assert.deepEqual(after.present, EXPECTED.reconcile.present);

  const moved = after.index.entries.find((e) => e.id === "harbor-invoice-2");
  assert.equal(moved.path, EXPECTED.reconcile.movedPath);
  assert.equal(moved.state, "moved");
  assert.deepEqual(moved.previousPaths, EXPECTED.reconcile.previousPaths);

  const gone = after.index.entries.find((e) => e.id === "ledger-invoice-1");
  assert.equal(gone.state, "missing");
  // A deleted artifact keeps the path it had, so the person can see where it was.
  assert.equal(gone.path, "ledger/invoice-old.txt");

  withExpected(
    brief(search(after.index, "invoice", { limit: 10 })),
    EXPECTED.afterReconcile,
  );
  assert.deepEqual(
    search(after.index, "invoice", { includeMissing: false }).map((h) => h.id),
    ["harbor-invoice-1", "harbor-invoice-2", "ledger-invoice-0"],
  );
  // Reconciling again with the same files changes nothing.
  const again = reconcile(after.index, [
    { path: "harbor/2026-03-02-invoice.txt", fingerprint: "sha256:aaa1" },
    { path: "archive/2026-03-03-invoice.txt", fingerprint: "sha256:bbb2" },
    { path: "ledger/invoice-old.txt", fingerprint: "sha256:ddd4" },
    { path: "harbor/2026-03-03-report.txt", fingerprint: "sha256:eee5" },
  ]);
  assert.deepEqual(again.index, after.index);
  assert.deepEqual(again.moved, []);
  assert.deepEqual(again.missing, ["ledger-invoice-1"]);
  // A file that comes back is present again.
  const back = reconcile(after.index, [
    { path: "ledger/invoice-old.txt", fingerprint: "sha256:ccc3" },
  ]);
  assert.equal(
    back.index.entries.find((e) => e.id === "ledger-invoice-1").state,
    "present",
  );
});

test("an entry without a fingerprint is never reported missing", () => {
  let index = createIndex();
  index = record(
    index,
    {
      id: "note-1",
      project: "Harbor",
      title: "Read the notice",
      date: "2026-03-02",
    },
    { optedIn: true },
  ).index;
  const after = reconcile(index, []);
  assert.deepEqual(after.missing, []);
  assert.deepEqual(after.present, ["note-1"]);
  assert.equal(after.index.entries[0].state, "present");
});

test("an excluded project never appears in search", () => {
  const before = build();
  const { index, removed } = exclude(before, "Ledger");
  assert.deepEqual(removed, EXPECTED.exclude);
  assert.deepEqual(
    search(index, "invoice", { limit: 10 }).map((hit) => hit.id),
    ["harbor-invoice-1", "harbor-invoice-2"],
  );
  assert.deepEqual(search(index, "old invoice"), []);
  assert.deepEqual(search(index, "invoice", { project: "Ledger" }), []);
  for (const hit of search(index, "ledger"))
    assert.notEqual(hit.project, "Ledger");
  // A second exclusion removes nothing more and adds no second name.
  const again = exclude(index, "Ledger");
  assert.deepEqual(again.removed, []);
  assert.deepEqual(again.index.excluded, ["Ledger"]);
  // Nothing of that project can be recorded afterwards.
  assert.throws(
    () =>
      record(
        index,
        {
          id: "ledger-invoice-9",
          project: "Ledger",
          title: "Copy the old invoice",
          date: "2026-03-04",
        },
        { optedIn: true },
      ),
    (error) => error.code === "EExcluded",
  );
  // Excluding again after re-recording removes it again.
  const readded = record(
    before,
    {
      id: "ledger-invoice-9",
      project: "Ledger",
      title: "Copy the old invoice",
      date: "2026-03-04",
    },
    { optedIn: true },
  ).index;
  assert.deepEqual(exclude(readded, "Ledger").removed, [
    "ledger-invoice-1",
    "ledger-invoice-0",
    "ledger-invoice-9",
  ]);
  assert.throws(() => exclude(before, "  "), /Name the project/);
});

test("an excluded project is dropped again when a stored file still holds it", () => {
  const { index } = exclude(build(), "Ledger");
  const stored = JSON.parse(toJSON(index));
  stored.entries.push({
    id: "ledger-invoice-7",
    project: "Ledger",
    title: "Copy the old invoice",
    date: "2026-03-04",
  });
  const revived = fromJSON(JSON.stringify(stored));
  assert.deepEqual(revived.dropped, ["ledger-invoice-7"]);
  assert.ok(!revived.index.entries.some((e) => e.project === "Ledger"));
});

test("forgetting one entry leaves every other one alone", () => {
  const before = build();
  const { index, removed } = forget(before, "harbor-invoice-2");
  assert.equal(removed, 1);
  assert.deepEqual(
    index.entries.map((entry) => entry.id),
    [
      "harbor-invoice-1",
      "ledger-invoice-1",
      "ledger-invoice-0",
      "harbor-report-1",
    ],
  );
  assert.deepEqual(forget(index, "nope").index, index);
  assert.equal(forget(index, "nope").removed, 0);
});

test("retention drops what is older than the limit and keeps the limit day", () => {
  const before = build();
  const { index, removed } = prune(before, { before: "2026-03-01" });
  assert.deepEqual(removed, EXPECTED.prune);
  assert.deepEqual(
    index.entries.map((entry) => entry.id),
    [
      "harbor-invoice-1",
      "harbor-invoice-2",
      "ledger-invoice-1",
      "harbor-report-1",
    ],
  );
  assert.deepEqual(prune(index, { before: "2026-03-01" }).removed, []);
  assert.throws(() => prune(before, { before: "March" }), /retention limit/);
  // Every run of a title goes together, so a comparison never loses one side
  // of a pair while the other is kept.
  const both = prune(before, { before: "2026-03-03" });
  assert.deepEqual(both.removed, [
    "harbor-invoice-1",
    "ledger-invoice-1",
    "ledger-invoice-0",
  ]);
});

test("runs of one title come back oldest first", () => {
  const index = build();
  assert.deepEqual(
    runsOf(index, { project: "Harbor", title: "Draft the March invoice" }).map(
      (run) => run.id,
    ),
    ["harbor-invoice-1", "harbor-invoice-2"],
  );
  assert.deepEqual(
    runsOf(index, { project: "harbor", title: "DRAFT THE MARCH INVOICE" }).map(
      (r) => r.id,
    ),
    ["harbor-invoice-1", "harbor-invoice-2"],
  );
  assert.deepEqual(runsOf(index, { project: "Nowhere", title: "x" }), []);
  assert.deepEqual(runsOf(index, {}), []);
});

test("a line difference keeps the common lines out of both sides", () => {
  assert.deepEqual(diffLines("a\nb\nc", "a\nx\nc"), {
    added: ["x"],
    removed: ["b"],
  });
  assert.deepEqual(diffLines("", "a"), { added: ["a"], removed: [] });
  assert.deepEqual(diffLines("a", ""), { added: [], removed: ["a"] });
  assert.deepEqual(diffLines("a\n\nb", "a\nb"), { added: [], removed: [] });
  // Very large outputs still answer, without the full table.
  const big = Array.from({ length: 600 }, (_, i) => `line ${i}`).join("\n");
  const changed = big.replace("line 10", "line ten");
  const fast = diffLines(big, changed);
  assert.deepEqual(fast.added, ["line ten"]);
  assert.deepEqual(fast.removed, ["line 10"]);
});

test("a stored index comes back exactly, and a foreign file is refused", (t) => {
  const index = build();
  const revived = fromJSON(toJSON(index));
  assert.deepEqual(revived.index, index);
  assert.deepEqual(revived.dropped, []);
  assert.equal(revived.index.version, VERSION);

  for (const bad of [
    "not json",
    "[]",
    JSON.stringify({ version: VERSION + 1, entries: [] }),
    JSON.stringify({ entries: [] }),
  ])
    assert.throws(() => fromJSON(bad), /work index/);

  // An entry that no longer passes the rules is left out and reported: an
  // impossible date, a second entry claiming an id that is already kept, and
  // a kind that is never indexed.
  const edited = JSON.parse(toJSON(index));
  edited.entries[0].date = "2026-02-30";
  edited.entries[1].id = "ledger-invoice-0";
  edited.entries[2].kind = "screenshot";
  const cleaned = fromJSON(JSON.stringify(edited));
  assert.deepEqual(cleaned.dropped, [
    "harbor-invoice-1",
    "ledger-invoice-1",
    "ledger-invoice-0",
  ]);
  assert.deepEqual(
    cleaned.index.entries.map((entry) => entry.id),
    ["ledger-invoice-0", "harbor-report-1"],
  );

  // Saving writes next to the file and swaps it in, inside a disposable folder.
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "tb-work-index-"));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const file = path.join(folder, "index.json");
  saveIndex(file, index);
  assert.deepEqual(fs.readdirSync(folder), ["index.json"]);
  assert.deepEqual(loadIndex(file).index, index);
});

test("long values are cut to the documented limits", () => {
  const kept = record(
    createIndex(),
    {
      id: "a".repeat(LIMITS.id + 10),
      project: "Harbor",
      title: "t".repeat(LIMITS.title + 10),
      output: "o".repeat(LIMITS.output + 10),
      summary: "s".repeat(LIMITS.summary + 10),
      date: "2026-03-02",
      path: "p".repeat(LIMITS.path + 10),
      fingerprint: "f".repeat(LIMITS.fingerprint + 10),
    },
    { optedIn: true, approved: true },
  );
  assert.equal(kept.entry.id.length, LIMITS.id);
  assert.equal(kept.entry.title.length, LIMITS.title);
  assert.equal(kept.entry.output.length, LIMITS.output);
  assert.equal(kept.entry.summary.length, LIMITS.summary);
  assert.equal(kept.entry.path.length, LIMITS.path);
  assert.equal(kept.entry.fingerprint.length, LIMITS.fingerprint);
});

test("the index is bounded", () => {
  let index = createIndex();
  index.entries = Array.from({ length: LIMITS.entries }, (_, i) => ({
    id: `old-${i}`,
    project: "Harbor",
    run: `old-${i}`,
    kind: "task",
    title: "Old work",
    output: "",
    date: "2026-01-01",
    path: "",
    fingerprint: "",
    state: "present",
    previousPaths: [],
  }));
  assert.throws(
    () =>
      record(
        index,
        { id: "new", project: "Harbor", title: "New", date: "2026-03-02" },
        { optedIn: true },
      ),
    (error) => error.code === "EFull",
  );
});
