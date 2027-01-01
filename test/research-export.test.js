// TB-37D. Everything is synthetic: the answers are fictional, the "services" are
// names, the directory is disposable and nothing is submitted anywhere.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { buildDocx, readDocx, isDocx } = require("../app/research-docx");
const {
  exportProject,
  exportReport,
  retryExport,
  reportFileName,
} = require("../app/research-export");

function scratch(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "tb37d-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return directory;
}

const row = (over = {}) => ({
  rowId: "row-1",
  order: 1,
  label: "Qwen",
  identifier: "qwen",
  promptId: "prompt-common",
  revision: 1,
  mode: "Deep Research",
  sourcePages: [1, 2],
  status: "verified",
  ...over,
});

const answer = (over = {}) => ({
  title: "Synthetic report",
  blocks: [
    { type: "heading", level: 2, text: "Findings" },
    {
      type: "paragraph",
      text: "First finding.\nSecond line of the same paragraph.",
    },
    {
      type: "table",
      rows: [
        ["Item", "Value"],
        ["Alpha", "1"],
        ["Beta", "2"],
      ],
    },
    { type: "paragraph", text: "Last paragraph of the answer." },
  ],
  links: [{ text: "Example source", url: "https://example.invalid/source" }],
  ...over,
});

test("a built document is a real package and reopens with the same content", () => {
  const data = buildDocx([
    { type: "heading", level: 1, text: "Title" },
    { type: "paragraph", text: "Body" },
  ]);
  assert.ok(isDocx(data));
  assert.equal(
    data.readUInt32LE(0),
    0x04034b50,
    "starts with a zip entry header",
  );
  assert.notEqual(data.subarray(0, 2).toString("utf8"), "PK-not-a-docx");
  const read = readDocx(data);
  assert.deepEqual(read.headings, [{ level: 1, text: "Title" }]);
  assert.deepEqual(read.paragraphs, ["Body"]);
  assert.equal(read.lastParagraph, "Body");
  assert.ok(read.parts.includes("word/document.xml"));
});

test("plain text renamed to .docx is refused", () => {
  assert.equal(isDocx(Buffer.from("just some text\n", "utf8")), false);
  assert.throws(
    () => readDocx(Buffer.from("just some text\n", "utf8")),
    /Not a Word document/,
  );
  assert.throws(() => readDocx(Buffer.from("PK")), /Not a Word document/);
});

test("a damaged package entry fails its checksum", () => {
  const data = Buffer.from(buildDocx([{ type: "paragraph", text: "Body" }]));
  const at = data.indexOf(Buffer.from("word/document.xml", "utf8")) + 20;
  data[at] = data[at] ^ 0xff;
  assert.throws(() => readDocx(data), /checksum|Not a Word document/);
});

test("headings, tables, last paragraph and links survive a reopen", () => {
  const data = buildDocx(
    answer().blocks.concat([{ type: "heading", level: 2, text: "Sources" }]),
  );
  const read = readDocx(data);
  assert.deepEqual(read.headings, [
    { level: 2, text: "Findings" },
    { level: 2, text: "Sources" },
  ]);
  assert.deepEqual(read.tables, [
    [
      ["Item", "Value"],
      ["Alpha", "1"],
      ["Beta", "2"],
    ],
  ]);
  assert.equal(
    read.paragraphs[0],
    "First finding.\nSecond line of the same paragraph.",
  );
  assert.equal(read.lastParagraph, "Last paragraph of the answer.");
});

test("a paragraph keeps characters that would break XML", () => {
  const text = `Angle < & "quote" 'apostrophe' — বাংলা αβγ`;
  const read = readDocx(buildDocx([{ type: "paragraph", text }]));
  assert.equal(read.paragraphs[0], text);
});

test("hyperlinks are stored as external relationships and read back", () => {
  const data = buildDocx([
    {
      type: "paragraph",
      runs: [
        "See ",
        { text: "the source", url: "https://example.invalid/a?b=1&c=2" },
      ],
    },
  ]);
  const read = readDocx(data);
  assert.deepEqual(read.links, [
    { text: "the source", url: "https://example.invalid/a?b=1&c=2" },
  ]);
  assert.equal(read.paragraphs[0], "See the source");
});

test("file names are numbered in plan order and use safe characters", () => {
  assert.equal(reportFileName(row()), "01-qwen-prompt-common-r1.docx");
  assert.equal(
    reportFileName(
      row({
        order: 12,
        identifier: "../etc/passwd",
        promptId: "p: 1/2",
        revision: 3,
      }),
    ),
    "12-etc-passwd-p-1-2-r3.docx",
  );
});

test("an existing file is never overwritten", (t) => {
  const directory = scratch(t);
  const first = exportReport({ directory, row: row(), answer: answer() });
  const second = exportReport({ directory, row: row(), answer: answer() });
  assert.equal(path.basename(first.file), "01-qwen-prompt-common-r1.docx");
  assert.equal(path.basename(second.file), "01-qwen-prompt-common-r1-2.docx");
  assert.ok(fs.existsSync(first.file) && fs.existsSync(second.file));
});

test("an exported report reopens with the answer's own content", (t) => {
  const directory = scratch(t);
  const result = exportReport({ directory, row: row(), answer: answer() });
  assert.equal(result.ok, true);
  const read = readDocx(fs.readFileSync(result.file));
  assert.equal(read.headings[0].text, "Synthetic report");
  assert.deepEqual(read.tables[0][0], ["Field", "Value"]);
  assert.equal(read.tables[0][1][1], "Qwen");
  assert.equal(read.lastParagraph, "Example source");
  assert.deepEqual(read.links, [
    { text: "Example source", url: "https://example.invalid/source" },
  ]);
});

test("a failing export is reported and never becomes another send", (t) => {
  const directory = scratch(t);
  const result = exportReport({
    directory,
    row: row(),
    answer: answer({ blocks: [{ type: "table", rows: [] }] }),
  });
  assert.equal(result.ok, false);
  assert.equal(result.resubmitted, false);
  assert.match(result.reason, /at least one row/);
  assert.deepEqual(
    fs.readdirSync(directory),
    [],
    "nothing partial is left behind",
  );

  const fixed = retryExport({
    directory,
    row: row(),
    answer: answer({
      blocks: [{ type: "paragraph", text: "Recovered answer." }],
      links: [],
    }),
  });
  assert.equal(fixed.ok, true);
  assert.equal(
    readDocx(fs.readFileSync(fixed.file)).lastParagraph,
    "Recovered answer.",
  );
});

test("the whole project writes reports, a linked index and a manifest", (t) => {
  const directory = scratch(t);
  const rows = [
    row({ rowId: "row-1", order: 1, label: "Qwen", identifier: "qwen" }),
    row({ rowId: "row-2", order: 2, label: "Claude", identifier: "claude" }),
    row({
      rowId: "row-5",
      order: 5,
      label: "Grok",
      identifier: "grok",
      status: "skipped",
    }),
  ];
  const answers = {
    "row-1": answer(),
    "row-2": answer({ title: "Second synthetic report" }),
  };
  const project = {
    projectId: "tb37d-test",
    title: "Synthetic topic",
    folder: directory,
  };
  const result = exportProject({ directory, project, rows, answers });

  assert.equal(result.ok, true);
  assert.deepEqual(
    result.entries.map((entry) => [entry.rowId, entry.status]),
    [
      ["row-1", "verified"],
      ["row-2", "verified"],
      ["row-5", "skipped"],
    ],
  );
  const names = fs.readdirSync(directory).sort();
  assert.deepEqual(names, [
    "01-qwen-prompt-common-r1.docx",
    "02-claude-prompt-common-r1.docx",
    "Index.docx",
    "manifest.json",
  ]);

  const index = readDocx(fs.readFileSync(path.join(directory, "Index.docx")));
  assert.equal(index.headings[0].text, "Synthetic topic index");
  assert.deepEqual(
    index.links.map((link) => link.url),
    [
      "01-qwen-prompt-common-r1.docx",
      "02-claude-prompt-common-r1.docx",
      "missing",
    ],
  );
  assert.equal(index.paragraphs.at(-1), `Project folder: ${directory}`);
  assert.match(index.paragraphs.at(-2), /row-5: skipped/);

  const manifest = JSON.parse(
    fs.readFileSync(path.join(directory, "manifest.json"), "utf8"),
  );
  assert.equal(manifest.simulated, true);
  assert.equal(manifest.entries.length, 3);
  assert.equal(manifest.entries[2].file, null);
  assert.equal(JSON.stringify(manifest).includes("account"), false);
});

test("a row with no saved answer is listed as incomplete, not as a pass", (t) => {
  const directory = scratch(t);
  const result = exportProject({
    directory,
    project: { projectId: "tb37d-test" },
    rows: [row({ rowId: "row-3", status: "submitted" })],
    answers: {},
  });
  assert.equal(result.ok, false);
  assert.equal(result.entries[0].status, "incomplete");
  assert.equal(result.entries[0].fileName, null);
});

test("exportProject refuses a missing directory or project", () => {
  assert.throws(
    () => exportProject({ project: { projectId: "p" }, rows: [] }),
    /directory/,
  );
  assert.throws(() => exportProject({ directory: "x", rows: [] }), /projectId/);
});

test("two exports of the same content are byte-identical", (t) => {
  const directory = scratch(t);
  const first = buildDocx(answer().blocks);
  const second = buildDocx(answer().blocks);
  assert.equal(Buffer.compare(first, second), 0);
  assert.ok(fs.existsSync(directory));
});

test("an unknown block type is refused instead of being silently dropped", () => {
  assert.throws(
    () => buildDocx([{ type: "image", text: "x" }]),
    /Unknown block type/,
  );
  assert.throws(() => buildDocx([]), /at least one block/);
  assert.throws(
    () => buildDocx([{ type: "paragraph", runs: [{ text: 1, url: 2 }] }]),
    /run must be text/,
  );
});
