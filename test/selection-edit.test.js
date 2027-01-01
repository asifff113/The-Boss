// TB-24. Edit selected content with a preview.
//
// Every document here is fictional text in test/fixtures/selection-edit, every
// expectation is hand written in expected.json, and nothing in this test opens
// a network socket, calls a provider, reads the screen or sends desktop input.
// The rewrite and translate functions passed to the module are fixed offline
// stubs defined below; they are not a model.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {
  SUPPORTED_EDITS,
  buildPreview,
  commit,
  createSelection,
  diffTokens,
  toChecklist,
  toTable,
  undo,
} = require("../app/selection-edit");

const FIXTURES = path.join(__dirname, "fixtures", "selection-edit");
const DOCS = JSON.parse(
  fs.readFileSync(path.join(FIXTURES, "documents.json"), "utf8"),
).documents;
const EXPECTED = JSON.parse(
  fs.readFileSync(path.join(FIXTURES, "expected.json"), "utf8"),
);

// Offline stand-ins for a model. Fixed strings, no calls of any kind.
const STUBS = {
  rewrite: (text) => (text === "আমি ভাত খাব" ? "আমি খাব" : `~${text}~`),
  translate: (text) =>
    text === "আমি ভাত খাব" ? "I will eat rice" : `en:${text}`,
};

function previewOf(name, edit, options) {
  const document = DOCS[name];
  const range = document.selections.lines || document.selections.all;
  return buildPreview(document.text, range, edit, options);
}

function codeOf(run) {
  try {
    run();
  } catch (error) {
    return error.code;
  }
  return null;
}

test("the fixture mixes Bangla and English and keeps formatting", () => {
  const { text } = DOCS.mixed;
  assert.match(text, /Buy milk and eggs/);
  assert.match(text, /আমি ভাত খাব/u);
  assert.match(DOCS.formatted.text, /^ {2}\* first item\n\n {2}2\) second/);
  assert.equal(SUPPORTED_EDITS.length, 4);
  assert.deepEqual([...SUPPORTED_EDITS].sort(), [
    "checklist",
    "rewrite",
    "table",
    "translate",
  ]);
});

test("an explicit selection must be inside the document and hold text", () => {
  const { text } = DOCS.mixed;
  assert.equal(createSelection(text, { start: 14, end: 53 }).text.length, 39);
  for (const bad of [
    { start: -1, end: 3 },
    { start: 3, end: 3 },
    { start: 3, end: 2 },
    { start: 0, end: text.length + 1 },
    { start: 0.5, end: 2 },
    undefined,
  ])
    assert.equal(
      codeOf(() => createSelection(text, bad)),
      "EInvalidSelection",
      JSON.stringify(bad),
    );
  assert.equal(
    codeOf(() => createSelection(text, { start: 13, end: 14 })),
    "EEmptySelection",
  );
});

test("a checklist keeps Bangla, English and the indentation", () => {
  const mixed = previewOf("mixed", "checklist");
  assert.equal(mixed.replacement, EXPECTED.checklist.mixedLines);
  assert.equal(mixed.changed, true);
  assert.equal(mixed.copyText, mixed.replacement);
  const formatted = previewOf("formatted", "checklist");
  assert.equal(formatted.replacement, EXPECTED.checklist.formatted);
  assert.equal(toChecklist("alpha"), "- [ ] alpha");
  assert.equal(
    codeOf(() => toChecklist("  \n\t\n")),
    "ETransformFailed",
  );
});

test("a table is extracted from tabs, pipes or aligned spaces", () => {
  assert.equal(previewOf("table", "table").replacement, EXPECTED.table.tabs);
  const pipes = buildPreview(
    DOCS.pipe.text,
    { start: 0, end: DOCS.pipe.text.length - 1 },
    "table",
  );
  assert.equal(pipes.replacement, EXPECTED.table.pipes);
  assert.equal(previewOf("spaced", "table").replacement, EXPECTED.table.spaces);
  // A ragged row and a single line are refused rather than guessed at.
  assert.equal(
    codeOf(() => previewOf("ragged", "table")),
    "ETransformFailed",
  );
  assert.equal(
    codeOf(() => previewOf("single", "table")),
    "ETransformFailed",
  );
});

test("rewrite and translate need a caller-supplied function", () => {
  for (const edit of ["rewrite", "translate"]) {
    assert.equal(
      codeOf(() => previewOf("mixed", edit)),
      "ETransformUnavailable",
    );
    assert.equal(
      codeOf(() => previewOf("mixed", edit, { [edit]: () => "   " })),
      "ETransformFailed",
    );
    assert.equal(
      codeOf(() => previewOf("mixed", edit, { [edit]: () => 7 })),
      "ETransformFailed",
    );
    assert.equal(
      codeOf(() =>
        previewOf("mixed", edit, {
          [edit]: () => {
            throw Error("offline stub refused");
          },
        }),
      ),
      "ETransformFailed",
    );
  }
  assert.equal(
    codeOf(() => previewOf("mixed", "summarize")),
    "EUnsupportedEdit",
  );
});

test("a mixed Bangla and English selection can be rewritten and translated", () => {
  const document = DOCS.mixed;
  const range = document.selections.bengali;
  assert.equal(document.text.slice(range.start, range.end), "আমি ভাত খাব");

  const rewrite = buildPreview(document.text, range, "rewrite", {
    rewrite: STUBS.rewrite,
  });
  assert.equal(rewrite.replacement, "আমি খাব");
  assert.equal(
    commit(document.text, rewrite).text,
    EXPECTED.mixedAfterBengaliRewrite,
  );

  const translate = buildPreview(document.text, range, "translate", {
    translate: STUBS.translate,
  });
  assert.equal(translate.replacement, "I will eat rice");
  assert.equal(
    commit(document.text, translate).text,
    EXPECTED.mixedAfterBengaliTranslate,
  );
});

test("the diff shows what changes and rebuilds the replacement exactly", () => {
  const preview = previewOf("mixed", "checklist");
  const kinds = new Set(preview.diff.map((part) => part.type));
  assert.ok(kinds.has("equal") && kinds.has("add"));
  // A translation that replaces a word removes it as well.
  const translated = buildPreview(
    DOCS.mixed.text,
    DOCS.mixed.selections.bengali,
    "translate",
    { translate: STUBS.translate },
  );
  assert.ok(translated.diff.some((part) => part.type === "remove"));
  const rebuilt = preview.diff
    .filter((part) => part.type !== "remove")
    .map((part) => part.text)
    .join("");
  assert.equal(rebuilt, preview.replacement);
  const original = preview.diff
    .filter((part) => part.type !== "add")
    .map((part) => part.text)
    .join("");
  assert.equal(original, preview.original);
  // A diff of one string against itself is a single equal part.
  assert.deepEqual(diffTokens("same text", "same text"), [
    { type: "equal", text: "same text" },
  ]);
});

test("copying the preview never changes the document", () => {
  const document = DOCS.mixed;
  const preview = previewOf("mixed", "checklist");
  assert.equal(typeof preview.copyText, "string");
  assert.equal(document.text, DOCS.mixed.text);
});

test("replace and undo restore the exact original", () => {
  const document = DOCS.mixed.text;
  const preview = previewOf("mixed", "checklist");
  const { text, record } = commit(document, preview);
  assert.equal(text, EXPECTED.mixedAfterChecklist);
  assert.notEqual(text, document);
  const restored = undo(text, record);
  assert.equal(restored.text, document);
  assert.equal(restored.record.undone, true);
  assert.equal(
    codeOf(() => undo(text, record)),
    "EAlreadyUndone",
  );
});

test("a failed replacement leaves the document untouched", () => {
  const document = DOCS.mixed.text;
  const preview = previewOf("mixed", "checklist");
  // The document moved on after the preview was built.
  const moved = document.replace("Rice 3 kg", "Rice 4 kg");
  assert.equal(
    codeOf(() => commit(moved, preview)),
    "ESelectionChanged",
  );
  assert.equal(moved, DOCS.mixed.text.replace("Rice 3 kg", "Rice 4 kg"));

  for (const broken of [
    null,
    { edit: "summarize", supported: false, replacement: "x" },
    { ...preview, edit: "summarize" },
    { ...preview, replacement: "   " },
    { ...preview, original: "something else" },
  ])
    assert.ok(
      ["EInvalidPreview", "EUnsupportedEdit", "ESelectionChanged"].includes(
        codeOf(() => commit(document, broken)),
      ),
    );
  assert.equal(
    codeOf(() => commit(document, preview)),
    null,
  );
});

test("undo is refused once the target has changed", () => {
  const document = DOCS.mixed.text;
  const preview = previewOf("mixed", "checklist");
  const { text, record } = commit(document, preview);
  for (const changed of [
    text + "extra",
    text.replace("Rice 3 kg", "Rice 9 kg"),
    text.slice(0, text.length - 1),
    text.slice(1),
  ]) {
    assert.equal(
      codeOf(() => undo(changed, record)),
      "ETargetChanged",
    );
    assert.equal(record.undone, false);
  }
  assert.equal(undo(text, record).text, document);
  assert.equal(
    codeOf(() => undo(text, {})),
    "EInvalidRecord",
  );
  assert.equal(
    codeOf(() => undo(text, null)),
    "EInvalidRecord",
  );
});
