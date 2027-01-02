# Invoice spreadsheet export (TB-16)

`app/invoice-csv.js` turns invoice page text into one new CSV spreadsheet. It
is a pure, dependency-free module using Node built-ins only.

## What it does

- `extractInvoice(pages, { file })` reads selectable page text, one string per
  page, and returns vendor, invoice number, date, amount, currency and the
  source page. Dates become `YYYY-MM-DD`; amounts become a plain decimal
  string.
- `buildLedger(rows, { detectDuplicates })` merges the rows, marks duplicates
  against the first copy and keeps the earlier row untouched.
- `toCsv(rows)` / `parseCsv(text)` / `readInvoiceCsv(file)` write and reopen the
  spreadsheet so a reviewer can compare it with the source data.
- `writeInvoiceCsv(file, rows)` writes a **new** file only. An existing path is
  refused with `EEXIST`, so an original invoice or an earlier export can never
  be overwritten.

Every row carries `status` (`ok`, `duplicate` or `unresolved`), an `uncertain`
list of fields that disagreed with themselves and an `unresolved` list of
missing or unreadable fields. Unresolved rows are exported, not dropped.

## What it deliberately does not do

- No PDF parsing and no OCR. The first step of the assignment is selectable
  text; OCR and real file access are deferred until review.
- No file picker, no provider call, no network access and no desktop input.
  The caller supplies text it already has permission to read.
- No write to any existing path.

## Fixtures and tests

`test/fixtures/invoices/` holds 20 fictional invoices with duplicates, two
currencies and missing fields, plus `expected.json`, which was written by hand
from the fixture text and is not produced by the code under test.
`test/invoice-csv.test.js` extracts all 20, exports the CSV to a disposable
directory, reopens it and compares every field with the expectation, then shows
the unresolved rows.

```sh
node --test test/invoice-csv.test.js
```
