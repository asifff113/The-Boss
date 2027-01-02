← [TB](../README.md) · [Code](../app/research-docx.js) · [Exporter](../app/research-export.js) · [Tests](../test/research-export.test.js)

# Research report files

**This is a file writer for contributors, not a feature.** TB can't run a research
brief yet. Nothing in the app calls these modules, and the tests only write
fictional answers into a disposable directory. It is for the integration stage
(TB-37F) and the runner (TB-37E).

Every file written here comes from an answer that was already collected. None of
these functions can submit a prompt, and none of them takes a provider or a
network client, so an export that fails can never turn into a second send.

## Use it

| Call                                                   | Returns                                                                                        |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| `buildDocx(blocks)`                                    | A `.docx` package as a Buffer                                                                  |
| `buildDocxWithReport(blocks)`                          | `{ data, sanitized }`, where `sanitized` lists every removed code point and how many           |
| `readDocx(buffer)`                                     | `{ headings, paragraphs, tables, links, lastParagraph, parts }`                                |
| `isDocx(buffer)`                                       | `true` only if the buffer is a readable Word package                                           |
| `exportReport({ directory, row, answer })`             | `{ ok, file, fileName, reopened, reused, sanitized, droppedLinks, fileVerified }` or a failure |
| `exportProject({ directory, project, rows, answers })` | `{ ok, entries, indexFile, manifestFile }`, plus `indexError` when the index failed            |
| `retryExport({ directory, row, answer })`              | The same as `exportReport`, with the rebuilt `entries`                                         |

All of them use Node built-ins only. No dependency was added.

## The documents are real

A `.docx` is a zipped OOXML package with `[Content_Types].xml`, `_rels/.rels`,
`word/document.xml`, `word/_rels/document.xml.rels` and `word/styles.xml`.
Entries are stored uncompressed with a CRC-32 that `readDocx` checks, so a
truncated or edited file is refused instead of being read as a report. Plain
text renamed to `.docx` is refused the same way.

Blocks are `{ type: "heading", level, text }`, `{ type: "paragraph", text }`,
`{ type: "paragraph", runs }` where a run is text or `{ text, url }`, or
`{ type: "table", rows }` with rows of cell strings. An unknown block type is
refused rather than dropped, and a line break inside a paragraph is kept as a
`<w:br/>`.

### Characters XML 1.0 forbids

`word/document.xml` must be well-formed XML 1.0. U+0000, U+000B, the other C0
control characters and a lone surrogate are not allowed there, and a strict
reader refuses a document that contains one.

- Text is filtered through the XML 1.0 `Char` production before it is escaped.
  Bengali, English, every other script, emoji and combining marks are kept.
- What was removed is reported: `buildDocxWithReport` returns `sanitized`, and
  `exportReport` passes it through as `{ codePoint, count }`.
- `readDocx` runs a strict well-formedness check before its pattern reader, so
  a corrupt package can never be read as a verified report.
- The tests also read every package with an independent ZIP and XML reader that
  shares no code with `app/research-docx.js`.

## What a project folder holds

- One report per answer that passed its identity check, numbered in plan order:
  `NN-identifier-promptId-rREVISION.docx`. Names are limited to letters, digits,
  dashes and underscores, and an existing file is never overwritten.
- `Index.docx`, with a link to every report, the destination, mode, source
  pages, revision, status and the exceptions, plus the real folder path.
- `manifest.json`, with the project ID, a `simulated` flag and the row, revision,
  status and file name of each entry. It carries no account label and no URL.

### Identity is checked before anything is written

An answer must carry `rowId` and `revision`, and both must match the row. An
answer without them, or one that names another row or an older revision, is
refused as `identity_mismatch` and nothing is written. An answer whose blocks
hold no content is refused as `empty_answer`. A `result` passed through from
TB-37B must be a well-formed `{ ref, sha256, bytes }`.

### The research status is never changed by an export

Writing a file is not TB-37B evidence, so `exportProject` never promotes a row.
`status` stays exactly what the plan says — `planned`, `approved`, `uncertain`,
`submitted`, `collected`, `verified`, `blocked`, `skipped` or `cancelled` — and
the outcome of the export is recorded separately as `exportStatus`, one of
`exported`, `failed`, `no-answer` or `skipped`. `exportReport` returns
`fileVerified` for the runner to record as `observe` evidence.

### Names, repeats and retries

`fileName` is always derived from the path that was actually written, so after a
collision the returned name is the suffixed one and matches the file, the index
and the manifest. A candidate that already holds identical bytes is reused, so
repeating an unchanged export is idempotent and creates no second copy; new
content never overwrites an existing document.

`retryExport` rebuilds `Index.docx` and `manifest.json` from the reports that
exist on disk, keeps a completed report untouched and never regenerates it. It
has no parameter for sending, so a retry cannot submit again.

### Failures

A report is written through a `.partial` file that the call owns. If the write
or the rename fails, that temporary file is removed and no other file in the
directory is touched. A successful document is never removed or replaced by a
later failure.

When the index or the manifest fails, the reports stay on disk and the result is
`{ ok: false, entries, indexError, reportsWritten }`, so the caller keeps the
completed work and can rerun the export to rebuild the index without
regenerating a report.

### Links

Only `http` and `https` URLs are written as links, plus a relative name of a
report that belongs to the current export. `javascript:`, `data:`, `file:`,
other schemes, network paths, absolute paths, backslashes, encoded separators
and traversal are refused. A refused link keeps its text as plain text, and
`droppedLinks` says which link was dropped and why. The index writes plain text
`(no report)` for a skipped or missing row and never creates a link for a file
that was not written.

## Verification

`node --test test/research-export.test.js` writes real packages into a
temporary directory, reopens each one and compares headings, tables, the last
paragraph, links and file names against values typed in the test. The expected
values are independent of the modules under test, and every package is also
read by the independent ZIP and XML readers described above.

## Not covered here

Reading a PDF, collecting an answer, choosing a destination, the editable plan
table and the progress panel belong to other stages. Native provider exports and
requested original downloads are collected by the runner and placed in the same
folder; this module does not download anything.
