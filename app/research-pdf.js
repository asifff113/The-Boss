// Zero-dependency local PDF text extractor and synthetic PDF builder for
// TB-37C. Handles ASCII literal strings, UTF-16BE hex strings (including
// Bangla), FlateDecode streams, repeated running headers/footers, and
// image-only/scanned page detection with an optional local OCR hook.
//
// No network, shell, file system writes, or cloud fallback.
const { createHash } = require("node:crypto");
const zlib = require("node:zlib");

const DEFAULT_MIN_OCR_CONFIDENCE = 0.7;

const sha256Hex = (data) => createHash("sha256").update(data).digest("hex");

const isAscii = (text) => /^[\x20-\x7e]*$/.test(text);

function escapePdfLiteral(text) {
  return text
    .replaceAll("\\", "\\\\")
    .replaceAll("(", "\\(")
    .replaceAll(")", "\\)");
}

function encodePdfUtf16BeHex(text) {
  const bytes = [0xfe, 0xff];
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    bytes.push((code >> 8) & 0xff, code & 0xff);
  }
  return `<${Buffer.from(bytes).toString("hex").toUpperCase()}>`;
}

function encodePdfTextOperand(line) {
  return isAscii(line)
    ? `(${escapePdfLiteral(line)})`
    : encodePdfUtf16BeHex(line);
}

function buildContentStream(page) {
  if (page.scannedImageOnly) {
    return "q\n595 0 0 842 0 0 cm\n/Im0 Do\nQ\n";
  }
  const lines = [];
  if (typeof page.header === "string" && page.header.length > 0) {
    lines.push(...page.header.split(/\r?\n/));
  }
  if (typeof page.body === "string" && page.body.length > 0) {
    lines.push(...page.body.split(/\r?\n/));
  }
  if (typeof page.footer === "string" && page.footer.length > 0) {
    lines.push(...page.footer.split(/\r?\n/));
  }
  if (lines.length === 0) return "";

  const ops = ["BT", "/F1 11 Tf", "14 TL", "50 790 Td"];
  for (let i = 0; i < lines.length; i += 1) {
    const operand = encodePdfTextOperand(lines[i]);
    if (i === 0) ops.push(`${operand} Tj`);
    else ops.push(`T* ${operand} Tj`);
  }
  ops.push("ET");
  return `${ops.join("\n")}\n`;
}

/**
 * Build a deterministic, valid PDF 1.4 Buffer from synthetic page descriptors.
 * Each page may have `{ header?, footer?, body?, scannedImageOnly? }`.
 */
function buildSyntheticPdf(pages = []) {
  if (!Array.isArray(pages)) {
    throw new TypeError("buildSyntheticPdf expects an array of pages.");
  }
  const objects = [];
  const addObject = (body) => {
    objects.push(body);
    return objects.length;
  };

  // Reserve 1 = Catalog, 2 = Pages, 3 = Font
  const catalogId = addObject("");
  const pagesId = addObject("");
  const fontId = addObject(
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  );
  const imageId = pages.some((page) => page?.scannedImageOnly)
    ? addObject(
        "<< /Type /XObject /Subtype /Image /Width 1 /Height 1 " +
          "/ColorSpace /DeviceGray /BitsPerComponent 8 /Length 1 >>\n" +
          "stream\n\x80\nendstream",
      )
    : null;

  const pageIds = [];
  for (const page of pages) {
    const streamText = buildContentStream(page || {});
    const streamBytes = Buffer.byteLength(streamText, "latin1");
    const contentId = addObject(
      `<< /Length ${streamBytes} >>\nstream\n${streamText}endstream`,
    );
    const resources = page?.scannedImageOnly
      ? `<< /Font << /F1 ${fontId} 0 R >> /XObject << /Im0 ${imageId} 0 R >> >>`
      : `<< /Font << /F1 ${fontId} 0 R >> >>`;
    const pageId = addObject(
      `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 595 842] ` +
        `/Resources ${resources} /Contents ${contentId} 0 R >>`,
    );
    pageIds.push(pageId);
  }

  objects[catalogId - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
  objects[pagesId - 1] =
    `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] ` +
    `/Count ${pageIds.length} >>`;

  const chunks = [Buffer.from("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n", "latin1")];
  const offsets = [0];
  let cursor = chunks[0].length;

  for (let i = 0; i < objects.length; i += 1) {
    offsets.push(cursor);
    const entry = Buffer.from(
      `${i + 1} 0 obj\n${objects[i]}\nendobj\n`,
      "latin1",
    );
    chunks.push(entry);
    cursor += entry.length;
  }

  const xrefStart = cursor;
  const xrefLines = [`xref`, `0 ${objects.length + 1}`, `0000000000 65535 f `];
  for (let i = 1; i <= objects.length; i += 1) {
    xrefLines.push(`${String(offsets[i]).padStart(10, "0")} 00000 n `);
  }
  const trailer =
    `${xrefLines.join("\n")}\n` +
    `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R >>\n` +
    `startxref\n${xrefStart}\n%%EOF\n`;
  chunks.push(Buffer.from(trailer, "latin1"));
  return Buffer.concat(chunks);
}

function parseIndirectObjects(rawLatin1) {
  const objects = new Map();
  const objHeader = /(\d+)\s+(\d+)\s+obj\b/g;
  let match;
  while ((match = objHeader.exec(rawLatin1)) !== null) {
    const id = Number(match[1]);
    const bodyStart = match.index + match[0].length;
    const endIdx = rawLatin1.indexOf("endobj", bodyStart);
    if (endIdx === -1) break;
    const slice = rawLatin1.slice(bodyStart, endIdx);
    const streamIdx = slice.indexOf("stream");
    if (streamIdx !== -1) {
      const dict = slice.slice(0, streamIdx).trim();
      let dataStart = streamIdx + 6;
      if (slice[dataStart] === "\r" && slice[dataStart + 1] === "\n") {
        dataStart += 2;
      } else if (slice[dataStart] === "\n" || slice[dataStart] === "\r") {
        dataStart += 1;
      }
      const endStreamIdx = slice.lastIndexOf("endstream");
      if (endStreamIdx !== -1 && endStreamIdx >= dataStart) {
        let dataEnd = endStreamIdx;
        if (slice[dataEnd - 2] === "\r" && slice[dataEnd - 1] === "\n") {
          dataEnd -= 2;
        } else if (slice[dataEnd - 1] === "\n" || slice[dataEnd - 1] === "\r") {
          dataEnd -= 1;
        }
        objects.set(id, {
          dict,
          stream: Buffer.from(slice.slice(dataStart, dataEnd), "latin1"),
        });
      } else {
        objects.set(id, { dict: slice.trim(), stream: null });
      }
    } else {
      objects.set(id, { dict: slice.trim(), stream: null });
    }
    objHeader.lastIndex = endIdx + 6;
  }
  return objects;
}

function collectOrderedPageIds(objects) {
  let rootPagesId = null;
  for (const [, obj] of objects) {
    const match = obj.dict.match(
      /\/Type\s*\/Catalog\b[\s\S]*?\/Pages\s+(\d+)\s+\d+\s+R/,
    );
    if (match) {
      rootPagesId = Number(match[1]);
      break;
    }
  }
  const visited = new Set();
  const ordered = [];
  const walk = (nodeId) => {
    if (visited.has(nodeId)) return;
    visited.add(nodeId);
    const node = objects.get(nodeId);
    if (!node) return;
    if (/\/Type\s*\/Page\b(?!s)/.test(node.dict)) {
      ordered.push(nodeId);
      return;
    }
    const kidsMatch = node.dict.match(/\/Kids\s*\[([\s\S]*?)\]/);
    if (!kidsMatch) return;
    const refs = [...kidsMatch[1].matchAll(/(\d+)\s+\d+\s+R/g)];
    for (const ref of refs) walk(Number(ref[1]));
  };
  if (rootPagesId !== null) walk(rootPagesId);
  if (ordered.length > 0) return ordered;
  for (const [id, obj] of objects) {
    if (/\/Type\s*\/Page\b(?!s)/.test(obj.dict)) ordered.push(id);
  }
  return ordered;
}

function getContentIds(pageDict) {
  const arrayMatch = pageDict.match(/\/Contents\s*\[([\s\S]*?)\]/);
  if (arrayMatch) {
    return [...arrayMatch[1].matchAll(/(\d+)\s+\d+\s+R/g)].map((m) =>
      Number(m[1]),
    );
  }
  const singleMatch = pageDict.match(/\/Contents\s+(\d+)\s+\d+\s+R/);
  return singleMatch ? [Number(singleMatch[1])] : [];
}

function decodePdfStream(obj) {
  if (!obj || !obj.stream) {
    return { ok: false, reason: "missing or empty content stream", text: "" };
  }
  const filterMatch = obj.dict.match(
    /\/Filter\s*(?:\[([^\]]+)\]|\/([A-Za-z0-9]+))/,
  );
  let buf = obj.stream;
  if (filterMatch) {
    const filters = filterMatch[1]
      ? [...filterMatch[1].matchAll(/\/([A-Za-z0-9]+)/g)].map((m) => m[1])
      : [filterMatch[2]];
    for (const filter of filters) {
      if (filter === "FlateDecode") {
        try {
          buf = zlib.inflateSync(buf);
        } catch {
          return {
            ok: false,
            reason: "damaged or unreadable content stream",
            text: "",
          };
        }
      } else {
        return {
          ok: false,
          reason: `unsupported content stream filter: /${filter}`,
          text: "",
        };
      }
    }
  }
  return { ok: true, text: buf.toString("latin1") };
}

function decodePdfLiteralString(raw) {
  let out = "";
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (ch !== "\\") {
      out += ch;
      continue;
    }
    const next = raw[i + 1];
    if (next === undefined) break;
    if (next === "n") {
      out += "\n";
      i += 1;
    } else if (next === "r") {
      out += "\r";
      i += 1;
    } else if (next === "t") {
      out += "\t";
      i += 1;
    } else if (next === "b") {
      out += "\b";
      i += 1;
    } else if (next === "f") {
      out += "\f";
      i += 1;
    } else if (next === "(" || next === ")" || next === "\\") {
      out += next;
      i += 1;
    } else if (next === "\r") {
      i += raw[i + 2] === "\n" ? 2 : 1;
    } else if (next === "\n") {
      i += 1;
    } else if (/[0-7]/.test(next)) {
      let oct = next;
      if (/[0-7]/.test(raw[i + 2] || "")) oct += raw[i + 2];
      if (/[0-7]/.test(raw[i + 3] || "")) oct += raw[i + 3];
      out += String.fromCharCode(parseInt(oct, 8));
      i += oct.length;
    } else {
      out += next;
      i += 1;
    }
  }
  return out;
}

function decodePdfHexString(hexRaw) {
  const cleaned = hexRaw.replace(/\s+/g, "");
  const padded = cleaned.length % 2 === 1 ? `${cleaned}0` : cleaned;
  const bytes = Buffer.from(padded, "hex");
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    let out = "";
    for (let i = 2; i + 1 < bytes.length; i += 2) {
      out += String.fromCharCode((bytes[i] << 8) | bytes[i + 1]);
    }
    return out;
  }
  return bytes.toString("utf8");
}

function readBalancedLiteral(src, startIdx) {
  let depth = 0;
  let i = startIdx + 1;
  let buf = "";
  while (i < src.length) {
    const ch = src[i];
    if (ch === "\\") {
      buf += ch + (src[i + 1] ?? "");
      i += 2;
      continue;
    }
    if (ch === "(") {
      depth += 1;
      buf += ch;
      i += 1;
      continue;
    }
    if (ch === ")") {
      if (depth === 0) return { text: decodePdfLiteralString(buf), end: i + 1 };
      depth -= 1;
      buf += ch;
      i += 1;
      continue;
    }
    buf += ch;
    i += 1;
  }
  return { text: decodePdfLiteralString(buf), end: src.length };
}

function extractTextFromContentStream(streamText) {
  const hasImageDraw = /\bDo\b/.test(streamText);
  const lines = [];
  const btRegex = /\bBT\b([\s\S]*?)\bET\b/g;
  let btMatch;
  while ((btMatch = btRegex.exec(streamText)) !== null) {
    const block = btMatch[1];
    let current = "";
    const flush = () => {
      lines.push(current);
      current = "";
    };
    let i = 0;
    let lastOperand = "";
    let lastArray = null;
    while (i < block.length) {
      const ch = block[i];
      if (/\s/.test(ch)) {
        i += 1;
        continue;
      }
      if (ch === "(") {
        const parsed = readBalancedLiteral(block, i);
        lastOperand = parsed.text;
        lastArray = null;
        i = parsed.end;
        continue;
      }
      if (ch === "<" && block[i + 1] !== "<") {
        const end = block.indexOf(">", i + 1);
        const hex = end === -1 ? block.slice(i + 1) : block.slice(i + 1, end);
        lastOperand = decodePdfHexString(hex);
        lastArray = null;
        i = end === -1 ? block.length : end + 1;
        continue;
      }
      if (ch === "[") {
        const parts = [];
        i += 1;
        while (i < block.length && block[i] !== "]") {
          if (block[i] === "(") {
            const parsed = readBalancedLiteral(block, i);
            parts.push(parsed.text);
            i = parsed.end;
          } else if (block[i] === "<" && block[i + 1] !== "<") {
            const end = block.indexOf(">", i + 1);
            const hex =
              end === -1 ? block.slice(i + 1) : block.slice(i + 1, end);
            parts.push(decodePdfHexString(hex));
            i = end === -1 ? block.length : end + 1;
          } else {
            i += 1;
          }
        }
        i = Math.min(block.length, i + 1);
        lastArray = parts;
        continue;
      }
      const wordMatch = block.slice(i).match(/^[^\s()<>[\]{}/%]+/);
      if (!wordMatch) {
        i += 1;
        continue;
      }
      const token = wordMatch[0];
      i += token.length;
      if (token === "Tj") {
        current += lastOperand;
        lastOperand = "";
      } else if (token === "TJ" && lastArray) {
        current += lastArray.join("");
        lastArray = null;
      } else if (token === "'" || token === '"') {
        if (current.length > 0 || lines.length > 0) flush();
        current += lastOperand;
        lastOperand = "";
      } else if (token === "T*") {
        flush();
      } else if (token === "Td" || token === "TD") {
        if (current.length > 0) flush();
      }
    }
    if (current.length > 0) flush();
  }
  return {
    lines,
    rawText: lines.join("\n"),
    hasImageDraw,
    hasTextOperators: /\bBT\b[\s\S]*?\bET\b/.test(streamText),
  };
}

function normalizeEdgeLine(line) {
  return line
    .trim()
    .replace(/\bpage\s+\d+\s+of\s+\d+\b/gi, "page # of #")
    .replace(/\b\d+\s*\/\s*\d+\b/g, "#/#");
}

function separateRepeatedEdges(extractedPages) {
  if (extractedPages.length < 2) {
    return extractedPages.map((page) => ({
      ...page,
      header: "",
      footer: "",
      body: page.lines.join("\n"),
    }));
  }
  const threshold = Math.max(2, Math.ceil(extractedPages.length / 2));

  const topCounts = new Map();
  const bottomCounts = new Map();
  for (const page of extractedPages) {
    if (page.lines.length === 0) continue;
    const topNorm = normalizeEdgeLine(page.lines[0]);
    if (topNorm) topCounts.set(topNorm, (topCounts.get(topNorm) || 0) + 1);
    if (page.lines.length >= 2) {
      const botNorm = normalizeEdgeLine(page.lines.at(-1));
      if (botNorm)
        bottomCounts.set(botNorm, (bottomCounts.get(botNorm) || 0) + 1);
    }
  }

  return extractedPages.map((page) => {
    const bodyLines = [...page.lines];
    let header = "";
    let footer = "";
    if (bodyLines.length > 0) {
      const topNorm = normalizeEdgeLine(bodyLines[0]);
      if ((topCounts.get(topNorm) || 0) >= threshold) {
        header = bodyLines.shift();
      }
    }
    if (bodyLines.length > 0) {
      const botNorm = normalizeEdgeLine(bodyLines.at(-1));
      if ((bottomCounts.get(botNorm) || 0) >= threshold) {
        footer = bodyLines.pop();
      }
    }
    return {
      ...page,
      header,
      footer,
      body: bodyLines.join("\n"),
    };
  });
}

function computeLineIndex(body) {
  const result = [];
  if (typeof body !== "string" || body.length === 0) return result;
  const rawLines = body.split("\n");
  let offset = 0;
  for (let i = 0; i < rawLines.length; i += 1) {
    const text = rawLines[i];
    const start = offset;
    const end = start + text.length;
    result.push({ line: i + 1, text, start, end });
    offset = end + 1;
  }
  return result;
}

function applyLocalOcr(pageInfo, ocr, minConfidence) {
  if (
    (!pageInfo.scanDetected && !pageInfo.unreadable) ||
    typeof ocr !== "function"
  ) {
    return pageInfo;
  }
  const ocrResult = ocr({
    page: pageInfo.page,
    header: pageInfo.header,
    footer: pageInfo.footer,
    rawText: pageInfo.rawText,
    scanDetected: Boolean(pageInfo.scanDetected),
    unreadable: Boolean(pageInfo.unreadable),
  });
  if (!ocrResult || typeof ocrResult !== "object") return pageInfo;

  const text = typeof ocrResult.text === "string" ? ocrResult.text : "";
  const confidence =
    typeof ocrResult.confidence === "number" ? ocrResult.confidence : 1;
  const regions = Array.isArray(ocrResult.unreadableRegions)
    ? ocrResult.unreadableRegions
    : [];
  if (
    text.trim().length > 0 &&
    confidence >= minConfidence &&
    regions.length === 0
  ) {
    return {
      ...pageInfo,
      body: text.replace(/\r\n/g, "\n"),
      unreadable: false,
      ocrUsed: true,
      ocrConfidence: confidence,
      unreadableRegions: [],
    };
  }
  return {
    ...pageInfo,
    unreadable: true,
    ocrUsed: false,
    ocrConfidence: confidence,
    unreadableRegions:
      regions.length > 0 ? regions : pageInfo.unreadableRegions || [],
  };
}

function normalizePreExtractedPages(input) {
  const isArray = Array.isArray(input);
  const briefId = isArray ? null : input.briefId || null;
  const languages = isArray
    ? []
    : Array.isArray(input.languages)
      ? [...input.languages]
      : [];
  const rawPages = isArray ? input : input.pages;
  if (!Array.isArray(rawPages)) return null;

  const pages = rawPages.map((entry, idx) => {
    const pageNum = Number.isInteger(entry?.page) ? entry.page : idx + 1;
    const header = typeof entry?.header === "string" ? entry.header : "";
    const footer = typeof entry?.footer === "string" ? entry.footer : "";
    const body =
      typeof entry?.body === "string" ? entry.body.replace(/\r\n/g, "\n") : "";
    const scanDetected = Boolean(entry?.scanDetected);
    const unreadable = Boolean(
      entry?.unreadable || scanDetected || !body.trim(),
    );
    const unreadableRegions = Array.isArray(entry?.unreadableRegions)
      ? [...entry.unreadableRegions]
      : unreadable
        ? [{ page: pageNum, reason: "no readable text layer" }]
        : [];
    const rawText = [header, body, footer].filter(Boolean).join("\n");
    return {
      page: pageNum,
      header,
      footer,
      body,
      rawText,
      scanDetected,
      unreadable,
      ocrUsed: false,
      unreadableRegions,
    };
  });
  return { briefId, languages, pages };
}

/**
 * Extract pages from either a real PDF Buffer/Uint8Array or a pre-extracted
 * pages payload (`{ briefId?, languages?, pages }` or page array).
 * Never mutates input or writes to disk.
 */
function extractPdfPages(input, options = {}) {
  const minConfidence =
    typeof options.minOcrConfidence === "number"
      ? options.minOcrConfidence
      : DEFAULT_MIN_OCR_CONFIDENCE;
  const ocr = typeof options.ocr === "function" ? options.ocr : null;

  if (Buffer.isBuffer(input) || input instanceof Uint8Array) {
    const buffer = Buffer.from(input);
    const headerSlice = buffer.subarray(0, 8).toString("latin1");
    if (!headerSlice.startsWith("%PDF-")) {
      return { ok: false, reason: "invalid_pdf" };
    }
    const rawLatin1 = buffer.toString("latin1");
    const objects = parseIndirectObjects(rawLatin1);
    const pageIds = collectOrderedPageIds(objects);
    if (pageIds.length === 0) {
      return { ok: false, reason: "invalid_pdf" };
    }

    const rawPages = pageIds.map((id, idx) => {
      const pageObj = objects.get(id);
      const contentIds = getContentIds(pageObj?.dict || "");
      const decodedStreams = contentIds.map((cid) =>
        decodePdfStream(objects.get(cid)),
      );
      const damagedStream = decodedStreams.find((s) => !s.ok) || null;
      const combined = decodedStreams
        .filter((s) => s.ok)
        .map((s) => s.text)
        .join("\n");
      const parsed = extractTextFromContentStream(combined);
      return {
        page: idx + 1,
        lines: parsed.lines,
        rawText: parsed.rawText,
        hasImageDraw: parsed.hasImageDraw,
        hasTextOperators: parsed.hasTextOperators,
        damagedStreamReason: damagedStream?.reason || null,
        ocrUsed: false,
      };
    });

    const separated = separateRepeatedEdges(rawPages).map((page) => {
      const bodyEmpty = page.body.trim().length === 0;
      const streamDamaged = Boolean(page.damagedStreamReason);
      const scanDetected =
        bodyEmpty && (page.hasImageDraw || !page.hasTextOperators);
      const unreadable = streamDamaged || bodyEmpty;
      const unreadableRegions = [];
      if (streamDamaged) {
        unreadableRegions.push({
          page: page.page,
          reason: page.damagedStreamReason,
        });
      }
      if (bodyEmpty) {
        unreadableRegions.push({
          page: page.page,
          reason: scanDetected
            ? "scanned or image-only page"
            : "no readable text layer",
        });
      }
      const withOcr = applyLocalOcr(
        {
          page: page.page,
          header: page.header,
          footer: page.footer,
          body: page.body,
          rawText: page.rawText,
          scanDetected,
          unreadable,
          ocrUsed: page.ocrUsed,
          unreadableRegions,
        },
        ocr,
        minConfidence,
      );
      return {
        ...withOcr,
        lines: computeLineIndex(withOcr.body),
      };
    });

    return {
      ok: true,
      source: "pdf",
      briefId: options.briefId || null,
      languages: [],
      totalPages: separated.length,
      sha256: sha256Hex(buffer),
      bytes: buffer.byteLength,
      pages: separated,
    };
  }

  const normalized = normalizePreExtractedPages(input);
  if (!normalized) {
    return { ok: false, reason: "invalid_input" };
  }

  const pages = normalized.pages.map((page) => {
    const withOcr = applyLocalOcr(page, ocr, minConfidence);
    return {
      ...withOcr,
      lines: computeLineIndex(withOcr.body),
    };
  });

  const digestSource = Buffer.from(
    JSON.stringify(
      pages.map((p) => ({
        page: p.page,
        header: p.header,
        body: p.body,
        footer: p.footer,
      })),
    ),
    "utf8",
  );

  return {
    ok: true,
    source: "pages",
    briefId: options.briefId || normalized.briefId || null,
    languages: normalized.languages,
    totalPages: pages.length,
    sha256: sha256Hex(digestSource),
    bytes: digestSource.byteLength,
    pages,
  };
}

module.exports = {
  DEFAULT_MIN_OCR_CONFIDENCE,
  buildSyntheticPdf,
  computeLineIndex,
  extractPdfPages,
};
