// Build and reopen Word documents for the research project export (TB-37D).
// Everything here is local: a document is written from blocks that were already
// saved, and reading one never contacts a service. No dependency is used beyond
// the Node built-ins, so a .docx is a real OOXML package and not renamed text.
const { inflateRawSync } = require("node:zlib");

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value;
  }
  return table;
})();

function crc32(buffer) {
  let crc = -1;
  for (let index = 0; index < buffer.length; index += 1) {
    crc = CRC_TABLE[(crc ^ buffer[index]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ -1) >>> 0;
}

// A fixed 1980-01-01 stamp keeps two exports of the same content byte-identical.
const DOS_TIME = 0;
const DOS_DATE = 33;

function zip(entries) {
  const local = [];
  const central = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, "utf8");
    const data = entry.data;
    const crc = crc32(data);
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(0, 6);
    header.writeUInt16LE(0, 8);
    header.writeUInt16LE(DOS_TIME, 10);
    header.writeUInt16LE(DOS_DATE, 12);
    header.writeUInt32LE(crc, 14);
    header.writeUInt32LE(data.length, 18);
    header.writeUInt32LE(data.length, 22);
    header.writeUInt16LE(name.length, 26);
    header.writeUInt16LE(0, 28);
    local.push(header, name, data);

    const record = Buffer.alloc(46);
    record.writeUInt32LE(0x02014b50, 0);
    record.writeUInt16LE(20, 4);
    record.writeUInt16LE(20, 6);
    record.writeUInt16LE(0, 8);
    record.writeUInt16LE(0, 10);
    record.writeUInt16LE(DOS_TIME, 12);
    record.writeUInt16LE(DOS_DATE, 14);
    record.writeUInt32LE(crc, 16);
    record.writeUInt32LE(data.length, 20);
    record.writeUInt32LE(data.length, 24);
    record.writeUInt16LE(name.length, 28);
    record.writeUInt16LE(0, 30);
    record.writeUInt16LE(0, 32);
    record.writeUInt16LE(0, 34);
    record.writeUInt16LE(0, 36);
    record.writeUInt32LE(0, 38);
    record.writeUInt32LE(offset, 42);
    central.push(record, name);
    offset += 30 + name.length + data.length;
  }
  const directory = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(0, 4);
  end.writeUInt16LE(0, 6);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  end.writeUInt16LE(0, 20);
  return Buffer.concat([...local, directory, end]);
}

function unzip(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 22) {
    throw new Error(
      "Not a Word document: the file is too short to be a package",
    );
  }
  let end = -1;
  for (let at = buffer.length - 22; at >= 0; at -= 1) {
    if (buffer.readUInt32LE(at) === 0x06054b50) {
      end = at;
      break;
    }
  }
  if (end < 0) {
    throw new Error("Not a Word document: no package directory was found");
  }
  const count = buffer.readUInt16LE(end + 10);
  let at = buffer.readUInt32LE(end + 16);
  const files = new Map();
  for (let index = 0; index < count; index += 1) {
    if (buffer.readUInt32LE(at) !== 0x02014b50) {
      throw new Error("Not a Word document: the package directory is damaged");
    }
    const method = buffer.readUInt16LE(at + 10);
    const crc = buffer.readUInt32LE(at + 16);
    const size = buffer.readUInt32LE(at + 24);
    const nameLength = buffer.readUInt16LE(at + 28);
    const extraLength = buffer.readUInt16LE(at + 30);
    const commentLength = buffer.readUInt16LE(at + 32);
    const start = buffer.readUInt32LE(at + 42);
    const name = buffer.toString("utf8", at + 46, at + 46 + nameLength);
    if (buffer.readUInt32LE(start) !== 0x04034b50) {
      throw new Error(`Not a Word document: ${name} has no entry header`);
    }
    const localName = buffer.readUInt16LE(start + 26);
    const localExtra = buffer.readUInt16LE(start + 28);
    const from = start + 30 + localName + localExtra;
    const raw = buffer.subarray(from, from + size);
    let data;
    if (method === 0) data = Buffer.from(raw);
    else if (method === 8) data = inflateRawSync(raw);
    else
      throw new Error(
        `Not a Word document: ${name} uses compression ${method}`,
      );
    if (crc32(data) !== crc) {
      throw new Error(`Not a Word document: ${name} fails its checksum`);
    }
    files.set(name, data);
    at += 46 + nameLength + extraLength + commentLength;
  }
  return files;
}

function escapeXml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function unescapeXml(value) {
  return String(value)
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

// XML 1.0 Char production. Everything else, including U+0000, U+000B and a lone
// surrogate, makes word/document.xml unparseable for a strict reader.
function isXmlCharacter(codePoint) {
  return (
    codePoint === 0x9 ||
    codePoint === 0xa ||
    codePoint === 0xd ||
    (codePoint >= 0x20 && codePoint <= 0xd7ff) ||
    (codePoint >= 0xe000 && codePoint <= 0xfffd) ||
    (codePoint >= 0x10000 && codePoint <= 0x10ffff)
  );
}

function label(codePoint) {
  return `U+${codePoint.toString(16).toUpperCase().padStart(4, "0")}`;
}

/**
 * Drop every character XML 1.0 forbids. `removed` is an optional Map that
 * collects { codePoint label -> count } so a caller can report what was lost.
 */
function sanitizeXmlText(value, removed) {
  const text = String(value);
  let clean = "";
  for (const character of text) {
    const codePoint = character.codePointAt(0);
    if (isXmlCharacter(codePoint)) {
      clean += character;
      continue;
    }
    if (removed) {
      const key = label(codePoint);
      removed.set(key, (removed.get(key) || 0) + 1);
    }
  }
  return clean;
}

function assertXmlCharacters(text) {
  for (const character of String(text)) {
    const codePoint = character.codePointAt(0);
    if (!isXmlCharacter(codePoint)) {
      throw new Error(
        `Invalid XML: character ${label(codePoint)} is not allowed in XML 1.0`,
      );
    }
  }
}

const PREDEFINED_ENTITIES = new Set(["amp", "lt", "gt", "quot", "apos"]);

function assertEntities(chunk, where) {
  let at = 0;
  while (at < chunk.length) {
    const start = chunk.indexOf("&", at);
    if (start < 0) return;
    const end = chunk.indexOf(";", start);
    if (end < 0)
      throw new Error(`Invalid XML: unterminated entity in ${where}`);
    const body = chunk.slice(start + 1, end);
    if (body.startsWith("#x") || body.startsWith("#X")) {
      if (!/^[0-9A-Fa-f]+$/.test(body.slice(2)))
        throw new Error(`Invalid XML: bad character reference in ${where}`);
    } else if (body.startsWith("#")) {
      if (!/^[0-9]+$/.test(body.slice(1)))
        throw new Error(`Invalid XML: bad character reference in ${where}`);
    } else if (!PREDEFINED_ENTITIES.has(body)) {
      throw new Error(`Invalid XML: unknown entity &${body}; in ${where}`);
    }
    at = end + 1;
  }
}

function assertText(chunk, where) {
  if (chunk.includes("]]>"))
    throw new Error(`Invalid XML: unescaped ]]> in ${where}`);
  assertEntities(chunk, where);
}

function assertAttributes(chunk, where) {
  const pattern = /([^\s=/>]+)\s*=\s*("([^"]*)"|'([^']*)')/g;
  let consumed = 0;
  const seen = new Set();
  for (const match of chunk.matchAll(pattern)) {
    if (chunk.slice(consumed, match.index).trim() !== "") {
      throw new Error(`Invalid XML: malformed attribute in ${where}`);
    }
    consumed = match.index + match[0].length;
    const name = match[1];
    if (seen.has(name))
      throw new Error(`Invalid XML: repeated attribute ${name} in ${where}`);
    seen.add(name);
    const value = match[3] === undefined ? match[4] : match[3];
    if (value.includes("<"))
      throw new Error(`Invalid XML: unescaped < in an attribute in ${where}`);
    assertEntities(value, where);
  }
  if (chunk.slice(consumed).trim() !== "") {
    throw new Error(`Invalid XML: malformed attribute in ${where}`);
  }
}

function tagEnd(text, from) {
  let quote = null;
  for (let at = from; at < text.length; at += 1) {
    const character = text[at];
    if (quote) {
      if (character === quote) quote = null;
    } else if (character === '"' || character === "'") quote = character;
    else if (character === ">") return at;
  }
  return -1;
}

/**
 * A strict XML 1.0 check: legal characters, balanced elements, one root,
 * quoted attributes, no duplicate attributes and only predefined entities.
 * This is deliberately independent of the pattern reader in readDocx.
 */
function strictXmlCheck(xml) {
  const text = String(xml);
  assertXmlCharacters(text);
  const stack = [];
  let rootSeen = false;
  let at = 0;
  while (at < text.length) {
    const next = text.indexOf("<", at);
    if (next < 0) {
      assertText(text.slice(at), "text");
      break;
    }
    assertText(text.slice(at, next), "text");
    if (text.startsWith("<?", next)) {
      const end = text.indexOf("?>", next + 2);
      if (end < 0)
        throw new Error("Invalid XML: unterminated processing instruction");
      at = end + 2;
      continue;
    }
    if (text.startsWith("<!--", next)) {
      const end = text.indexOf("-->", next + 4);
      if (end < 0) throw new Error("Invalid XML: unterminated comment");
      at = end + 3;
      continue;
    }
    if (text.startsWith("<!", next)) {
      throw new Error("Invalid XML: unsupported declaration");
    }
    const close = tagEnd(text, next + 1);
    if (close < 0) throw new Error("Invalid XML: unterminated tag");
    const tag = text.slice(next + 1, close);
    if (tag.startsWith("/")) {
      const name = tag.slice(1).trim();
      const open = stack.pop();
      if (open !== name) {
        throw new Error(`Invalid XML: end tag </${name}> does not match`);
      }
      at = close + 1;
      continue;
    }
    const selfClosing = tag.endsWith("/");
    const body = selfClosing ? tag.slice(0, -1) : tag;
    const nameMatch = /^[^\s/>]+/.exec(body);
    if (!nameMatch) throw new Error("Invalid XML: an element has no name");
    const name = nameMatch[0];
    if (!/^[A-Za-z_][A-Za-z0-9_.:-]*$/.test(name)) {
      throw new Error(`Invalid XML: bad element name ${name}`);
    }
    assertAttributes(body.slice(name.length), `<${name}>`);
    if (stack.length === 0) {
      if (rootSeen) throw new Error("Invalid XML: more than one root element");
      rootSeen = true;
    }
    if (!selfClosing) stack.push(name);
    at = close + 1;
  }
  if (stack.length) {
    throw new Error(`Invalid XML: <${stack[stack.length - 1]}> is not closed`);
  }
  if (!rootSeen) throw new Error("Invalid XML: no root element");
  return true;
}

const SCHEME = /^([A-Za-z][A-Za-z0-9+.-]*):/;
const SAFE_SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

/**
 * Describe why a link target is unsafe, or null when it may be written.
 * Allowed: absolute http and https URLs, and plain relative file names with no
 * traversal, no network path and no scheme.
 */
function linkProblem(url) {
  if (typeof url !== "string" || url.length === 0) return "a link needs a URL";
  if (url.length > 2048) return "a link is too long";
  for (const character of url) {
    const codePoint = character.codePointAt(0);
    if (codePoint < 0x20 || codePoint === 0x7f) {
      return "a link contains a control character";
    }
  }
  if (url.includes("\\")) return "a link may not contain a backslash";
  if (url.startsWith("//")) return "a network path is not allowed";
  const scheme = SCHEME.exec(url);
  if (scheme) {
    if (!/^https?$/i.test(scheme[1])) {
      return `the ${scheme[1]} scheme is not allowed`;
    }
    if (!/^https?:\/\//i.test(url)) {
      return "a link must start with http:// or https://";
    }
    try {
      new URL(url);
    } catch {
      return "a link is not a valid URL";
    }
    return null;
  }
  if (url.startsWith("/")) return "an absolute path is not allowed";
  if (/%2e|%2f|%5c/i.test(url)) return "an encoded path is not allowed";
  for (const segment of url.split("/")) {
    if (segment === "") return "a relative link has an empty segment";
    if (segment === "." || segment === "..") {
      return "a relative link may not traverse folders";
    }
    if (!SAFE_SEGMENT.test(segment)) {
      return "a relative link has unsupported characters";
    }
  }
  return null;
}

function assertSafeLink(url) {
  const problem = linkProblem(url);
  if (problem) throw new Error(`Unsafe link: ${problem}`);
}

function runXml(text, properties, context) {
  const inner = sanitizeXmlText(text, context.removed)
    .split("\n")
    .map(
      (part, index) =>
        `${index ? "<w:br/>" : ""}<w:t xml:space="preserve">${escapeXml(part)}</w:t>`,
    )
    .join("");
  return `<w:r>${properties || ""}${inner}</w:r>`;
}

function runsXml(runs, context) {
  return runs
    .map((run) => {
      if (typeof run === "string") return runXml(run, "", context);
      if (!run || typeof run.text !== "string" || typeof run.url !== "string") {
        throw new Error("A run must be text or { text, url }");
      }
      assertSafeLink(run.url);
      const id = `rId${context.relationships.length + 1}`;
      context.relationships.push({ id, target: run.url, external: true });
      const properties = '<w:rPr><w:rStyle w:val="Hyperlink"/></w:rPr>';
      return `<w:hyperlink r:id="${id}">${runXml(run.text, properties, context)}</w:hyperlink>`;
    })
    .join("");
}

function paragraphXml(runs, context, style) {
  const properties = style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : "";
  return `<w:p>${properties}${runsXml(runs, context)}</w:p>`;
}

function tableXml(rows, context) {
  const borders =
    "<w:tblBorders>" +
    ["top", "left", "bottom", "right", "insideH", "insideV"]
      .map(
        (side) =>
          `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="888888"/>`,
      )
      .join("") +
    "</w:tblBorders>";
  const body = rows
    .map(
      (row) =>
        "<w:tr>" +
        row
          .map(
            (cell) =>
              `<w:tc><w:tcPr><w:tcW w:w="0" w:type="auto"/></w:tcPr>${paragraphXml(
                [String(cell)],
                context,
              )}</w:tc>`,
          )
          .join("") +
        "</w:tr>",
    )
    .join("");
  return `<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/>${borders}</w:tblPr>${body}</w:tbl>`;
}

function blockXml(block, context) {
  if (!block || typeof block !== "object")
    throw new Error("A block must be an object");
  if (block.type === "heading") {
    const level = Number(block.level) === 2 ? 2 : 1;
    return paragraphXml([String(block.text)], context, `Heading${level}`);
  }
  if (block.type === "paragraph") {
    const runs = Array.isArray(block.runs) ? block.runs : [String(block.text)];
    return paragraphXml(runs, context);
  }
  if (block.type === "table") {
    if (!Array.isArray(block.rows) || block.rows.length === 0) {
      throw new Error("A table needs at least one row");
    }
    return tableXml(block.rows, context);
  }
  throw new Error(`Unknown block type: ${block.type}`);
}

const CONTENT_TYPES =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
  '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
  '<Default Extension="xml" ContentType="application/xml"/>' +
  '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
  '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
  "</Types>";

const ROOT_RELS =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
  "</Relationships>";

const STYLES =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
  '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>' +
  '<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:pPr><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="32"/></w:rPr></w:style>' +
  '<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:pPr><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:sz w:val="26"/></w:rPr></w:style>' +
  '<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:rPr><w:color w:val="0563C1"/><w:u w:val="single"/></w:rPr></w:style>' +
  "</w:styles>";

/**
 * Build a .docx package from blocks.
 * A block is { type: "heading", level, text }, { type: "paragraph", text } or
 * { type: "paragraph", runs } where a run is text or { text, url }, or
 * { type: "table", rows } where every row is an array of cell strings.
 */
function buildDocument(blocks) {
  if (!Array.isArray(blocks) || blocks.length === 0) {
    throw new Error("A document needs at least one block");
  }
  const context = {
    relationships: [
      {
        id: "rId1",
        type: "http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles",
        target: "styles.xml",
        external: false,
      },
    ],
    removed: new Map(),
  };
  const body = blocks.map((block) => blockXml(block, context)).join("");
  const document =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ' +
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    `<w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/></w:sectPr></w:body></w:document>`;
  const rels =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    context.relationships
      .map((relationship) => {
        const type =
          relationship.type ||
          "http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink";
        const mode = relationship.external ? ' TargetMode="External"' : "";
        return `<Relationship Id="${relationship.id}" Type="${type}" Target="${escapeXml(
          relationship.target,
        )}"${mode}/>`;
      })
      .join("") +
    "</Relationships>";
  const data = zip([
    { name: "[Content_Types].xml", data: Buffer.from(CONTENT_TYPES, "utf8") },
    { name: "_rels/.rels", data: Buffer.from(ROOT_RELS, "utf8") },
    { name: "word/document.xml", data: Buffer.from(document, "utf8") },
    { name: "word/_rels/document.xml.rels", data: Buffer.from(rels, "utf8") },
    { name: "word/styles.xml", data: Buffer.from(STYLES, "utf8") },
  ]);
  // Never hand back a package that a strict reader would refuse.
  strictXmlCheck(document);
  strictXmlCheck(rels);
  return {
    data,
    sanitized: [...context.removed.entries()]
      .map(([codePoint, count]) => ({ codePoint, count }))
      .sort((left, right) => left.codePoint.localeCompare(right.codePoint)),
  };
}

/**
 * Build a .docx package from blocks and return the package as a Buffer.
 * Characters XML 1.0 forbids are dropped; use buildDocxWithReport when the
 * caller has to say what was removed.
 */
function buildDocx(blocks) {
  return buildDocument(blocks).data;
}

function buildDocxWithReport(blocks) {
  return buildDocument(blocks);
}

function parseRelationships(text) {
  const map = new Map();
  if (!text) return map;
  for (const match of text.matchAll(/<Relationship\b[^>]*\/>/g)) {
    const id = match[0].match(/\bId="([^"]*)"/);
    const target = match[0].match(/\bTarget="([^"]*)"/);
    if (id && target) map.set(id[1], unescapeXml(target[1]));
  }
  return map;
}

function textOf(chunk) {
  return [...chunk.matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g)]
    .map((match) => unescapeXml(match[1]))
    .join("");
}

function paragraphText(chunk, relationships, links) {
  const parts = [];
  const token =
    /<w:br\s*\/>|<w:tab\s*\/>|<w:hyperlink\b[^>]*>[\s\S]*?<\/w:hyperlink>|<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g;
  for (const match of chunk.matchAll(token)) {
    const found = match[0];
    if (found.startsWith("<w:br")) parts.push("\n");
    else if (found.startsWith("<w:tab")) parts.push("\t");
    else if (found.startsWith("<w:hyperlink")) {
      const id = (found.match(/r:id="([^"]+)"/) || [])[1];
      const text = textOf(found);
      const url = relationships.get(id);
      if (url) links.push({ text, url });
      parts.push(text);
    } else parts.push(unescapeXml(match[1]));
  }
  return parts.join("");
}

/**
 * Reopen a .docx package and read back what a person would see.
 * Returns { headings, paragraphs, tables, links, lastParagraph, parts }.
 */
function readDocx(buffer) {
  const files = unzip(buffer);
  const document = files.get("word/document.xml");
  if (!document) {
    throw new Error("Not a Word document: word/document.xml is missing");
  }
  // The pattern reader below is forgiving, so a strict check runs first: a
  // package whose XML is not well formed must never be read as a report.
  strictXmlCheck(document.toString("utf8"));
  const relsPart = files.get("word/_rels/document.xml.rels");
  if (relsPart) strictXmlCheck(relsPart.toString("utf8"));
  const relationships = parseRelationships(
    (files.get("word/_rels/document.xml.rels") || Buffer.alloc(0)).toString(
      "utf8",
    ),
  );
  const xml = document.toString("utf8");
  const body = (xml.match(/<w:body>([\s\S]*)<\/w:body>/) || [null, xml])[1];
  const headings = [];
  const paragraphs = [];
  const tables = [];
  const links = [];
  const token =
    /<w:tbl>[\s\S]*?<\/w:tbl>|<w:p\b[^>]*\/>|<w:p\b[^>]*>[\s\S]*?<\/w:p>/g;
  for (const match of body.matchAll(token)) {
    const chunk = match[0];
    if (chunk.startsWith("<w:tbl")) {
      tables.push(
        [...chunk.matchAll(/<w:tr\b[^>]*>[\s\S]*?<\/w:tr>/g)].map((row) =>
          [...row[0].matchAll(/<w:tc\b[^>]*>[\s\S]*?<\/w:tc>/g)].map((cell) =>
            paragraphText(cell[0], relationships, links),
          ),
        ),
      );
      continue;
    }
    const text = paragraphText(chunk, relationships, links);
    const style = (chunk.match(/<w:pStyle w:val="([^"]+)"/) || [])[1];
    const heading = style && /^Heading([12])$/.exec(style);
    if (heading) headings.push({ level: Number(heading[1]), text });
    else paragraphs.push(text);
  }
  return {
    headings,
    paragraphs,
    tables,
    links,
    lastParagraph: paragraphs.length ? paragraphs[paragraphs.length - 1] : "",
    parts: [...files.keys()].sort(),
  };
}

function isDocx(buffer) {
  try {
    readDocx(buffer);
    return true;
  } catch {
    return false;
  }
}

module.exports = {
  buildDocx,
  buildDocxWithReport,
  readDocx,
  isDocx,
  strictXmlCheck,
  linkProblem,
  sanitizeXmlText,
  unzip,
};
