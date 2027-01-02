# Edit selected content with a preview (TB-24)

`app/selection-edit.js` turns an explicit selection of text the caller already
has into a preview the person reviews before anything is replaced. It is a
pure, dependency-free module using Node built-ins only.

## What it does

- `createSelection(documentText, { start, end })` checks that the selection is
  inside the document and holds text. An empty or out-of-range selection is
  refused with `EInvalidSelection` or `EEmptySelection`.
- `buildPreview(documentText, selection, edit, options)` returns the original
  text, the replacement, a word-level `diff`, `copyText` for copying and a
  fingerprint of the document it was built from. It never changes the document.
- `applyTransform(name, text, options)` supports four edits: `checklist`,
  `rewrite`, `table` and `translate`.
- `commit(documentText, preview)` replaces the selection and returns the new
  text plus a local undo record.
- `undo(documentText, record)` restores the exact original text, and refuses
  with `ETargetChanged` when the target has changed since the edit.

`checklist` and `table` are purely local. `rewrite` and `translate` need a
model, so this module never chooses one: the caller must pass its own function
in `options.rewrite` or `options.translate`. Without one the edit is refused
with `ETransformUnavailable` and nothing is edited.

## What it deliberately does not do

- No screen reading, no desktop input, no keyboard or clipboard access, no
  file access, no network and no provider call. The caller supplies the text.
- No app wiring. This is the transform, diff, replace and undo contract that
  the desktop owner reviews before integration.
- No undo for an edit the module does not support: `commit` refuses an
  unsupported edit with `EUnsupportedEdit`.

## Safety rules

- A failed replacement leaves the document untouched. `commit` throws
  `ESelectionChanged` when the document or the selected text no longer matches
  the preview.
- Undo never discards an edit it did not make. It compares the current text
  with the fingerprint recorded at commit time and refuses when they differ.
- Undo records stay in memory in the caller's process. Nothing is stored on
  disk and nothing leaves the process.

## Fixtures and tests

`test/fixtures/selection-edit/documents.json` holds fictional text: a document
that mixes Bangla and English, indented and numbered list items, and tables
separated by tabs, pipes and aligned spaces. `expected.json` holds expectations
written by hand from the fixture text, not produced by the module under test.
`test/selection-edit.test.js` covers mixed Bangla and English, formatting,
changed selections, a failed replacement, and undo restoring the exact
original while the target is unchanged. The rewrite and translate functions in
the test are fixed offline stubs.

```sh
node --test test/selection-edit.test.js
```

## Deferred to a GitHub-hosted runner

Reading the real selection and sending the replacement to the target app are
desktop input. They were not attempted on a personal machine and need the
owner's review of this contract first.
