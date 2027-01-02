// TB-24. Edit selected content with a preview.
//
// Everything here is local and dependency free. The caller supplies the whole
// document text it already has permission to read, plus the offsets of the
// user's explicit selection. Nothing in this module reads the screen, sends
// desktop input, opens a network socket or calls a provider.
//
// A rewrite or a translation needs a model, so this module never chooses one.
// The caller must pass its own function for those two transforms; without one
// the transform is refused with `ETransformUnavailable` and the document is
// left untouched. The two purely local transforms, a checklist and a table,
// need no function at all.
//
// Nothing is written to the document until `commit` is called, and every
// commit produces an undo record. An undo restores the exact original text
// only while the target is unchanged; once the document differs from what was
// committed, the undo is refused with `ETargetChanged` rather than guessing.
const { createHash } = require("node:crypto");

const SUPPORTED_EDITS = ["checklist", "rewrite", "table", "translate"];

function fail(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function fingerprint(text) {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

// --- selection -------------------------------------------------------------

// A selection is { start, end } in UTF-16 code units of the document text.
function createSelection(documentText, selection) {
  if (typeof documentText !== "string")
    throw fail("EInvalidDocument", "The document must be a string.");
  if (!selection || typeof selection !== "object")
    throw fail("EInvalidSelection", "A selection needs a start and an end.");
  const { start, end } = selection;
  if (
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    end > documentText.length ||
    start >= end
  )
    throw fail("EInvalidSelection", "The selection is outside the document.");
  const text = documentText.slice(start, end);
  if (!text.trim())
    throw fail("EEmptySelection", "Select some text before editing it.");
  return { start, end, text };
}

// --- transforms ------------------------------------------------------------

const LIST_MARKER = /^[ \t]*(?:[-*+][ \t]+|\d+[.)][ \t]+|\[[ xX]\][ \t]+)/;

function toChecklist(text) {
  if (typeof text !== "string")
    throw fail("ETransformFailed", "The transform needs text.");
  const lines = text.split("\n");
  const items = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    const indent = /^[ \t]*/.exec(line)[0];
    items.push(`${indent}- [ ] ${line.replace(LIST_MARKER, "").trim()}`);
  }
  if (!items.length)
    throw fail(
      "ETransformFailed",
      "There is nothing to turn into a checklist.",
    );
  return items.join("\n");
}

function splitRow(line, delimiter) {
  // Runs of two or more spaces are one column separator, so the empty cells
  // between single spaces are not columns.
  const cells =
    delimiter === " "
      ? line.split(/ {2,}/).map((cell) => cell.trim())
      : line.split(delimiter).map((cell) => cell.trim());
  if (delimiter !== " ") {
    while (cells.length && cells[0] === "") cells.shift();
    while (cells.length && cells.at(-1) === "") cells.pop();
  }
  return cells;
}

function detectDelimiter(lines) {
  if (lines.every((line) => line.includes("\t"))) return "\t";
  if (lines.every((line) => line.includes("|"))) return "|";
  if (lines.every((line) => / {2,}\S/.test(line))) return " ";
  return null;
}

function toTable(text) {
  if (typeof text !== "string")
    throw fail("ETransformFailed", "The transform needs text.");
  const lines = text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length < 2)
    throw fail("ETransformFailed", "A table needs at least two lines.");
  const delimiter = detectDelimiter(lines);
  if (!delimiter)
    throw fail(
      "ETransformFailed",
      "The lines do not share a column separator.",
    );
  const rows = lines.map((line) => splitRow(line, delimiter));
  const width = rows[0].length;
  if (width < 2 || rows.some((row) => row.length !== width))
    throw fail("ETransformFailed", "The lines do not share a column count.");
  const render = (row) =>
    `| ${row.map((cell) => cell.replaceAll("|", "\\|")).join(" | ")} |`;
  return [
    render(rows[0]),
    `| ${rows[0].map(() => "---").join(" | ")} |`,
    ...rows.slice(1).map(render),
  ].join("\n");
}

function runSupplied(kind, text, options) {
  const supplied = options && options[kind];
  if (typeof supplied !== "function")
    throw fail(
      "ETransformUnavailable",
      `A ${kind} transform needs a caller-supplied function. Nothing was edited.`,
    );
  let result;
  try {
    result = supplied(text, options);
  } catch (cause) {
    throw fail(
      "ETransformFailed",
      `The ${kind} transform failed: ${cause && cause.message ? cause.message : cause}`,
    );
  }
  if (typeof result !== "string")
    throw fail("ETransformFailed", `The ${kind} transform returned no text.`);
  if (!result.trim())
    throw fail("ETransformFailed", `The ${kind} transform returned nothing.`);
  return result;
}

// `options` may carry `rewrite` and `translate` functions. They are the only
// seam to a model and they are never installed by this module.
function applyTransform(name, text, options = {}) {
  if (!SUPPORTED_EDITS.includes(name))
    throw fail("EUnsupportedEdit", `${name} is not a supported edit.`);
  if (typeof text !== "string")
    throw fail("ETransformFailed", "The transform needs text.");
  if (name === "checklist") return toChecklist(text);
  if (name === "table") return toTable(text);
  return runSupplied(name, text, options);
}

// --- diff ------------------------------------------------------------------

function tokenize(text) {
  return text.match(/\s+|\S+/g) || [];
}

// A word-level diff that keeps every whitespace run, so applying the added
// tokens back reproduces the replacement exactly.
function diffTokens(before, after) {
  const a = tokenize(before);
  const b = tokenize(after);
  const table = Array.from(
    { length: a.length + 1 },
    () => new Uint32Array(b.length + 1),
  );
  for (let i = a.length - 1; i >= 0; i -= 1)
    for (let j = b.length - 1; j >= 0; j -= 1)
      table[i][j] =
        a[i] === b[j]
          ? table[i + 1][j + 1] + 1
          : Math.max(table[i + 1][j], table[i][j + 1]);
  const parts = [];
  const push = (type, text) => {
    const last = parts.at(-1);
    if (last && last.type === type) last.text += text;
    else parts.push({ type, text });
  };
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      push("equal", a[i]);
      i += 1;
      j += 1;
    } else if (table[i + 1][j] >= table[i][j + 1]) {
      push("remove", a[i]);
      i += 1;
    } else {
      push("add", b[j]);
      j += 1;
    }
  }
  while (i < a.length) push("remove", a[i++]);
  while (j < b.length) push("add", b[j++]);
  return parts;
}

// --- preview ---------------------------------------------------------------

// Builds the preview a person reviews before anything is replaced. The
// preview remembers the document it was built from, so a later commit can
// refuse a document that moved on.
function buildPreview(documentText, selection, name, options = {}) {
  const range = createSelection(documentText, selection);
  const replacement = applyTransform(name, range.text, options);
  const diff = diffTokens(range.text, replacement);
  const changed = diff.some((part) => part.type !== "equal");
  return {
    edit: name,
    supported: SUPPORTED_EDITS.includes(name),
    start: range.start,
    end: range.end,
    original: range.text,
    replacement,
    diff,
    changed,
    copyText: replacement,
    documentFingerprint: fingerprint(documentText),
  };
}

// --- commit and undo -------------------------------------------------------

// Replaces the selection in `documentText` with the reviewed replacement.
// A failed replacement leaves the document alone and throws.
function commit(documentText, preview) {
  if (typeof documentText !== "string")
    throw fail("EInvalidDocument", "The document must be a string.");
  if (!preview || typeof preview !== "object")
    throw fail("EInvalidPreview", "A preview is required before replacing.");
  if (!preview.supported || !SUPPORTED_EDITS.includes(preview.edit))
    throw fail("EUnsupportedEdit", `${preview.edit} is not a supported edit.`);
  if (typeof preview.replacement !== "string" || !preview.replacement.trim())
    throw fail("EInvalidPreview", "The preview has no replacement text.");
  if (fingerprint(documentText) !== preview.documentFingerprint)
    throw fail(
      "ESelectionChanged",
      "The document changed since the preview. Nothing was replaced.",
    );
  const range = createSelection(documentText, preview);
  if (range.text !== preview.original)
    throw fail(
      "ESelectionChanged",
      "The selection no longer holds the reviewed text. Nothing was replaced.",
    );
  const text =
    documentText.slice(0, preview.start) +
    preview.replacement +
    documentText.slice(preview.end);
  const record = {
    edit: preview.edit,
    start: preview.start,
    end: preview.end,
    original: preview.original,
    replacement: preview.replacement,
    documentBefore: documentText,
    documentAfter: text,
    fingerprintAfter: fingerprint(text),
    undone: false,
  };
  return { text, record };
}

// Restores the exact original text. It refuses when the target has changed
// since the commit, so an undo can never discard an edit it did not make.
function undo(documentText, record) {
  if (typeof documentText !== "string")
    throw fail("EInvalidDocument", "The document must be a string.");
  if (!record || typeof record !== "object")
    throw fail("EInvalidRecord", "An undo record is required.");
  if (
    typeof record.fingerprintAfter !== "string" ||
    typeof record.original !== "string" ||
    typeof record.replacement !== "string" ||
    !Number.isInteger(record.start)
  )
    throw fail("EInvalidRecord", "The undo record is incomplete.");
  if (record.undone)
    throw fail("EAlreadyUndone", "This edit was already undone.");
  if (fingerprint(documentText) !== record.fingerprintAfter)
    throw fail(
      "ETargetChanged",
      "The target changed after the edit. Nothing was restored.",
    );
  const expected = record.documentBefore;
  const current = documentText;
  if (
    current.slice(record.start, record.start + record.replacement.length) !==
    record.replacement
  )
    throw fail(
      "ETargetChanged",
      "The replaced text is no longer in place. Nothing was restored.",
    );
  const text =
    expected.slice(0, record.start) +
    record.original +
    expected.slice(record.start + record.original.length);
  if (text !== expected)
    throw fail("ETargetChanged", "The original could not be restored exactly.");
  record.undone = true;
  return { text, record };
}

module.exports = {
  SUPPORTED_EDITS,
  applyTransform,
  buildPreview,
  commit,
  createSelection,
  diffTokens,
  fingerprint,
  toChecklist,
  toTable,
  undo,
};
