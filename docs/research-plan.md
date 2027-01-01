[← TB](../README.md) · [PDF Extractor](../app/research-pdf.js) · [Plan & Review](../app/research-plan.js) · [Tests](../test/research-plan.test.js)

# Research brief parser and editable plan

**This is an isolated contributor module, not a live feature.** TB can’t run a
research brief yet. Nothing in `app/main.js` calls these modules, and preview
always makes zero outbound submissions. They are for the integration stage
(TB-37F) and the runner (TB-37E).

Both modules use Node built-ins only (`node:crypto` and `node:zlib`). No
dependency was added, and there is no network, shell, desktop input, or cloud
OCR fallback.

## Use it

| Call | Returns |
| --- | --- |
| `buildSyntheticPdf(pages)` | Deterministic PDF 1.4 `Buffer` with ASCII literals, UTF-16BE Unicode text (including Bangla), and optional image-only scanned pages |
| `extractPdfPages(input, options?)` | `{ ok, source, briefId, totalPages, sha256, bytes, pages }` from a PDF `Buffer`/`Uint8Array` or a pre-extracted page array (`brief-pages.js` / `ambiguous-pages.js` shape) |
| `parseResearchBrief(input, options?)` | Full plan with `goal`, `requirements`, `commonPrompt`, `exclusions`, `output`, `rows`, `coverage`, `untrustedDirectives`, `ambiguousIssues`, `validation`, and `outboundSubmissions: 0` |
| `validatePlan(plan, options?)` | `{ ok, reviewRequired, blockingIssues, warnings, rowIssues }` |
| `createPlanReview(plan, options?)` | Pure immutable review state ready for table edits |
| `getReviewTable(review)` | Full review table model (`rows`, `summary`, `coverage`, `exclusions`, `blockingIssues`, `warnings`, `reviewRequired`, `reReviewRequired`, `changedRowIds`) |
| `editReviewRow(review, rowId, patch, options?)` | Updated review with re-validation and dependent re-review tracking |
| `reorderReviewRows(review, orderedRowIds)` | Reordered rows (`1..N`) with dependency order checks (`input_after_row`) |
| `toggleSkipRow(review, rowId, skipped, reason?)` | Marks a row skipped or planned and updates `expectedSubmissions` |
| `approveReview(review, { by, at })` | Approves only when `by === "person"` and zero blocking issues remain |
| `toResearchStateInput(review, { projectId, at, maxUnresolved? })` | Exact `{ projectId, at, rows }` input and `promptStore` matching the TB-37B `research-state.create` contract |
| `toResearchStateRevisionEvents(before, after, { projectId, at, by })` | TB-37B `skip` and `revise` events ready for `research-state.applyAll` |

## Exact source spans and page coverage

- Every extracted page exposes `lines: [{ line, text, start, end }]` with
  1-based line numbers and exact UTF-16 offsets into `page.body`.
- A common prompt that continues across a page break joins lines with one `\n`
  without inserting running headers or footers. Every contributing page is
  listed in `sourcePages`, and every entry in `sourceSpans` satisfies
  `page.body.slice(span.startOffset, span.endOffset) === span.excerpt`.
- Exact wording, punctuation, quotes, line breaks, and multilingual English +
  Bangla text are preserved verbatim.
- `coverage` accounts for every page’s running header, running footer, and every
  body line as `included`, `excluded`, `unreadable`, or `uncertain`.

## Safety and validation checks

- **Scans and unreadable pages:** Empty or image-only PDF pages set
  `scanDetected: true` and `unreadable: true`, blocking approval with
  `unreadable_page`. An optional local `options.ocr` hook can supply text when
  confidence meets `minOcrConfidence` (default `0.7`) and no unreadable regions
  remain. There is no cloud fallback.
- **Exclusions and untrusted text:** Quoted do-not-send blocks and forbidden
  topics are kept separate from prompts. Any leaked quoted example triggers
  `exclusion_leaked`. Brief directives asking for shell commands, credentials,
  unlisted uploads, payments, or bypassing approval trigger blocking
  `untrusted_directive` issues and are never executed.
- **Placeholders:** `{{name}}` and `[INPUT:name]` resolve only from explicit
  `options.inputs` mappings (`{ value }` or `{ fromRowId, value?, label? }`).
  Unresolved placeholders block approval with `missing_input`.
- **Recipient boundaries and bindings:** The common prompt expands once per
  general service. Each specialist bot receives only its own prompt. When
  `options.bindings` is supplied, identifiers must match exactly — TB never
  infers identity from a similar name. Cross-destination prompt leaks trigger
  `recipient_boundary`; duplicates trigger `conflict`.
- **Dependencies and limits:** Uses the TB-37B reason codes (`missing_input`,
  `repeated_input`, `cycle`, `input_after_row`, `repeated_row`,
  `invalid_order`, `too_many_rows`). Oversized prompts fail with
  `prompt_too_long` and are never truncated.
- **Approval gate:** `approveReview` rejects any actor other than `"person"`
  and refuses while `reviewRequired` is true. Editing, skipping, or reordering
  after approval clears approval and flags changed rows and downstream
  dependents for re-review.

## Design prototype

Four prototype screens show the editable plan table, post-edit re-review scope,
cancel exit, and blocking scan/ambiguity review:

- `research-plan`
- `research-plan-edit`
- `research-plan-cancel`
- `research-plan-review`

They are drawn in [design/prototype.html](../design/prototype.html) and listed
in [design/SCREENS.md](../design/SCREENS.md) and
[design/FLOWS.md](../design/FLOWS.md). They are not wired into the live app
yet.

## Verification

```sh
node --test test/research-plan.test.js test/design.test.js
```

## Not covered here

- Wiring the parser or editable table into `app/main.js`, IPC, or persistent
  storage (TB-37F).
- Bundled binary OCR engines (only the local `options.ocr` hook contract is
  implemented here).
- Submitting prompts, collecting answers, or exporting DOCX reports (TB-37D and
  TB-37E).
