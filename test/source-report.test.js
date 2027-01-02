// TB-17. Every source here is fictional, every document is local text and no
// module in this test opens a network socket, a provider, a browser or the
// desktop. The expected values live in test/fixtures/sources/expected.json and
// were written by hand from the fixture text, never produced by the code under
// test.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  UNKNOWN,
  buildComparison,
  cellFor,
  loadComparison,
  parseSourceDocument,
  refreshRow,
  renderReport,
  saveComparison,
  toMarkdownTable,
  validateTable,
} = require("../app/source-report");

const FIXTURES = path.join(__dirname, "fixtures", "sources");
const EXPECTED = JSON.parse(
  fs.readFileSync(path.join(FIXTURES, "expected.json"), "utf8"),
);
const FILES = [
  "01-harbor-authority.txt",
  "02-operator-notice.txt",
  "03-town-gazette.txt",
  "04-rider-forum.txt",
  "05-broken-mirror.txt",
];
const REFRESH = "06-operator-refresh.txt";

function read(file) {
  return fs.readFileSync(path.join(FIXTURES, file), "utf8");
}

function loadSources() {
  return FILES.map((file) =>
    parseSourceDocument(read(file), { id: undefined }),
  );
}

function scratch(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "tb17-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return directory;
}

function build() {
  return buildComparison(loadSources());
}

test("the fixture is five sources with conflicts and an unavailable page", () => {
  assert.equal(FILES.length, 5);
  const sources = loadSources();
  assert.deepEqual(
    sources.map((source) => source.id),
    EXPECTED.sources,
  );
  assert.deepEqual(
    sources.filter((source) => !source.available).map((s) => s.id),
    EXPECTED.unavailable,
  );
  const table = build();
  assert.deepEqual(table.fields, EXPECTED.fields);
  const conflicting = table.rows.filter((row) => row.conflicts.length);
  assert.deepEqual(
    conflicting.map((row) => row.field),
    ["Last sailing", "Adult fare", "Bikes carried"],
  );
});

test("an unavailable page contributes no facts", () => {
  const mirror = parseSourceDocument(read("05-broken-mirror.txt"));
  assert.equal(mirror.available, false);
  assert.deepEqual(mirror.facts, {});
  const cell = cellFor(mirror, "Adult fare");
  assert.equal(cell.status, UNKNOWN);
  assert.equal(cell.value, null);
  assert.equal(cell.note, "source unavailable");
  assert.equal(cell.link, "https://example.invalid/mirror/route-9");
});

test("every factual cell matches the hand-written expectation", () => {
  const table = build();
  assert.equal(table.rows.length, EXPECTED.rows.length);
  for (const expected of EXPECTED.rows) {
    const row = table.rows.find(
      (candidate) => candidate.field === expected.field,
    );
    assert.ok(row, `missing row ${expected.field}`);
    for (const [id, value] of Object.entries(expected.values)) {
      const cell = row.cells.find((candidate) => candidate.sourceId === id);
      assert.ok(cell, `${expected.field}/${id} has no cell`);
      if (value === null) {
        assert.equal(cell.status, UNKNOWN, `${expected.field}/${id}`);
        assert.equal(cell.value, null);
      } else {
        assert.equal(cell.status, "sourced", `${expected.field}/${id}`);
        assert.equal(cell.value, value);
      }
    }
    assert.deepEqual(row.conflicts, expected.conflicts);
    assert.deepEqual(row.missing, expected.missing);
  }
});

test("every sourced cell carries a link and a retrieval date", () => {
  const table = build();
  assert.deepEqual(validateTable(table), []);
  for (const row of table.rows) {
    for (const cell of row.cells) {
      if (cell.status === UNKNOWN) {
        assert.equal(cell.value, null);
        continue;
      }
      assert.match(cell.link, /^https:\/\/example\.invalid\//);
      assert.match(cell.retrievedAt, /^\d{4}-\d{2}-\d{2}$/);
    }
  }
});

test("a table with an unsourced value is rejected", () => {
  const table = build();
  const broken = {
    ...table,
    rows: table.rows.map((row) =>
      row.field === "Adult fare"
        ? {
            ...row,
            cells: row.cells.map((cell) =>
              cell.sourceId === "harbor" ? { ...cell, link: "" } : cell,
            ),
          }
        : row,
    ),
  };
  assert.deepEqual(validateTable(broken), ["Adult fare/harbor: no link"]);

  const valued = {
    ...table,
    rows: table.rows.map((row) =>
      row.field === "Adult fare"
        ? {
            ...row,
            cells: row.cells.map((cell) =>
              cell.sourceId === "forum"
                ? { ...cell, value: "12.00 USD" }
                : cell,
            ),
          }
        : row,
    ),
  };
  assert.deepEqual(validateTable(valued), [
    "Adult fare/forum: unknown with a value",
  ]);
});

test("refreshing one row leaves the other rows untouched", () => {
  const table = build();
  const before = table.rows.map((row) => row);
  const fresh = parseSourceDocument(read(REFRESH));
  const next = refreshRow(table, EXPECTED.refresh.field, fresh);

  assert.equal(next.rows.length, table.rows.length);
  for (const row of table.rows) {
    if (row.field === EXPECTED.refresh.field) continue;
    const after = next.rows.find((candidate) => candidate.field === row.field);
    // The same object, not a copy: unrelated work was not rewritten.
    assert.equal(
      after,
      before.find((candidate) => candidate.field === row.field),
    );
  }

  const row = next.rows.find((c) => c.field === EXPECTED.refresh.field);
  const cell = row.cells.find((c) => c.sourceId === EXPECTED.refresh.sourceId);
  assert.equal(cell.value, EXPECTED.refresh.value);
  assert.equal(cell.retrievedAt, EXPECTED.refresh.retrievedAt);
  assert.deepEqual(row.conflicts, EXPECTED.refresh.conflicts);
  // The original table is unchanged.
  assert.equal(
    table.rows
      .find((c) => c.field === EXPECTED.refresh.field)
      .cells.find((c) => c.sourceId === "operator").value,
    "16.00 USD",
  );
  assert.deepEqual(next.refreshed, [
    { field: EXPECTED.refresh.field, sourceId: EXPECTED.refresh.sourceId },
  ]);
  assert.deepEqual(validateTable(next), []);
});

test("refreshing an unknown row or source is refused", () => {
  const table = build();
  const fresh = parseSourceDocument(read(REFRESH));
  assert.throws(
    () => refreshRow(table, "No such field", fresh),
    /No row called/,
  );
  const stranger = parseSourceDocument(read(REFRESH), { id: "stranger" });
  assert.throws(
    () => refreshRow(table, "Adult fare", stranger),
    /No source called/,
  );
});

test("the report names every source, conflict and missing field", () => {
  const table = build();
  const report = renderReport(table, { title: "Ferry sources" });
  assert.match(report, /^# Ferry sources\n/);
  assert.match(report, /\| Field \| Harbor Authority timetable \|/);
  for (const source of table.sources) {
    assert.ok(report.includes(source.link), `${source.id} link`);
    assert.ok(
      report.includes(`retrieved ${source.retrievedAt}`),
      `${source.id} date`,
    );
  }
  assert.match(report, /Old route mirror\*\* — unavailable/);
  assert.match(report, /- \*\*Last sailing\*\*: 22:40 vs 21:15/);
  assert.match(
    report,
    /- \*\*Step-free boarding\*\*: unknown in gazette, forum, mirror/,
  );
  // No cell was written without either a source or an explicit unknown.
  const unknownCells = table.rows.flatMap((row) =>
    row.cells.filter((cell) => cell.status === UNKNOWN),
  );
  assert.equal(unknownCells.length, 8);
  assert.equal((report.match(/unknown \(/g) || []).length, unknownCells.length);
});

test("a pipe inside a value cannot break the table", () => {
  const table = buildComparison([
    parseSourceDocument(
      "Id: a\nTitle: A\nLink: https://example.invalid/a\nRetrieved: 2026-03-01\n---\nNote: one | two\n",
    ),
    parseSourceDocument(
      "Id: b\nTitle: B\nLink: https://example.invalid/b\nRetrieved: 2026-03-01\n---\nNote: three\n",
    ),
  ]);
  const markdown = toMarkdownTable(table);
  assert.match(markdown, /one \\\| two/);
  for (const line of markdown.split("\n")) {
    assert.equal(line.split(/(?<!\\)\|/).length, 5, line);
  }
});

test("a saved comparison reopens with the same rows", (t) => {
  const directory = scratch(t);
  const file = path.join(directory, "comparison.json");
  const table = build();
  saveComparison(file, table);
  assert.deepEqual(loadComparison(file), table);
  assert.throws(() => saveComparison(file, table), /EEXIST/);
});

test("a comparison needs at least two sources", () => {
  assert.throws(
    () => buildComparison(loadSources().slice(0, 1)),
    /at least two/,
  );
});

test("a field repeated inside one document keeps the later value", () => {
  const source = parseSourceDocument(
    "Id: a\nTitle: A\nLink: https://example.invalid/a\nRetrieved: 2026-03-01\n---\nFare: 10 USD\nFare: 11 USD\n",
  );
  assert.equal(source.facts.Fare.value, "11 USD");
  assert.equal(source.facts.Fare.note, "also stated as 10 USD");
});
