// TB-16. Every invoice is fictional, every page is selectable text that the
// test reads from a disposable copy, and no module here opens a PDF, a file
// picker, a provider or a network socket. The expected values live in
// test/fixtures/invoices/expected.json and were written by hand from the
// fixture text, never produced by the code under test.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  COLUMNS,
  buildLedger,
  extractInvoice,
  normalizeAmount,
  normalizeDate,
  parseCsv,
  readInvoiceCsv,
  toCsv,
  writeInvoiceCsv,
} = require("../app/invoice-csv");

const FIXTURES = path.join(__dirname, "fixtures", "invoices");
const EXPECTED = JSON.parse(
  fs.readFileSync(path.join(FIXTURES, "expected.json"), "utf8"),
);
const SEPARATOR = "\n\n=== page ===\n";

function scratch(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "tb16-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return directory;
}

function loadPages(file) {
  return fs
    .readFileSync(path.join(FIXTURES, file), "utf8")
    .split(SEPARATOR)
    .map((page) => page.replace(/\n$/, ""));
}

function extractAll() {
  return EXPECTED.map((item) =>
    extractInvoice(loadPages(item.file), { file: item.file }),
  );
}

test("the fixture set is 20 invoices with duplicates and two currencies", () => {
  assert.equal(EXPECTED.length, 20);
  const currencies = new Set(EXPECTED.map((item) => item.currency));
  assert.ok(currencies.has("USD") && currencies.has("EUR"));
  const duplicates = EXPECTED.filter((item) => item.duplicate_of);
  assert.equal(duplicates.length, 4);
  const missing = EXPECTED.filter((item) => item.unresolved.length);
  assert.ok(missing.length >= 5);
});

test("dates and amounts normalize to one comparable form", () => {
  assert.equal(normalizeDate("2026-01-05"), "2026-01-05");
  assert.equal(normalizeDate("12 Jan 2026"), "2026-01-12");
  assert.equal(normalizeDate("sometime last spring"), "");
  assert.deepEqual(normalizeAmount("$1,200.50"), {
    value: "1200.50",
    symbol: "$",
    code: "",
  });
  assert.deepEqual(normalizeAmount("980.00 EUR"), {
    value: "980.00",
    symbol: "",
    code: "EUR",
  });
  assert.deepEqual(normalizeAmount("5"), {
    value: "5.00",
    symbol: "",
    code: "",
  });
  assert.equal(normalizeAmount("about nine hundred"), null);
});

test("each extracted field matches the hand-written expectation", () => {
  const rows = buildLedger(extractAll());
  assert.equal(rows.length, EXPECTED.length);
  rows.forEach((row, index) => {
    const expected = EXPECTED[index];
    assert.equal(row.file, expected.file);
    assert.equal(row.invoiceNumber, expected.invoice_number, row.file);
    assert.equal(row.vendor, expected.vendor, row.file);
    assert.equal(row.date, expected.date, row.file);
    assert.equal(row.amount, expected.amount, row.file);
    assert.equal(row.currency, expected.currency, row.file);
    assert.equal(String(row.sourcePage), expected.source_page, row.file);
    assert.equal(row.status, expected.status, row.file);
    assert.equal(row.duplicateOf, expected.duplicate_of, row.file);
    assert.deepEqual(row.uncertain, expected.uncertain, row.file);
    assert.deepEqual(row.unresolved, expected.unresolved, row.file);
  });
});

test("the spreadsheet round-trips through CSV without losing a value", () => {
  const rows = buildLedger(extractAll());
  const reopened = parseCsv(toCsv(rows));
  assert.deepEqual(
    reopened.map((record) => record.file),
    rows.map((row) => row.file),
  );
  reopened.forEach((record, index) => {
    const expected = EXPECTED[index];
    assert.equal(record.vendor, expected.vendor);
    assert.equal(record.date, expected.date);
    assert.equal(record.amount, expected.amount);
    assert.equal(record.currency, expected.currency);
    assert.equal(record.source_page, expected.source_page);
    assert.equal(record.status, expected.status);
    assert.equal(record.duplicate_of, expected.duplicate_of);
    assert.equal(
      record.uncertain,
      expected.uncertain.join("; "),
      expected.file,
    );
    assert.equal(
      record.unresolved,
      expected.unresolved.join("; "),
      expected.file,
    );
  });
});

test("a vendor containing a comma and quote survives the export", () => {
  const row = extractInvoice(
    [
      'Vendor: Juniper, "Ltd"\nInvoice Number: INV-2001\nDate: 2026-07-01\nTotal: $10.00',
    ],
    { file: "inline.txt" },
  );
  const [record] = parseCsv(toCsv([row]));
  assert.equal(record.vendor, 'Juniper, "Ltd"');
  assert.equal(record.invoice_number, "INV-2001");
  assert.equal(record.amount, "10.00");
});

test("unresolved rows are listed, not silently dropped", () => {
  const rows = buildLedger(extractAll());
  const unresolved = rows.filter((row) => row.status === "unresolved");
  assert.deepEqual(
    unresolved.map((row) => row.file),
    [
      "inv-06.txt",
      "inv-07.txt",
      "inv-08.txt",
      "inv-09.txt",
      "inv-12.txt",
      "inv-19.txt",
    ],
  );
  for (const row of unresolved) assert.ok(row.unresolved.length > 0);
});

test("a duplicate points at the first copy and never rewrites it", () => {
  const rows = buildLedger(extractAll());
  const first = rows.find((row) => row.file === "inv-01.txt");
  const copy = rows.find((row) => row.file === "inv-05.txt");
  assert.equal(first.status, "ok");
  assert.equal(first.duplicateOf, "");
  assert.equal(copy.status, "duplicate");
  assert.equal(copy.duplicateOf, "inv-01.txt");
  assert.deepEqual(first.uncertain, []);
});

test("duplicate detection can be turned off for a review pass", () => {
  const rows = buildLedger(extractAll(), { detectDuplicates: false });
  assert.equal(rows.find((row) => row.file === "inv-05.txt").status, "ok");
  assert.equal(rows.find((row) => row.file === "inv-05.txt").duplicateOf, "");
});

test("exporting writes a new file and refuses to replace an original", (t) => {
  const directory = scratch(t);
  const rows = buildLedger(extractAll());
  const target = path.join(directory, "invoices.csv");
  const written = writeInvoiceCsv(target, rows);
  assert.equal(written, target);
  const reopened = readInvoiceCsv(target);
  assert.equal(reopened.length, 20);
  assert.deepEqual(Object.keys(reopened[0]), COLUMNS);
  assert.equal(reopened[0].vendor, "Northwind Paper");

  const original = path.join(directory, "inv-01.txt");
  fs.writeFileSync(original, "Vendor: Northwind Paper\n", "utf8");
  const before = fs.readFileSync(original, "utf8");
  assert.throws(() => writeInvoiceCsv(original, rows), { code: "EEXIST" });
  assert.equal(fs.readFileSync(original, "utf8"), before);

  assert.throws(() => writeInvoiceCsv(target, rows), { code: "EEXIST" });
});

test("the fixture invoices are never modified by a run", (t) => {
  const before = fs
    .readdirSync(FIXTURES)
    .map((name) => [name, fs.readFileSync(path.join(FIXTURES, name), "utf8")]);
  const directory = scratch(t);
  writeInvoiceCsv(
    path.join(directory, "invoices.csv"),
    buildLedger(extractAll()),
  );
  for (const [name, content] of before) {
    assert.equal(fs.readFileSync(path.join(FIXTURES, name), "utf8"), content);
  }
});

test("an empty or label-free page yields an unresolved row, not a throw", () => {
  const row = extractInvoice([""], { file: "blank.txt" });
  assert.equal(row.status || "", "");
  const ledger = buildLedger([row])[0];
  assert.equal(ledger.status, "unresolved");
  assert.deepEqual(ledger.unresolved.sort(), [
    "missing amount",
    "missing currency",
    "missing date",
    "missing vendor",
  ]);
  assert.equal(ledger.sourcePage, 1);
});
