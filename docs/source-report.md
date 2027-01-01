# Source comparison and report (TB-17)

`app/source-report.js` compares local source documents and writes a short report
that keeps every fact attached to where it came from. It is a pure,
dependency-free module using Node built-ins only.

## What it does

- `parseSourceDocument(text, meta)` reads one document. The header carries `Id`,
  `Title`, `Link`, `Retrieved` and an optional `Status`; every `Field: value`
  line after the `---` separator becomes a fact. A document that reports
  `Status: unavailable` is kept as a source but contributes no facts.
- `buildComparison(sources, { fields })` returns the comparison table: one row
  per field, one cell per source, plus the source list and the unavailable
  sources. Field order follows the first source that states the field unless
  `fields` is given.
- Every cell is either `sourced` — a value with the source link and the
  retrieval date — or an explicit `unknown` with the reason (`not stated` or
  `source unavailable`). There is no third state.
- `refreshRow(table, field, source)` rebuilds exactly one row from a freshly
  read copy of one source. Every other row is carried through by reference, so
  unrelated work is not rewritten and the original table is not mutated. An
  unknown row or an unknown source is refused.
- `validateTable(table)` returns the list of cells that would be unsourced: a
  missing link, a missing retrieval date, an empty value, or a value attached
  to an `unknown` cell.
- `toMarkdownTable(table)` and `renderReport(table, { title })` produce the
  comparison table, the source list with retrieval dates, the conflicts and the
  missing fields. A `|` inside a value is escaped so it cannot add a column.
- `saveComparison(file, table)` writes a **new** JSON file only; an existing
  path is refused with `EEXIST`. `loadComparison(file)` reopens it.

## What it deliberately does not do

- No network access, no page fetch, no provider call and no browser. The caller
  supplies text it already has permission to read, together with the link and
  the retrieval date. An unavailable page is represented by a document that
  says so, never by a fetch attempt.
- No file picker, no desktop input, no microphone, no credentials.
- No PDF parsing. The first step of the assignment is local documents.
- No overwrite of an existing file.

## Fixtures and tests

`test/fixtures/sources/` holds five fictional documents — four available pages
that disagree about the last sailing, the adult fare and whether bikes are
carried, plus one page that reports itself unavailable — and one refreshed copy
of the operator notice. `expected.json` was written by hand from the fixture
text and is not produced by the code under test.
`test/source-report.test.js` builds the table, compares every cell with the
expectation, validates the table, refreshes one row and proves the other rows
are the same objects, and checks the report.

```sh
node --test test/source-report.test.js
```
