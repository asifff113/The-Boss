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

| Call                                                   | Returns                                                                           |
| ------------------------------------------------------ | --------------------------------------------------------------------------------- |
| `buildDocx(blocks)`                                    | A `.docx` package as a Buffer                                                     |
| `readDocx(buffer)`                                     | `{ headings, paragraphs, tables, links, lastParagraph, parts }`                   |
| `isDocx(buffer)`                                       | `true` only if the buffer is a readable Word package                              |
| `exportReport({ directory, row, answer })`             | `{ ok, file, fileName, reopened }` or `{ ok: false, reason, resubmitted: false }` |
| `exportProject({ directory, project, rows, answers })` | `{ ok, entries, indexFile, manifestFile }`                                        |
| `retryExport({ directory, row, answer })`              | The same as `exportReport`                                                        |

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

## What a project folder holds

- One report per verified answer, numbered in plan order:
  `NN-identifier-promptId-rREVISION.docx`. Names are limited to letters, digits,
  dashes and underscores, and an existing file is never overwritten.
- `Index.docx`, with a link to every report, the destination, mode, source
  pages, revision, status and the exceptions, plus the real folder path.
- `manifest.json`, with the project ID, a `simulated` flag and the row, revision,
  status and file name of each entry. It carries no account label and no URL.

A row with no saved answer is listed as `incomplete`, a skipped row as `skipped`,
and a row whose file failed as `export-failed`. `ok` is true only when every row
is verified or skipped.

## Verification

`node --test test/research-export.test.js` writes real packages into a
temporary directory, reopens each one and compares headings, tables, the last
paragraph, links and file names against values typed in the test. The expected
values are independent of the modules under test.

## Not covered here

Reading a PDF, collecting an answer, choosing a destination, the editable plan
table and the progress panel belong to other stages. Native provider exports and
requested original downloads are collected by the runner and placed in the same
folder; this module does not download anything.
