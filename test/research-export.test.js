// TB-37D. Everything is synthetic: the answers are fictional, the "services" are
// names, the directory is disposable and nothing is submitted anywhere.
//
// The strict XML and ZIP readers in this file are written independently of
// app/research-docx.js so a document is never accepted only by the reader that
// produced it.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");
const {
  buildDocx,
  buildDocxWithReport,
  readDocx,
  isDocx,
} = require("../app/research-docx");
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
  rowId: "row-1",
  revision: 1,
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

/* ------------------------------------------------------------------ *
 * Independent package and XML readers.
 * ------------------------------------------------------------------ */

function independentUnzip(buffer) {
  assert.ok(Buffer.isBuffer(buffer), "a buffer is required");
  let end = -1;
  for (let at = buffer.length - 22; at >= 0; at -= 1) {
    if (buffer.readUInt32LE(at) === 0x06054b50) {
      end = at;
      break;
    }
  }
  assert.ok(end >= 0, "no end-of-central-directory record");
  const count = buffer.readUInt16LE(end + 10);
  const directoryAt = buffer.readUInt32LE(end + 16);
  const entries = new Map();
  for (let index = 0; index < count; index += 1) {
    const at = directoryAt + index * 0; // recomputed below
    assert.ok(at >= 0);
  }
  // Walk the directory from its real position; the record size varies.
  let at = directoryAt;
  for (let index = 0; index < count; index += 1) {
    assert.equal(
      buffer.readUInt32LE(at),
      0x02014b50,
      "a central directory signature",
    );
    const method = buffer.readUInt16LE(at + 10);
    const crc = buffer.readUInt32LE(at + 16);
    const size = buffer.readUInt32LE(at + 24);
    const nameLength = buffer.readUInt16LE(at + 28);
    const extraLength = buffer.readUInt16LE(at + 30);
    const commentLength = buffer.readUInt16LE(at + 32);
    const start = buffer.readUInt32LE(at + 42);
    const name = buffer.toString("utf8", at + 46, at + 46 + nameLength);
    assert.equal(buffer.readUInt32LE(start), 0x04034b50, "a local header");
    const localName = buffer.readUInt16LE(start + 26);
    const localExtra = buffer.readUInt16LE(start + 28);
    const from = start + 30 + localName + localExtra;
    const raw = buffer.subarray(from, from + size);
    const data = method === 0 ? Buffer.from(raw) : zlib.inflateRawSync(raw);
    assert.equal(zlib.crc32(data), crc, `${name} fails its CRC`);
    entries.set(name, data);
    at += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

const XML_CHARACTER = (codePoint) =>
  codePoint === 0x9 ||
  codePoint === 0xa ||
  codePoint === 0xd ||
  (codePoint >= 0x20 && codePoint <= 0xd7ff) ||
  (codePoint >= 0xe000 && codePoint <= 0xfffd) ||
  (codePoint >= 0x10000 && codePoint <= 0x10ffff);

/** A small, independent XML 1.0 well-formedness reader. */
function independentParse(xml) {
  for (const character of xml) {
    assert.ok(
      XML_CHARACTER(character.codePointAt(0)),
      `character U+${character
        .codePointAt(0)
        .toString(16)
        .toUpperCase()
        .padStart(4, "0")} is not allowed in XML 1.0`,
    );
  }
  const stack = [];
  let roots = 0;
  let at = 0;
  const nextTag = (from) => {
    let quote = null;
    for (let index = from; index < xml.length; index += 1) {
      const character = xml[index];
      if (quote) {
        if (character === quote) quote = null;
      } else if (character === '"' || character === "'") quote = character;
      else if (character === ">") return index;
    }
    return -1;
  };
  while (at < xml.length) {
    const open = xml.indexOf("<", at);
    if (open < 0) {
      assert.ok(!xml.slice(at).includes("]]>"), "unescaped ]]>");
      break;
    }
    const text = xml.slice(at, open);
    assert.ok(!text.includes("]]>"), "unescaped ]]>");
    for (const match of text.matchAll(/&([^;]*);?/g)) {
      const body = match[1];
      const known =
        ["amp", "lt", "gt", "quot", "apos"].includes(body) ||
        /^#[0-9]+$/.test(body) ||
        /^#x[0-9a-f]+$/i.test(body);
      assert.ok(known && match[0].endsWith(";"), `bad entity &${body};`);
    }
    if (xml.startsWith("<?", open)) {
      const end = xml.indexOf("?>", open);
      assert.ok(end > 0, "unterminated processing instruction");
      at = end + 2;
      continue;
    }
    if (xml.startsWith("<!--", open)) {
      const end = xml.indexOf("-->", open);
      assert.ok(end > 0, "unterminated comment");
      at = end + 3;
      continue;
    }
    const close = nextTag(open + 1);
    assert.ok(close > 0, "unterminated tag");
    const tag = xml.slice(open + 1, close);
    if (tag.startsWith("/")) {
      assert.equal(stack.pop(), tag.slice(1).trim(), "a matching end tag");
    } else {
      const selfClosing = tag.endsWith("/");
      const body = selfClosing ? tag.slice(0, -1) : tag;
      const name = /^[\w:.-]+/.exec(body)[0];
      const attributes = body.slice(name.length);
      const seen = new Set();
      for (const match of attributes.matchAll(
        /([\w:.-]+)\s*=\s*("([^"]*)"|'([^']*)')/g,
      )) {
        assert.ok(!seen.has(match[1]), `repeated attribute ${match[1]}`);
        seen.add(match[1]);
        const value = match[3] === undefined ? match[4] : match[3];
        assert.ok(!value.includes("<"), "unescaped < in an attribute");
      }
      if (stack.length === 0) roots += 1;
      if (!selfClosing) stack.push(name);
    }
    at = close + 1;
  }
  assert.equal(stack.length, 0, "every element is closed");
  assert.equal(roots, 1, "exactly one root element");
  return true;
}

/** Read every XML part of a package with the independent readers. */
function independentlyValid(buffer) {
  const files = independentUnzip(buffer);
  for (const name of [
    "[Content_Types].xml",
    "_rels/.rels",
    "word/document.xml",
    "word/_rels/document.xml.rels",
    "word/styles.xml",
  ]) {
    assert.ok(files.has(name), `${name} is missing`);
  }
  for (const [name, data] of files) {
    if (name.endsWith(".xml") || name.endsWith(".rels")) {
      independentParse(data.toString("utf8"));
    }
  }
  return files;
}

/* ------------------------------------------------------------------ *
 * Existing behaviour.
 * ------------------------------------------------------------------ */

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
  const second = exportReport({
    directory,
    row: row(),
    answer: answer({ title: "A different report" }),
  });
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
    answer: answer({
      blocks: [
        { type: "paragraph", text: "A saved answer." },
        { type: "image", text: "an unsupported block" },
      ],
    }),
  });
  assert.equal(result.ok, false);
  assert.equal(result.resubmitted, false);
  assert.match(result.reason, /Unknown block type/);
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
    "row-2": answer({
      rowId: "row-2",
      title: "Second synthetic report",
    }),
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
    ["01-qwen-prompt-common-r1.docx", "02-claude-prompt-common-r1.docx"],
    "a skipped row gets no link",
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
  assert.equal(result.entries[0].exportStatus, "no-answer");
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

/* ------------------------------------------------------------------ *
 * 1. Invalid DOCX and XML.
 * ------------------------------------------------------------------ */

test("characters XML 1.0 forbids are removed and reported", () => {
  const built = buildDocxWithReport([
    { type: "paragraph", text: "before\u000bafter\u0000end\u0001tail" },
  ]);
  assert.deepEqual(built.sanitized, [
    { codePoint: "U+0000", count: 1 },
    { codePoint: "U+0001", count: 1 },
    { codePoint: "U+000B", count: 1 },
  ]);
  const read = readDocx(built.data);
  assert.equal(read.paragraphs[0], "beforeafterendtail");
  independentlyValid(built.data);
});

test("an exported report never carries a forbidden character", (t) => {
  const directory = scratch(t);
  const result = exportReport({
    directory,
    row: row(),
    answer: answer({
      blocks: [{ type: "paragraph", text: "line\u000bbreak \u0000 here" }],
      links: [],
    }),
  });
  assert.equal(result.ok, true);
  assert.deepEqual(result.sanitized, [
    { codePoint: "U+0000", count: 1 },
    { codePoint: "U+000B", count: 1 },
  ]);
  const bytes = fs.readFileSync(result.file);
  independentlyValid(bytes);
  assert.equal(readDocx(bytes).paragraphs.at(-1), "linebreak  here");
  assert.equal(result.fileVerified.value, true);
});

test("the independent readers reject a package with a forbidden character", () => {
  const good = buildDocx([{ type: "paragraph", text: "clean" }]);
  const files = independentUnzip(good);
  const broken = Buffer.from(
    files
      .get("word/document.xml")
      .toString("utf8")
      .replace("clean", "cl\u000bean"),
    "utf8",
  );
  assert.throws(() => independentParse(broken.toString("utf8")), /U\+000B/);
});

test("a corrupt package is refused by readDocx instead of being read", () => {
  const good = buildDocx([{ type: "paragraph", text: "clean" }]);
  const files = independentUnzip(good);
  const document = files
    .get("word/document.xml")
    .toString("utf8")
    .replace("clean", "cl\u000bean");
  // Rebuild the package with an invalid document part, using the module's own
  // writer through a block that is later corrupted in place.
  const repacked = repack(files, "word/document.xml", Buffer.from(document));
  assert.equal(isDocx(repacked), false);
  assert.throws(() => readDocx(repacked), /Invalid XML/);
});

function repack(files, name, data) {
  const entries = [...files.entries()].map(([part, bytes]) => ({
    name: part,
    data: part === name ? data : bytes,
  }));
  const local = [];
  const central = [];
  let offset = 0;
  for (const entry of entries) {
    const nameBuffer = Buffer.from(entry.name, "utf8");
    const crc = zlib.crc32(entry.data);
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt16LE(20, 4);
    header.writeUInt32LE(crc, 14);
    header.writeUInt32LE(entry.data.length, 18);
    header.writeUInt32LE(entry.data.length, 22);
    header.writeUInt16LE(nameBuffer.length, 26);
    local.push(header, nameBuffer, entry.data);
    const record = Buffer.alloc(46);
    record.writeUInt32LE(0x02014b50, 0);
    record.writeUInt16LE(20, 4);
    record.writeUInt16LE(20, 6);
    record.writeUInt16LE(0, 8);
    record.writeUInt16LE(0, 10);
    record.writeUInt32LE(crc, 16);
    record.writeUInt32LE(entry.data.length, 20);
    record.writeUInt32LE(entry.data.length, 24);
    record.writeUInt16LE(nameBuffer.length, 28);
    record.writeUInt32LE(offset, 42);
    central.push(record, nameBuffer);
    offset += 30 + nameBuffer.length + entry.data.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, directory, end]);
}

test("Bengali, English and Unicode content survive an export", (t) => {
  const directory = scratch(t);
  const text = "বাংলা ভাষা — English — Ελληνικά — 日本語 — 😀 — naïve";
  const result = exportReport({
    directory,
    row: row(),
    answer: answer({
      blocks: [
        { type: "heading", level: 2, text: "বাংলা শিরোনাম" },
        { type: "paragraph", text },
        {
          type: "table",
          rows: [
            ["ভাষা", "মান"],
            ["বাংলা", "১০০"],
          ],
        },
      ],
      links: [],
    }),
  });
  assert.equal(result.ok, true);
  assert.deepEqual(result.sanitized, []);
  const bytes = fs.readFileSync(result.file);
  independentlyValid(bytes);
  const read = readDocx(bytes);
  assert.equal(read.headings[1].text, "বাংলা শিরোনাম");
  assert.equal(read.paragraphs.at(-1), text);
  assert.deepEqual(read.tables.at(-1), [
    ["ভাষা", "মান"],
    ["বাংলা", "১০০"],
  ]);
});

test("a long answer is exported whole", (t) => {
  const directory = scratch(t);
  const long = "word ".repeat(20000).trim();
  const result = exportReport({
    directory,
    row: row(),
    answer: answer({
      blocks: [{ type: "paragraph", text: long }],
      links: [],
    }),
  });
  assert.equal(result.ok, true);
  const read = readDocx(fs.readFileSync(result.file));
  assert.equal(read.paragraphs.at(-1).length, long.length);
  assert.equal(read.paragraphs.at(-1), long);
  independentlyValid(fs.readFileSync(result.file));
});

/* ------------------------------------------------------------------ *
 * 2. Research status is never changed by an export.
 * ------------------------------------------------------------------ */

test("an export keeps the row's own research status", (t) => {
  const directory = scratch(t);
  for (const status of [
    "planned",
    "approved",
    "uncertain",
    "submitted",
    "collected",
    "blocked",
    "cancelled",
  ]) {
    const result = exportProject({
      directory,
      project: { projectId: "tb37d-status" },
      rows: [row({ rowId: `row-${status}`, status })],
      answers: { [`row-${status}`]: answer({ rowId: `row-${status}` }) },
      writeIndex: false,
    });
    assert.equal(result.entries[0].status, status, `${status} is preserved`);
    assert.equal(result.entries[0].exportStatus, "exported");
    assert.notEqual(result.entries[0].status, "verified");
  }
});

test("a skipped row stays skipped and gets no report", (t) => {
  const directory = scratch(t);
  const result = exportProject({
    directory,
    project: { projectId: "tb37d-skipped" },
    rows: [row({ rowId: "row-9", status: "skipped" })],
    answers: { "row-9": answer({ rowId: "row-9" }) },
    writeIndex: false,
  });
  assert.equal(result.ok, true);
  assert.equal(result.entries[0].status, "skipped");
  assert.equal(result.entries[0].exportStatus, "skipped");
  assert.equal(result.entries[0].fileName, null);
  assert.deepEqual(fs.readdirSync(directory), []);
});

/* ------------------------------------------------------------------ *
 * 3. Stale answers and revision mismatches.
 * ------------------------------------------------------------------ */

test("an answer for another row is refused", (t) => {
  const directory = scratch(t);
  const result = exportReport({
    directory,
    row: row({ rowId: "row-2" }),
    answer: answer({ rowId: "row-1" }),
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, "identity_mismatch");
  assert.match(result.reason, /row-1/);
  assert.deepEqual(fs.readdirSync(directory), []);
});

test("an answer without identity evidence is refused", (t) => {
  const directory = scratch(t);
  const noRow = exportReport({
    directory,
    row: row(),
    answer: answer({ rowId: undefined }),
  });
  assert.equal(noRow.ok, false);
  assert.equal(noRow.code, "identity_mismatch");
  const noRevision = exportReport({
    directory,
    row: row(),
    answer: answer({ revision: undefined }),
  });
  assert.equal(noRevision.ok, false);
  assert.equal(noRevision.code, "identity_mismatch");
  const noRowId = exportReport({
    directory,
    row: row({ rowId: "" }),
    answer: answer({ rowId: "" }),
  });
  assert.equal(noRowId.ok, false);
  assert.deepEqual(fs.readdirSync(directory), []);
});

test("a stale answer is never written under a newer revision's name", (t) => {
  const directory = scratch(t);
  const result = exportReport({
    directory,
    row: row({ revision: 2 }),
    answer: answer({ revision: 1 }),
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, "identity_mismatch");
  assert.match(result.reason, /revision 1/);
  assert.deepEqual(fs.readdirSync(directory), []);

  const current = exportReport({
    directory,
    row: row({ revision: 2 }),
    answer: answer({ revision: 2 }),
  });
  assert.equal(current.ok, true);
  assert.equal(path.basename(current.file), "01-qwen-prompt-common-r2.docx");
});

test("an empty answer block list is never exported as a success", (t) => {
  const directory = scratch(t);
  for (const blocks of [
    [],
    [{ type: "paragraph", text: "" }],
    [{ type: "paragraph", runs: [] }],
    [{ type: "paragraph", runs: [{ text: "", url: "https://a.invalid" }] }],
  ]) {
    const result = exportReport({
      directory,
      row: row(),
      answer: answer({ blocks, links: [] }),
    });
    assert.equal(result.ok, false, JSON.stringify(blocks));
    assert.equal(result.code, "empty_answer");
    assert.equal(result.fileVerified.value, false);
  }
  assert.deepEqual(fs.readdirSync(directory), []);
});

test("a malformed saved result is refused", (t) => {
  const directory = scratch(t);
  const result = exportReport({
    directory,
    row: row(),
    answer: answer({ result: { ref: "answer-1", sha256: "nope", bytes: 1 } }),
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, "identity_mismatch");
  assert.deepEqual(fs.readdirSync(directory), []);
});

test("stale research content never replaces a current report", (t) => {
  const directory = scratch(t);
  const current = exportReport({
    directory,
    row: row(),
    answer: answer({
      blocks: [{ type: "paragraph", text: "Current." }],
      links: [],
    }),
  });
  assert.equal(current.ok, true);
  const stale = exportReport({
    directory,
    row: row({ revision: 2 }),
    answer: answer({
      revision: 1,
      blocks: [{ type: "paragraph", text: "Stale." }],
    }),
  });
  assert.equal(stale.ok, false);
  const read = readDocx(fs.readFileSync(current.file));
  assert.equal(read.paragraphs.at(-1), "Current.");
});

/* ------------------------------------------------------------------ *
 * 4. Retry and index consistency.
 * ------------------------------------------------------------------ */

test("a retry updates the index and the manifest", (t) => {
  const directory = scratch(t);
  const rows = [
    row({ rowId: "row-1", order: 1 }),
    row({ rowId: "row-2", order: 2, label: "Claude", identifier: "claude" }),
  ];
  const project = {
    projectId: "tb37d-retry",
    title: "Retry topic",
    folder: directory,
  };
  const first = exportProject({
    directory,
    project,
    rows,
    answers: {
      "row-1": answer(),
      "row-2": answer({
        rowId: "row-2",
        blocks: [{ type: "table", rows: [] }],
      }),
    },
  });
  assert.equal(first.ok, false);
  assert.equal(first.entries[1].exportStatus, "failed");

  const fixed = retryExport({
    directory,
    row: rows[1],
    answer: answer({
      rowId: "row-2",
      blocks: [{ type: "paragraph", text: "Recovered." }],
      links: [],
    }),
    project,
  });
  assert.equal(fixed.ok, true);
  assert.equal(fixed.entries[1].exportStatus, "exported");

  const manifest = JSON.parse(
    fs.readFileSync(path.join(directory, "manifest.json"), "utf8"),
  );
  assert.deepEqual(
    manifest.entries.map((entry) => entry.exportStatus),
    ["exported", "exported"],
  );
  const index = readDocx(fs.readFileSync(path.join(directory, "Index.docx")));
  assert.deepEqual(
    index.links.map((link) => link.url),
    ["01-qwen-prompt-common-r1.docx", "02-claude-prompt-common-r1.docx"],
  );
  assert.equal(index.paragraphs.at(-2), "None.");
});

test("repeating an unchanged project export creates no duplicates", (t) => {
  const directory = scratch(t);
  const rows = [row({ rowId: "row-1", order: 1 })];
  const project = {
    projectId: "tb37d-idem",
    title: "Idempotent",
    folder: directory,
  };
  const answers = { "row-1": answer() };
  const first = exportProject({ directory, project, rows, answers });
  const second = exportProject({ directory, project, rows, answers });
  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  assert.equal(second.entries[0].fileName, first.entries[0].fileName);
  assert.deepEqual(fs.readdirSync(directory).sort(), [
    "01-qwen-prompt-common-r1.docx",
    "Index.docx",
    "manifest.json",
  ]);
});

test("a retry keeps a report that is already complete", (t) => {
  const directory = scratch(t);
  const rows = [
    row({ rowId: "row-1", order: 1 }),
    row({ rowId: "row-2", order: 2, label: "Claude", identifier: "claude" }),
  ];
  const project = { projectId: "tb37d-keep", title: "Keep", folder: directory };
  exportProject({
    directory,
    project,
    rows,
    answers: {
      "row-1": answer(),
      "row-2": answer({ rowId: "row-2" }),
    },
  });
  const before = fs.readFileSync(
    path.join(directory, "01-qwen-prompt-common-r1.docx"),
  );
  const retried = retryExport({
    directory,
    row: rows[1],
    answer: answer({ rowId: "row-2" }),
    project,
  });
  assert.equal(retried.ok, true);
  assert.equal(retried.reused, true);
  assert.deepEqual(fs.readdirSync(directory).sort(), [
    "01-qwen-prompt-common-r1.docx",
    "02-claude-prompt-common-r1.docx",
    "Index.docx",
    "manifest.json",
  ]);
  assert.equal(
    Buffer.compare(
      before,
      fs.readFileSync(path.join(directory, "01-qwen-prompt-common-r1.docx")),
    ),
    0,
    "the completed report is untouched",
  );
});

test("a manifest entry whose file is gone is not reported as exported", (t) => {
  const directory = scratch(t);
  const rows = [
    row({ rowId: "row-1", order: 1 }),
    row({ rowId: "row-2", order: 2, label: "Claude", identifier: "claude" }),
  ];
  const project = { projectId: "tb37d-gone", title: "Gone", folder: directory };
  exportProject({
    directory,
    project,
    rows,
    answers: { "row-1": answer(), "row-2": answer({ rowId: "row-2" }) },
  });
  fs.rmSync(path.join(directory, "01-qwen-prompt-common-r1.docx"));
  const retried = retryExport({
    directory,
    row: rows[1],
    answer: answer({ rowId: "row-2" }),
    project,
  });
  assert.equal(retried.entries[0].exportStatus, "failed");
  assert.equal(retried.entries[0].fileName, null);
});

/* ------------------------------------------------------------------ *
 * 5. Partial file cleanup.
 * ------------------------------------------------------------------ */

function failingIo(overrides) {
  return {
    existsSync: fs.existsSync,
    readFileSync: fs.readFileSync,
    mkdirSync: fs.mkdirSync,
    writeFileSync: fs.writeFileSync,
    renameSync: fs.renameSync,
    rmSync: fs.rmSync,
    ...overrides,
  };
}

test("a failed rename removes the temporary file it created", (t) => {
  const directory = scratch(t);
  const result = exportReport({
    directory,
    row: row(),
    answer: answer(),
    io: failingIo({
      renameSync: () => {
        throw new Error("rename refused");
      },
    }),
  });
  assert.equal(result.ok, false);
  assert.equal(result.code, "write_failed");
  assert.deepEqual(fs.readdirSync(directory), []);
});

test("an interrupted write removes the temporary file it created", (t) => {
  const directory = scratch(t);
  const result = exportReport({
    directory,
    row: row(),
    answer: answer(),
    io: failingIo({
      writeFileSync: (target, data) => {
        fs.writeFileSync(target, data.subarray(0, 10));
        throw new Error("disk full");
      },
    }),
  });
  assert.equal(result.ok, false);
  assert.deepEqual(fs.readdirSync(directory), []);
});

test("cleanup never touches a file the operation does not own", (t) => {
  const directory = scratch(t);
  const foreign = path.join(directory, "someone-elses.docx.partial");
  fs.writeFileSync(foreign, "not ours");
  const result = exportReport({
    directory,
    row: row(),
    answer: answer(),
    io: failingIo({
      renameSync: () => {
        throw new Error("rename refused");
      },
    }),
  });
  assert.equal(result.ok, false);
  assert.equal(fs.readFileSync(foreign, "utf8"), "not ours");
  assert.deepEqual(fs.readdirSync(directory).sort(), [
    "someone-elses.docx.partial",
  ]);
});

test("a valid existing document survives a failed export", (t) => {
  const directory = scratch(t);
  const first = exportReport({ directory, row: row(), answer: answer() });
  const before = fs.readFileSync(first.file);
  const failed = exportReport({
    directory,
    row: row(),
    answer: answer({ title: "Another one" }),
    io: failingIo({
      renameSync: () => {
        throw new Error("rename refused");
      },
    }),
  });
  assert.equal(failed.ok, false);
  assert.equal(Buffer.compare(before, fs.readFileSync(first.file)), 0);
  assert.deepEqual(fs.readdirSync(directory).sort(), [
    "01-qwen-prompt-common-r1.docx",
  ]);
});

/* ------------------------------------------------------------------ *
 * 6. Index and manifest failure handling.
 * ------------------------------------------------------------------ */

test("a failed index write returns the reports that were written", (t) => {
  const directory = scratch(t);
  const rows = [row({ rowId: "row-1", order: 1 })];
  const project = {
    projectId: "tb37d-index",
    title: "Index",
    folder: directory,
  };
  let seen = 0;
  const result = exportProject({
    directory,
    project,
    rows,
    answers: { "row-1": answer() },
    io: failingIo({
      renameSync: (from, to) => {
        if (path.basename(to) === "Index.docx") {
          throw new Error("index refused");
        }
        seen += 1;
        fs.renameSync(from, to);
      },
    }),
  });
  assert.equal(result.ok, false);
  assert.equal(result.indexFile, null);
  assert.match(result.indexError, /index refused/);
  assert.equal(result.reportsWritten, 1);
  assert.equal(result.entries[0].exportStatus, "exported");
  assert.ok(seen >= 1);
  assert.ok(
    fs.existsSync(path.join(directory, "01-qwen-prompt-common-r1.docx")),
    "the completed report is kept",
  );
  assert.equal(
    fs.existsSync(path.join(directory, "Index.docx.partial")),
    false,
  );
});

test("a failed manifest write keeps the index and the reports", (t) => {
  const directory = scratch(t);
  const rows = [row({ rowId: "row-1", order: 1 })];
  const project = {
    projectId: "tb37d-manifest",
    title: "Manifest",
    folder: directory,
  };
  const result = exportProject({
    directory,
    project,
    rows,
    answers: { "row-1": answer() },
    io: failingIo({
      renameSync: (from, to) => {
        if (path.basename(to) === "manifest.json") {
          throw new Error("manifest refused");
        }
        fs.renameSync(from, to);
      },
    }),
  });
  assert.equal(result.ok, false);
  assert.match(result.indexError, /manifest refused/);
  assert.equal(result.entries[0].exportStatus, "exported");
  assert.ok(fs.existsSync(path.join(directory, "Index.docx")));
  assert.equal(
    fs.existsSync(path.join(directory, "manifest.json.partial")),
    false,
  );
});

test("the index can be recovered without regenerating a report", (t) => {
  const directory = scratch(t);
  const rows = [row({ rowId: "row-1", order: 1 })];
  const project = {
    projectId: "tb37d-recover",
    title: "Recover",
    folder: directory,
  };
  const answers = { "row-1": answer() };
  const broken = exportProject({
    directory,
    project,
    rows,
    answers,
    io: failingIo({
      renameSync: (from, to) => {
        if (path.basename(to) === "Index.docx") throw new Error("refused");
        fs.renameSync(from, to);
      },
    }),
  });
  assert.equal(broken.ok, false);

  const recovered = exportProject({ directory, project, rows, answers });
  assert.equal(recovered.ok, true);
  assert.ok(fs.existsSync(recovered.indexFile));
  assert.deepEqual(fs.readdirSync(directory).sort(), [
    "01-qwen-prompt-common-r1.docx",
    "Index.docx",
    "manifest.json",
  ]);
});

/* ------------------------------------------------------------------ *
 * 7. Safe document links.
 * ------------------------------------------------------------------ */

test("http and https links are kept and unsafe targets become plain text", (t) => {
  const directory = scratch(t);
  const result = exportReport({
    directory,
    row: row(),
    answer: answer({
      blocks: [{ type: "paragraph", text: "Body." }],
      links: [
        { text: "Good http", url: "http://example.invalid/a" },
        { text: "Good https", url: "https://example.invalid/b?x=1&y=2" },
        { text: "Script", url: "javascript:alert(1)" },
        { text: "File", url: "file://server/share/report.docx" },
        { text: "Network", url: "//server/share/report.docx" },
        { text: "Traversal", url: "../../etc/passwd" },
        { text: "Data", url: "data:text/html,<script>" },
        { text: "Absolute", url: "/etc/passwd" },
        { text: "Encoded", url: "%2e%2e/secret.docx" },
        { text: "Backslash", url: "..\\secret.docx" },
      ],
    }),
  });
  assert.equal(result.ok, true);
  const read = readDocx(fs.readFileSync(result.file));
  assert.deepEqual(
    read.links.map((link) => link.url),
    ["http://example.invalid/a", "https://example.invalid/b?x=1&y=2"],
  );
  for (const text of [
    "Script",
    "File",
    "Network",
    "Traversal",
    "Data",
    "Absolute",
    "Encoded",
    "Backslash",
  ]) {
    assert.ok(
      read.paragraphs.at(-1).includes(text),
      `${text} is kept as plain text`,
    );
  }
  assert.equal(result.droppedLinks.length, 8);
  assert.ok(
    result.droppedLinks.every((dropped) => dropped.reason.length > 0),
    "every dropped link says why",
  );
  independentlyValid(fs.readFileSync(result.file));
});

test("a relative link to a report of this export is allowed", (t) => {
  const directory = scratch(t);
  const rows = [
    row({ rowId: "row-1", order: 1 }),
    row({ rowId: "row-2", order: 2, label: "Claude", identifier: "claude" }),
  ];
  const result = exportProject({
    directory,
    project: { projectId: "tb37d-links", title: "Links", folder: directory },
    rows,
    answers: {
      "row-1": answer({
        links: [
          { text: "Sibling", url: "02-claude-prompt-common-r1.docx" },
          { text: "Other", url: "not-a-report.docx" },
        ],
      }),
      "row-2": answer({ rowId: "row-2", links: [] }),
    },
  });
  assert.equal(result.ok, true);
  const read = readDocx(
    fs.readFileSync(path.join(directory, "01-qwen-prompt-common-r1.docx")),
  );
  assert.deepEqual(
    read.links.map((link) => link.url),
    ["02-claude-prompt-common-r1.docx"],
  );
  assert.ok(read.paragraphs.at(-1).includes("Other"));
});

test("a link inside a paragraph run is checked the same way", () => {
  assert.throws(
    () =>
      buildDocx([
        {
          type: "paragraph",
          runs: [{ text: "click", url: "javascript:alert(1)" }],
        },
      ]),
    /Unsafe link/,
  );
  assert.throws(
    () =>
      buildDocx([
        { type: "paragraph", runs: [{ text: "click", url: "../escape.docx" }] },
      ]),
    /Unsafe link/,
  );
});

test("the index writes plain text when a row has no report", (t) => {
  const directory = scratch(t);
  const rows = [
    row({ rowId: "row-1", order: 1 }),
    row({
      rowId: "row-5",
      order: 5,
      label: "Grok",
      identifier: "grok",
      status: "skipped",
    }),
    row({
      rowId: "row-6",
      order: 6,
      label: "Gemini",
      identifier: "gemini",
      status: "uncertain",
    }),
  ];
  const result = exportProject({
    directory,
    project: { projectId: "tb37d-plain", title: "Plain", folder: directory },
    rows,
    answers: { "row-1": answer() },
  });
  assert.equal(result.ok, false);
  const index = readDocx(fs.readFileSync(path.join(directory, "Index.docx")));
  assert.deepEqual(
    index.links.map((link) => link.url),
    ["01-qwen-prompt-common-r1.docx"],
  );
  assert.ok(
    index.paragraphs.some((paragraph) => paragraph.includes("(no report)")),
    "a row without a report shows plain text",
  );
  assert.equal(
    JSON.stringify(index.links).includes("missing"),
    false,
    "no fake link is created",
  );
});

/* ------------------------------------------------------------------ *
 * 8. The file name after a collision.
 * ------------------------------------------------------------------ */

test("the returned name is the name of the file that was written", (t) => {
  const directory = scratch(t);
  const first = exportReport({
    directory,
    row: row({ revision: 2 }),
    answer: answer({
      revision: 2,
      blocks: [{ type: "paragraph", text: "Original." }],
      links: [],
    }),
  });
  assert.equal(first.fileName, "01-qwen-prompt-common-r2.docx");

  const second = exportReport({
    directory,
    row: row({ revision: 2 }),
    answer: answer({
      revision: 2,
      blocks: [{ type: "paragraph", text: "Updated." }],
      links: [],
    }),
  });
  assert.equal(path.basename(second.file), "01-qwen-prompt-common-r2-2.docx");
  assert.equal(second.fileName, path.basename(second.file));
  assert.equal(second.fileName, "01-qwen-prompt-common-r2-2.docx");

  const reopened = readDocx(
    fs.readFileSync(path.join(directory, second.fileName)),
  );
  assert.equal(reopened.paragraphs.at(-1), "Updated.");

  const original = readDocx(fs.readFileSync(first.file));
  assert.equal(original.paragraphs.at(-1), "Original.", "the original is kept");
});

test("an unchanged repeated export reuses the same file", (t) => {
  const directory = scratch(t);
  const first = exportReport({
    directory,
    row: row({ revision: 2 }),
    answer: answer({ revision: 2 }),
  });
  const second = exportReport({
    directory,
    row: row({ revision: 2 }),
    answer: answer({ revision: 2 }),
  });
  assert.equal(second.fileName, first.fileName);
  assert.equal(second.reused, true);
  assert.equal(second.file, first.file);
  assert.deepEqual(fs.readdirSync(directory).sort(), [
    "01-qwen-prompt-common-r2.docx",
  ]);
});

test("index and manifest agree with the returned file name", (t) => {
  const directory = scratch(t);
  const rows = [row({ rowId: "row-1", order: 1, revision: 2 })];
  const project = {
    projectId: "tb37d-agree",
    title: "Agree",
    folder: directory,
  };
  exportProject({
    directory,
    project,
    rows,
    answers: { "row-1": answer({ revision: 2 }) },
  });
  const second = exportProject({
    directory,
    project,
    rows,
    answers: {
      "row-1": answer({
        revision: 2,
        blocks: [{ type: "paragraph", text: "Second version." }],
        links: [],
      }),
    },
  });
  assert.equal(second.ok, true);
  const entry = second.entries[0];
  assert.equal(entry.fileName, "01-qwen-prompt-common-r2-2.docx");
  assert.ok(fs.existsSync(path.join(directory, entry.fileName)));

  const manifest = JSON.parse(
    fs.readFileSync(path.join(directory, "manifest.json"), "utf8"),
  );
  assert.equal(manifest.entries[0].file, entry.fileName);
  const index = readDocx(fs.readFileSync(path.join(directory, "Index.docx")));
  assert.deepEqual(
    index.links.map((link) => link.url),
    [entry.fileName],
  );
  const reopened = readDocx(
    fs.readFileSync(path.join(directory, entry.fileName)),
  );
  assert.equal(reopened.paragraphs.at(-1), "Second version.");
});

test("the exported file carries file evidence for TB-37B", (t) => {
  const directory = scratch(t);
  const result = exportReport({ directory, row: row(), answer: answer() });
  assert.equal(result.fileVerified.kind, "fileVerified");
  assert.equal(result.fileVerified.value, true);
  assert.equal(result.fileVerified.file.ref, result.fileName);
  assert.equal(
    result.fileVerified.file.bytes,
    fs.readFileSync(result.file).length,
  );
  assert.match(result.fileVerified.file.sha256, /^[0-9a-f]{64}$/);
});
