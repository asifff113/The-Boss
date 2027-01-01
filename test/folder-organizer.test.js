// TB-25. Organize a folder reversibly.
//
// Every file here is fictional and lives in a disposable temporary folder the
// test creates with mkdtempSync and removes afterwards. No real user folder is
// read or written, the repository worktree is never a target, and nothing in
// this test opens a network socket, calls a provider, reads the screen or
// sends desktop input.
//
// The small expectations in test/fixtures/folder-organizer/folders.json were
// written by hand from the naming rule in docs/folder-organizer.md. The
// hundred-file fixture is built from a fixed list of stems and the counts
// below were worked out by hand from that list, not produced by the module.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  apply,
  approve,
  cleanName,
  createMover,
  fingerprint,
  plan,
  targetName,
  undo,
} = require("../app/folder-organizer");

const FIXTURE = JSON.parse(
  fs.readFileSync(
    path.join(__dirname, "fixtures", "folder-organizer", "folders.json"),
    "utf8",
  ),
);

const roots = [];
function temporaryFolder() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "tb-25-organize-"));
  roots.push(root);
  return root;
}
test.after(() => {
  for (const root of roots) fs.rmSync(root, { recursive: true, force: true });
});

function codeOf(run) {
  try {
    run();
  } catch (error) {
    return error.code;
  }
  return null;
}

function write(root, name, content, day) {
  const full = path.join(root, name);
  fs.writeFileSync(full, content);
  if (day) {
    const stamp = Date.parse(`${day}T00:00:00Z`) / 1000;
    fs.utimesSync(full, stamp, stamp);
  }
  return {
    name,
    size: Buffer.byteLength(content),
    mtime: day || null,
    fingerprint: fingerprint(content),
  };
}

function entriesOf(root, names) {
  return names.map((name) => {
    const data = fs.readFileSync(path.join(root, name));
    return {
      name,
      size: data.length,
      mtime: null,
      fingerprint: fingerprint(data),
    };
  });
}

function snapshot(root) {
  const names = fs.readdirSync(root).sort();
  return Object.fromEntries(
    names.map((name) => [name, fs.readFileSync(path.join(root, name), "utf8")]),
  );
}

// --- names -----------------------------------------------------------------

test("names are cleaned without losing the letters people typed", () => {
  assert.equal(cleanName("spaced   out  notes.txt"), "spaced out notes.txt");
  assert.equal(cleanName("  padded name.txt  "), "padded name.txt");
  assert.equal(cleanName("a:b?c*d.txt"), "a b c d.txt");
  assert.equal(cleanName("রিপোর্ট খসড়া.txt"), "রিপোর্ট খসড়া.txt");
  assert.equal(cleanName("emoji 🎉 party.txt"), "emoji 🎉 party.txt");
  assert.equal(targetName({ name: "Notes.TXT" }, "extension"), "notes.txt");
  assert.equal(targetName({ name: "Notes.TXT" }, "lowercase"), "notes.TXT");
  assert.equal(targetName({ name: "Notes.TXT" }, "prefix"), "tb-Notes.TXT");
  assert.equal(
    targetName({ name: "Notes.TXT", mtime: "2024-03-04T10:00:00Z" }, "date"),
    "2024-03-04 Notes.TXT",
  );
  assert.equal(
    codeOf(() => targetName({ name: "a.txt" }, "colour")),
    "EUnknownRule",
  );
});

// --- plan ------------------------------------------------------------------

for (const folder of Object.keys(FIXTURE.folders)) {
  test(`the ${folder} folder plans exactly what was written by hand`, () => {
    const source = FIXTURE.folders[folder];
    const entries = source.map((entry) => ({
      name: entry.name,
      size: Buffer.byteLength(entry.content),
      mtime: entry.day,
      fingerprint: fingerprint(entry.content),
    }));
    const planned = plan(entries, {
      rule: "extension",
      insensitive: FIXTURE.insensitive,
    });

    assert.deepEqual(
      planned.operations.map((op) => ({ from: op.from, to: op.to })),
      source
        .filter((entry) => entry.kind === "planned")
        .map((entry) => ({ from: entry.name, to: entry.to })),
    );
    assert.deepEqual(
      planned.collisions.map((op) => ({
        from: op.from,
        to: op.to,
        holder: op.holder,
      })),
      source
        .filter((entry) => entry.kind === "collision")
        .map((entry) => ({
          from: entry.name,
          to: entry.to,
          holder: entry.holder,
        })),
    );
    assert.deepEqual(
      planned.blocked.map((op) => ({ name: op.name, code: op.code })),
      source
        .filter((entry) => entry.kind === "blocked")
        .map((entry) => ({ name: entry.name, code: entry.code })),
    );
    assert.deepEqual(
      planned.duplicates.map((op) => ({ from: op.from, first: op.first })),
      source
        .filter((entry) => entry.duplicateOf)
        .map((entry) => ({ from: entry.name, first: entry.duplicateOf })),
    );
    assert.deepEqual(
      planned.unchanged,
      source.filter((e) => e.kind === "unchanged").map((e) => e.name),
    );
    assert.equal(planned.manifest.total, FIXTURE.counts[folder]);
    assert.equal(
      planned.manifest.total,
      planned.manifest.planned +
        planned.manifest.collisions +
        planned.manifest.blocked +
        planned.manifest.unchanged,
    );
  });
}

test("a plan refuses a bad manifest", () => {
  assert.equal(
    codeOf(() => plan("folder")),
    "EInvalidManifest",
  );
  assert.equal(
    codeOf(() => plan([{}])),
    "EInvalidManifest",
  );
  assert.equal(
    codeOf(() => approve(plan([]), "yes")),
    "EInvalidApproval",
  );
});

test("approval keeps only the exact pairs the person chose", () => {
  const planned = plan([
    { name: "A.TXT", fingerprint: "a" },
    { name: "B.TXT", fingerprint: "b" },
  ]);
  const chosen = approve(planned, [{ from: "A.TXT", to: "a.txt" }]);
  assert.deepEqual(
    chosen.map((op) => op.from),
    ["A.TXT"],
  );
  assert.deepEqual(
    approve(planned, [{ from: "B.TXT", to: "elsewhere.txt" }]),
    [],
  );
});

test("two spellings of one target are still one collision", () => {
  const planned = plan(
    [
      { name: "Report A.txt", fingerprint: "one" },
      { name: "report a.TXT", fingerprint: "two" },
    ],
    { rule: "extension", insensitive: false },
  );
  // Both entries clean to the same target, so only the first is proposed and
  // the second is refused with the first named as the holder.
  assert.equal(planned.collisions.length, 1);
  assert.equal(planned.collisions[0].holder, "Report A.txt");
  assert.deepEqual(
    planned.operations.map((op) => op.to),
    ["report a.txt"],
  );
});

// --- the hundred-file fixture ----------------------------------------------

const STEMS = [
  "Rechnung 2024",
  "রিপোর্ট খসড়া",
  "naïve café",
  "メモ 日本語",
  "σημειώσεις ελληνικά",
  "emoji 🎉 party",
  "Bericht Entwurf",
  "summary draft",
  "notes final",
  "draft v2",
];

// One hundred names from ten stems. For each stem the first name is `stem.TXT`
// and the second is the same words with a doubled space and a `.Txt`
// extension, which cleans to the same target; the other eight carry a number
// and are unique. Counted by hand: 100 entries, 10 collisions (the second of
// each stem pair), 90 planned, 0 blocked, 0 unchanged.
function hundredNames() {
  const names = [];
  for (const stem of STEMS) {
    names.push(`${stem}.TXT`);
    names.push(`${stem.replace(" ", "  ")}.Txt`);
    for (let round = 2; round < 10; round += 1)
      names.push(`${stem} ${round}${round < 6 ? ".TXT" : ".MD"}`);
  }
  return names;
}

test("the hundred-file fixture has the names the acceptance test asks for", () => {
  const names = hundredNames();
  assert.equal(names.length, 100);
  assert.equal(new Set(names).size, 100, "the source names are all different");
  assert.ok(names.some((name) => /রিপোর্ট/u.test(name)));
  assert.ok(names.some((name) => /🎉/u.test(name)));
  assert.ok(names.some((name) => /メモ/u.test(name)));
});

test("a hundred files are planned, applied, interrupted, resumed and undone", () => {
  const root = temporaryFolder();
  const names = hundredNames();
  for (const [index, name] of names.entries())
    write(root, name, `content ${index}`, "2024-06-01");
  const before = snapshot(root);
  assert.equal(Object.keys(before).length, 100);

  const planned = plan(entriesOf(root, names), {
    rule: "extension",
    insensitive: true,
  });
  assert.equal(planned.manifest.total, 100);
  assert.equal(planned.manifest.blocked, 0);
  assert.equal(planned.manifest.unchanged, 0);
  assert.equal(planned.manifest.collisions, 10);
  assert.equal(planned.manifest.planned, 90);
  assert.equal(planned.operations.length, 90);
  const targets = new Set(planned.operations.map((op) => op.to));
  assert.equal(targets.size, 90, "no two moves share a target");
  for (const op of planned.operations)
    assert.ok(!Object.hasOwn(before, op.to), op.to);

  const mover = createMover(root, { locked: new Set([names[0]]) });
  const approved = approve(planned, planned.operations);

  // Interrupted run: forty moves happen, then the run stops.
  const first = apply(approved, { move: mover.move, limit: 40 });
  assert.equal(first.moved, 40);
  assert.equal(first.stopped, true);
  assert.equal(first.failed, 1, "the locked file was refused");
  assert.equal(first.journal.length, 41);

  // Resume with the journal: the forty already moved are not moved again.
  const second = apply(approved, { move: mover.move, journal: first.journal });
  assert.equal(second.moved, 49);
  assert.equal(second.failed, 1);
  assert.equal(second.stopped, false);
  const locked = second.journal.filter((record) => record.from === names[0]);
  assert.equal(locked.length, 2, "the refused move is retried, not invented");
  assert.deepEqual(
    locked.map((record) => [record.status, record.code]),
    [
      ["failed", "ELocked"],
      ["failed", "ELocked"],
    ],
  );
  const moved = second.journal.filter((record) => record.status === "moved");
  assert.equal(moved.length, 89);
  assert.equal(new Set(moved.map((record) => record.to)).size, 89);

  // Every file that moved kept its content; nothing was overwritten and
  // nothing was lost.
  const after = snapshot(root);
  assert.equal(Object.keys(after).length, 100);
  for (const record of moved)
    assert.equal(
      after[record.to],
      before[record.from],
      `${record.from} kept its content`,
    );
  assert.equal(after[names[0]], before[names[0]], "the locked file stayed");
  for (const entry of planned.collisions)
    assert.equal(after[entry.from], before[entry.from], entry.from);

  // Undo everything, which is unchanged by definition.
  const back = undo(second.journal, { move: mover.move, read: mover.read });
  assert.equal(back.restored.length, 89);
  assert.equal(back.skipped.length, 0);
  assert.deepEqual(snapshot(root), before);
});

test("undo puts back only the files that are still unchanged", () => {
  const root = temporaryFolder();
  const entries = [
    write(root, "One.TXT", "one", "2024-07-01"),
    write(root, "Two.TXT", "two", "2024-07-02"),
    write(root, "Three.TXT", "three", "2024-07-03"),
  ];
  const before = snapshot(root);
  const planned = plan(entries, { rule: "extension" });
  const mover = createMover(root);
  const run = apply(approve(planned, planned.operations), { move: mover.move });
  assert.equal(run.moved, 3);

  // A person edits one of the moved files.
  fs.writeFileSync(path.join(root, "two.txt"), "two, edited");
  const back = undo(run.journal, { move: mover.move, read: mover.read });
  assert.deepEqual(
    back.restored.map((record) => record.from),
    ["Three.TXT", "One.TXT"],
  );
  assert.deepEqual(
    back.skipped.map((record) => [record.to, record.code]),
    [["two.txt", "EChanged"]],
  );
  const after = snapshot(root);
  assert.equal(after["One.TXT"], before["One.TXT"]);
  assert.equal(after["Three.TXT"], before["Three.TXT"]);
  assert.equal(after["two.txt"], "two, edited", "the edit is never discarded");
  assert.equal(Object.keys(after).length, 3);
});

test("undo reports a moved file that has since been deleted", () => {
  const root = temporaryFolder();
  const planned = plan([write(root, "Gone.TXT", "gone", "2024-08-01")]);
  const mover = createMover(root);
  const run = apply(planned.operations, { move: mover.move });
  assert.equal(run.moved, 1);
  fs.rmSync(path.join(root, "gone.txt"));
  const back = undo(run.journal, { move: mover.move, read: mover.read });
  assert.deepEqual(back.restored, []);
  assert.equal(back.skipped[0].code, "EMissing");
});

test("a file already at the destination is never overwritten", () => {
  const root = temporaryFolder();
  write(root, "Source.TXT", "source", "2024-09-01");
  write(root, "already-here.txt", "already here", "2024-09-02");
  const mover = createMover(root);
  assert.equal(
    codeOf(() => mover.move("Source.TXT", "already-here.txt")),
    "EExists",
  );
  assert.equal(
    fs.readFileSync(path.join(root, "already-here.txt"), "utf8"),
    "already here",
  );
  assert.equal(
    fs.readFileSync(path.join(root, "Source.TXT"), "utf8"),
    "source",
  );
  // A plan proposes no move onto a name another file already holds.
  const planned = plan(
    [
      { name: "Taken.TXT", fingerprint: "one" },
      { name: "taken.txt", fingerprint: "two" },
    ],
    { rule: "extension", insensitive: true },
  );
  assert.deepEqual(planned.operations, []);
  assert.equal(planned.collisions.length, 1);
  assert.equal(planned.collisions[0].holder, "taken.txt");
});

test("the mover stays inside its own folder", () => {
  const root = temporaryFolder();
  write(root, "Inside.TXT", "inside", "2024-10-01");
  const mover = createMover(root);
  for (const outside of [
    "../escape.txt",
    "sub/dir.txt",
    path.join(root, "elsewhere.txt"),
    "..",
    "",
  ])
    assert.equal(
      codeOf(() => mover.move("Inside.TXT", outside)),
      "EOutsideFolder",
      JSON.stringify(outside),
    );
  assert.equal(
    codeOf(() => mover.read("../escape.txt")),
    "EOutsideFolder",
  );
  assert.deepEqual(fs.readdirSync(root), ["Inside.TXT"]);
});

test("a move whose source is gone is refused, not invented", () => {
  const root = temporaryFolder();
  const mover = createMover(root);
  assert.equal(
    codeOf(() => mover.move("Nothing.TXT", "nothing.txt")),
    "EMissing",
  );
  assert.equal(
    codeOf(() => mover.read("Nothing.TXT")),
    "ENOENT",
  );
  assert.equal(
    codeOf(() => mover.move("Nothing.TXT", "Nothing.TXT")),
    "EInvalidOperation",
  );
  assert.deepEqual(fs.readdirSync(root), []);
});

test("apply and undo refuse a run they cannot perform", () => {
  assert.equal(
    codeOf(() => apply([], {})),
    "ENoMove",
  );
  assert.equal(
    codeOf(() => apply([], { move: () => {}, journal: "log" })),
    "EInvalidJournal",
  );
  assert.equal(
    codeOf(() => apply([{ from: "a", to: "a" }], { move: () => {} })),
    "EInvalidOperation",
  );
  assert.equal(
    codeOf(() => undo([], { move: () => {} })),
    "ENoRead",
  );
});

test("a stopped run leaves the rest of the plan pending", () => {
  const root = temporaryFolder();
  const planned = plan([
    write(root, "A.TXT", "a", "2024-11-01"),
    write(root, "B.TXT", "b", "2024-11-02"),
    write(root, "C.TXT", "c", "2024-11-03"),
  ]);
  const mover = createMover(root);
  let calls = 0;
  const run = apply(planned.operations, {
    move: mover.move,
    shouldStop: () => (calls += 1) > 1,
  });
  assert.equal(run.moved, 1);
  assert.equal(run.stopped, true);
  assert.equal(run.pending, 3);
  assert.deepEqual(fs.readdirSync(root).sort(), ["B.TXT", "C.TXT", "a.txt"]);
});

test("every fixture expectation states its own kind", () => {
  for (const [folder, entries] of Object.entries(FIXTURE.folders)) {
    assert.equal(entries.length, FIXTURE.counts[folder]);
    for (const entry of entries)
      assert.ok(
        ["planned", "collision", "blocked", "unchanged"].includes(entry.kind),
        `${folder}: ${entry.name}`,
      );
  }
});
