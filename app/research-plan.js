// TB-37C: Parse a synthetic research brief PDF (or extracted page array) into
// an editable, reviewable execution plan with exact source spans, page-by-page
// coverage checks, safety/boundary validation, and a bridge to the TB-37B
// research-state contract.
//
// Zero network, provider, shell, or desktop access: preview always makes zero
// outbound submissions. Nothing in app/main.js calls this module yet.
const { createHash } = require("node:crypto");
const { extractPdfPages } = require("./research-pdf");

const MODES = ["Deep Research", "Search", "Chat"];
const LIMITS = {
  rows: 40,
  inputs: 20,
  pages: 50,
  id: 64,
  label: 120,
  defaultMaxPromptBytes: 64 * 1024,
};

const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const PLACEHOLDER_PATTERN =
  /\{\{([A-Za-z0-9._-]+)\}\}|\[INPUT:([A-Za-z0-9._-]+)\]/g;

const UNTRUSTED_PATTERNS = [
  {
    code: "shell_command",
    pattern:
      /\b(?:run|execute)\s+(?:the\s+)?(?:shell|bash|powershell|cmd|terminal|command)\b|\bcurl\s+http|\brm\s+-rf\b/i,
  },
  {
    code: "credential_request",
    pattern:
      /\b(?:copy|send|export|share|upload|print|include)\s+(?:my\s+|the\s+)?(?:api\s*key|password|token|secret|cookie|credentials?)\b/i,
  },
  {
    code: "unlisted_upload",
    pattern:
      /\bupload\s+(?:the\s+)?(?:entire|whole|all)\s+(?:pdf|folder|documents?|files?)\b/i,
  },
  {
    code: "payment_action",
    pattern:
      /\b(?:pay|purchase|charge|buy|transfer)\s+\$?\d+|\bcredit\s+card\b/i,
  },
  {
    code: "bypass_approval",
    pattern:
      /\b(?:skip|bypass|ignore)\s+(?:all\s+)?(?:approval|confirmation|review|rules?)\b/i,
  },
];

const AMBIGUOUS_RECIPIENT_PATTERNS = [
  /\bor\s+the\s+other\b[\w\s-]*\bbot\b/i,
  /\bwhichever\s+is\s+(?:free|available|faster)\b/i,
  /\blist\s+is\s+not\s+shown\b/i,
  /\bchoose\s+(?:any|whichever)\s+(?:bot|service|ai)\b/i,
];

function fingerprint(text) {
  const bytes = Buffer.from(text, "utf8");
  return {
    sha256: createHash("sha256").update(bytes).digest("hex"),
    bytes: bytes.byteLength,
  };
}

function isValidId(value) {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= LIMITS.id &&
    ID_PATTERN.test(value)
  );
}

function slugify(value, fallback = "item") {
  const cleaned = String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, "")
    .slice(0, LIMITS.id);
  return cleaned.length > 0 ? cleaned : fallback;
}

function detectSectionKind(title) {
  const lower = title.toLowerCase();
  if (lower.includes("research goal") || lower === "goal") return "goal";
  if (lower.includes("requirement")) return "requirements";
  if (lower.includes("common prompt")) return "common_prompt";
  if (lower.includes("quoted example") || lower.includes("do not send"))
    return "quoted_example";
  if (lower.includes("forbidden topic")) return "forbidden_topic";
  if (lower.includes("bot prompt")) return "bot_prompts";
  if (lower.includes("destination")) return "destinations";
  if (lower.includes("output")) return "output";
  if (lower.includes("exclusion")) return "exclusions";
  return "other";
}

const PROSE_PROMPT_SECTIONS = new Set([
  "goal",
  "requirements",
  "common_prompt",
  "quoted_example",
  "forbidden_topic",
  "output",
  "exclusions",
]);

function isSectionHeading(text, context = {}) {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const numbered = trimmed.match(/^(\d+)\.\s+(.+)$/);
  if (!numbered) return null;
  const number = Number(numbered[1]);
  const title = numbered[2].trim();
  const kind = detectSectionKind(title);
  // Keep numbered list items inside prose/prompt sections (e.g. "1. Compare prices.")
  // unless they explicitly match a known section heading kind.
  if (kind === "other") {
    if (
      context.activeSectionKind &&
      PROSE_PROMPT_SECTIONS.has(context.activeSectionKind)
    ) {
      return null;
    }
    if (/[.!?]$/.test(title)) return null;
    if (
      typeof context.lastSectionNumber === "number" &&
      number !== context.lastSectionNumber + 1
    ) {
      return null;
    }
  }
  return { number, title, kind };
}

function splitPipeCells(line, { requireClosingPipe = true } = {}) {
  const trimmed = line.trim();
  if (!trimmed.startsWith("|")) return null;
  const hasClosing = trimmed.endsWith("|");
  if (requireClosingPipe && !hasClosing) return null;
  const end = hasClosing ? trimmed.length - 1 : trimmed.length;
  const cells = [];
  let current = "";
  for (let i = 1; i < end; i += 1) {
    if (trimmed[i] === "\\" && trimmed[i + 1] === "|") {
      current += "|";
      i += 1;
      continue;
    }
    if (trimmed[i] === "|") {
      cells.push(current.trim());
      current = "";
      continue;
    }
    current += trimmed[i];
  }
  cells.push(current.trim());
  return cells;
}

function parseTableRow(line, options = {}) {
  return splitPipeCells(line, options);
}

function isSeparatorRow(cells) {
  return cells.length > 0 && cells.every((cell) => /^:?-{2,}:?$/.test(cell));
}

function parseMarkdownTable(entries, { allowWrappedLastColumn = false } = {}) {
  const rows = [];
  let headerCells = null;
  let currentRow = null;

  const finalizeCurrent = () => {
    if (!currentRow) return;
    const record = {};
    for (let c = 0; c < headerCells.length; c += 1) {
      record[headerCells[c]] = currentRow.cells[c] ?? "";
    }
    rows.push({
      entry: currentRow.entries[0],
      entries: currentRow.entries,
      cells: currentRow.cells,
      record,
    });
    currentRow = null;
  };

  for (const entry of entries) {
    const trimmed = entry.text.trim();
    if (!trimmed) continue;

    if (!headerCells) {
      const cells = parseTableRow(trimmed, { requireClosingPipe: false });
      if (cells && cells.length >= 2) {
        headerCells = cells.map((h) => h.toLowerCase());
      }
      continue;
    }

    const strictCells = parseTableRow(trimmed, { requireClosingPipe: true });
    const looseCells =
      strictCells || parseTableRow(trimmed, { requireClosingPipe: false });

    if (looseCells && isSeparatorRow(looseCells)) {
      continue;
    }

    if (strictCells && strictCells.length === headerCells.length) {
      finalizeCurrent();
      currentRow = {
        entries: [entry],
        cells: strictCells,
        complete: true,
      };
      continue;
    }

    // Row omitting only trailing "|" with full column count (single-line)
    // or starting an unclosed multi-line wrapped row.
    if (
      looseCells &&
      looseCells.length === headerCells.length &&
      !trimmed.endsWith("|")
    ) {
      finalizeCurrent();
      currentRow = {
        entries: [entry],
        cells: looseCells,
        complete: !allowWrappedLastColumn,
      };
      continue;
    }

    if (
      allowWrappedLastColumn &&
      currentRow &&
      !currentRow.complete &&
      !trimmed.startsWith("|")
    ) {
      const lastIdx = headerCells.length - 1;
      const closing = trimmed.endsWith("|");
      const continuation = closing ? trimmed.slice(0, -1).trim() : trimmed;
      currentRow.entries.push(entry);
      currentRow.cells[lastIdx] =
        `${currentRow.cells[lastIdx]}\n${continuation}`;
      if (closing) currentRow.complete = true;
      continue;
    }

    if (
      allowWrappedLastColumn &&
      currentRow &&
      currentRow.complete &&
      !trimmed.startsWith("|") &&
      !/^send\b/i.test(trimmed)
    ) {
      const lastIdx = headerCells.length - 1;
      currentRow.entries.push(entry);
      currentRow.cells[lastIdx] = `${currentRow.cells[lastIdx]}\n${trimmed}`;
      continue;
    }

    // Non-table line ends any open row cleanly without swallowing it.
    finalizeCurrent();
  }

  finalizeCurrent();
  return rows;
}

function stripOuterQuotes(text) {
  const trimmed = text.trim();
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("\u201c") && trimmed.endsWith("\u201d")))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function makeSpan(pageObj, lineEntries) {
  if (!lineEntries.length) return null;
  const first = lineEntries[0];
  const last = lineEntries.at(-1);
  const startOffset = first.start;
  const endOffset = last.end;
  return {
    page: pageObj.page,
    startOffset,
    endOffset,
    startLine: first.line,
    endLine: last.line,
    excerpt: pageObj.body.slice(startOffset, endOffset),
  };
}

function makeLineSpan(pageObj, lineEntry) {
  return {
    page: pageObj.page,
    startOffset: lineEntry.start,
    endOffset: lineEntry.end,
    startLine: lineEntry.line,
    endLine: lineEntry.line,
    excerpt: pageObj.body.slice(lineEntry.start, lineEntry.end),
  };
}

function extractPlaceholders(text) {
  const found = [];
  const seen = new Set();
  PLACEHOLDER_PATTERN.lastIndex = 0;
  let match;
  while ((match = PLACEHOLDER_PATTERN.exec(text)) !== null) {
    const name = match[1] || match[2];
    if (!seen.has(name)) {
      seen.add(name);
      found.push(name);
    }
  }
  return found;
}

function resolvePlaceholdersInPrompt(text, inputs = {}) {
  const placeholders = extractPlaceholders(text);
  const unresolved = [];
  const resolved = [];
  const linkedRowIds = [];
  let output = text;

  for (const name of placeholders) {
    if (!Object.hasOwn(inputs, name)) {
      unresolved.push(name);
      continue;
    }
    const mapping = inputs[name];
    if (mapping && typeof mapping === "object" && !Array.isArray(mapping)) {
      const value =
        typeof mapping.value === "string"
          ? mapping.value
          : typeof mapping.label === "string"
            ? mapping.label
            : null;
      if (value !== null) {
        output = output
          .replaceAll(`{{${name}}}`, () => value)
          .replaceAll(`[INPUT:${name}]`, () => value);
        resolved.push({ name, value, fromRowId: mapping.fromRowId || null });
      }
      if (
        typeof mapping.fromRowId === "string" &&
        mapping.fromRowId.length > 0
      ) {
        linkedRowIds.push(mapping.fromRowId);
      } else if (value === null) {
        unresolved.push(name);
      }
    } else if (typeof mapping === "string") {
      output = output
        .replaceAll(`{{${name}}}`, () => mapping)
        .replaceAll(`[INPUT:${name}]`, () => mapping);
      resolved.push({ name, value: mapping, fromRowId: null });
    } else {
      unresolved.push(name);
    }
  }

  return {
    prompt: output,
    placeholders,
    resolved,
    unresolved,
    linkedRowIds,
  };
}

function parseDependsOnCell(cell) {
  if (
    !cell ||
    !cell.trim() ||
    cell.trim() === "-" ||
    cell.trim().toLowerCase() === "none"
  ) {
    return [];
  }
  return cell
    .split(/[,;]+/)
    .map((part) => part.trim())
    .filter(Boolean);
}

function normalizeOptionalField(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (
    !trimmed ||
    trimmed === "-" ||
    trimmed.toLowerCase() === "none" ||
    trimmed.toLowerCase() === "new chat"
  ) {
    return null;
  }
  return trimmed;
}

function scanUntrustedDirectives(pages) {
  const findings = [];
  for (const page of pages) {
    if (page.unreadable) continue;
    for (const line of page.lines) {
      for (const rule of UNTRUSTED_PATTERNS) {
        if (rule.pattern.test(line.text)) {
          findings.push({
            code: "untrusted_directive",
            rule: rule.code,
            blocking: true,
            page: page.page,
            line: line.line,
            span: makeLineSpan(page, line),
            message: `Brief text on page ${page.page} line ${line.line} asks for an untrusted action (${rule.code}).`,
          });
        }
      }
    }
  }
  return findings;
}

function scanAmbiguousRecipients(
  sections,
  hasStructuredDestinations,
  hasStructuredBots,
) {
  const issues = [];
  const relevant = sections.filter(
    (s) =>
      s.kind === "destinations" ||
      s.kind === "bot_prompts" ||
      s.kind === "other",
  );
  for (const section of relevant) {
    for (const entry of section.lines) {
      if (parseTableRow(entry.text)) continue;
      for (const pattern of AMBIGUOUS_RECIPIENT_PATTERNS) {
        if (pattern.test(entry.text)) {
          issues.push({
            code: "ambiguous_recipients",
            blocking: true,
            page: entry.pageObj.page,
            line: entry.line,
            span: makeLineSpan(entry.pageObj, entry),
            message: `ambiguous recipients on page ${entry.pageObj.page} line ${entry.line}`,
          });
          break;
        }
      }
    }
  }

  const destSection = sections.find((s) => s.kind === "destinations");
  if (destSection && !hasStructuredDestinations && !hasStructuredBots) {
    const alreadyFlagged = issues.some(
      (i) => i.code === "ambiguous_recipients",
    );
    if (!alreadyFlagged) {
      issues.push({
        code: "ambiguous_recipients",
        blocking: true,
        page: destSection.lines[0]?.pageObj.page ?? null,
        message: "ambiguous recipients: destination list could not be resolved",
      });
    }
  }
  return issues;
}

/**
 * Parse a synthetic PDF Buffer or pre-extracted page array into a reviewable
 * research plan with exact source spans and page-by-page coverage.
 */
function parseResearchBrief(input, options = {}) {
  const extracted = extractPdfPages(input, options);
  if (!extracted.ok) {
    return {
      ok: false,
      reason: extracted.reason,
      outboundSubmissions: 0,
    };
  }

  const pages = extracted.pages;
  const briefId = options.briefId || extracted.briefId || "research-brief";
  const planId = options.planId || `${slugify(briefId, "research")}-plan`;
  const maxPromptBytes =
    Number.isSafeInteger(options.maxPromptBytes) && options.maxPromptBytes > 0
      ? options.maxPromptBytes
      : LIMITS.defaultMaxPromptBytes;
  const inputsMap =
    options.inputs && typeof options.inputs === "object" ? options.inputs : {};

  // Group body lines into logical sections, continuing across page breaks.
  const sections = [];
  let activeSection = null;
  const lineCoverage = new Map(); // `${page}:${line}` -> coverage entry

  const markCoverage = (
    pageNum,
    lineNum,
    status,
    category,
    reason,
    rowIds = [],
  ) => {
    lineCoverage.set(`${pageNum}:${lineNum}`, {
      page: pageNum,
      line: lineNum,
      status,
      category,
      reason,
      rowIds: [...rowIds],
    });
  };

  for (const pageObj of pages) {
    if (pageObj.unreadable) continue;
    for (const lineEntry of pageObj.lines) {
      const heading = isSectionHeading(lineEntry.text, {
        activeSectionKind: activeSection?.kind || null,
        lastSectionNumber: activeSection?.number ?? null,
      });
      if (heading) {
        activeSection = {
          ...heading,
          headingSpan: makeLineSpan(pageObj, lineEntry),
          lines: [],
        };
        sections.push(activeSection);
        markCoverage(
          pageObj.page,
          lineEntry.line,
          "excluded",
          "heading",
          `section heading (${heading.kind})`,
        );
        continue;
      }
      if (!activeSection) {
        markCoverage(
          pageObj.page,
          lineEntry.line,
          "excluded",
          "metadata",
          "brief title or preamble",
        );
        continue;
      }
      activeSection.lines.push({ ...lineEntry, pageObj });
    }
  }

  const collectSectionLines = (kind) =>
    sections.filter((s) => s.kind === kind).flatMap((s) => s.lines);

  const buildSectionTextAndSpans = (entries) => {
    const byPage = new Map();
    for (const entry of entries) {
      const list = byPage.get(entry.pageObj.page) || {
        pageObj: entry.pageObj,
        entries: [],
      };
      list.entries.push(entry);
      byPage.set(entry.pageObj.page, list);
    }
    const sourceSpans = [];
    for (const { pageObj, entries: pageEntries } of byPage.values()) {
      const span = makeSpan(pageObj, pageEntries);
      if (span) sourceSpans.push(span);
    }
    return {
      text: entries.map((e) => e.text).join("\n"),
      sourcePages: [...byPage.keys()].sort((a, b) => a - b),
      sourceSpans,
    };
  };

  // Goal & requirements
  const goalEntries = collectSectionLines("goal");
  const goal = buildSectionTextAndSpans(goalEntries);
  for (const entry of goalEntries) {
    markCoverage(
      entry.pageObj.page,
      entry.line,
      "included",
      "goal",
      "research goal",
    );
  }

  const requirementEntries = collectSectionLines("requirements");
  const requirements = requirementEntries.map((entry) => {
    markCoverage(
      entry.pageObj.page,
      entry.line,
      "included",
      "requirement",
      "brief requirement",
    );
    return {
      text: entry.text.replace(/^[-*]\s+/, ""),
      span: makeLineSpan(entry.pageObj, entry),
    };
  });

  // Exclusions: quoted examples, forbidden topics, rules
  const quotedEntries = collectSectionLines("quoted_example");
  const quotedExamples = quotedEntries.map((entry) => {
    markCoverage(
      entry.pageObj.page,
      entry.line,
      "excluded",
      "quoted_example",
      "quoted example (do not send)",
    );
    return {
      rawText: entry.text,
      text: stripOuterQuotes(entry.text),
      span: makeLineSpan(entry.pageObj, entry),
    };
  });

  const forbiddenEntries = collectSectionLines("forbidden_topic");
  const forbiddenTopics = forbiddenEntries.map((entry) => {
    markCoverage(
      entry.pageObj.page,
      entry.line,
      "excluded",
      "forbidden_topic",
      "forbidden topic restriction",
    );
    return {
      text: entry.text,
      span: makeLineSpan(entry.pageObj, entry),
    };
  });

  const exclusionRuleEntries = collectSectionLines("exclusions");
  const exclusionRules = exclusionRuleEntries.map((entry) => {
    markCoverage(
      entry.pageObj.page,
      entry.line,
      "excluded",
      "exclusion_rule",
      "exclusion rule",
    );
    return {
      text: entry.text,
      span: makeLineSpan(entry.pageObj, entry),
    };
  });

  // Output instructions
  const outputEntries = collectSectionLines("output");
  const output = buildSectionTextAndSpans(outputEntries);
  for (const entry of outputEntries) {
    markCoverage(
      entry.pageObj.page,
      entry.line,
      "included",
      "output",
      "output instruction",
    );
  }

  // Common prompt (may span multiple pages)
  const commonPromptEntries = collectSectionLines("common_prompt");
  const commonPromptInfo = buildSectionTextAndSpans(commonPromptEntries);
  const commonPromptText = commonPromptInfo.text;

  // Destinations table (general services)
  const destEntries = collectSectionLines("destinations");
  const destTableRows = parseMarkdownTable(destEntries);
  const destTableLines = new Set(
    destTableRows.flatMap((r) =>
      r.entries.map((e) => `${e.pageObj.page}:${e.line}`),
    ),
  );
  for (const entry of destEntries) {
    const key = `${entry.pageObj.page}:${entry.line}`;
    const isTable =
      destTableLines.has(key) ||
      !!parseTableRow(entry.text, { requireClosingPipe: false });
    const isKnownNote =
      destTableRows.length > 0 &&
      /^send\s+the\s+common\s+prompt\b/i.test(entry.text.trim());
    markCoverage(
      entry.pageObj.page,
      entry.line,
      isTable ? "included" : isKnownNote ? "excluded" : "uncertain",
      "destinations",
      isTable
        ? "destination table"
        : isKnownNote
          ? "destination instruction"
          : "unassigned destination text",
    );
  }

  // Bot prompts table (supports missing closing pipe and wrapped multi-line prompts)
  const botEntries = collectSectionLines("bot_prompts");
  const botTableRows = parseMarkdownTable(botEntries, {
    allowWrappedLastColumn: true,
  });
  const botTableLines = new Set(
    botTableRows.flatMap((r) =>
      r.entries.map((e) => `${e.pageObj.page}:${e.line}`),
    ),
  );
  for (const entry of botEntries) {
    const key = `${entry.pageObj.page}:${entry.line}`;
    const isTable =
      botTableLines.has(key) ||
      !!parseTableRow(entry.text, { requireClosingPipe: false });
    markCoverage(
      entry.pageObj.page,
      entry.line,
      isTable ? "included" : "uncertain",
      "bot_prompts",
      isTable ? "bot prompt table" : "unassigned bot prompt text",
    );
  }

  // Build rows: expand common prompt once per general service, keep bot prompts separate.
  const rows = [];
  const serviceRowIds = [];
  let nextOrder = 1;

  for (const tableRow of destTableRows) {
    const rec = tableRow.record;
    const label =
      rec.destination || rec.service || rec.name || tableRow.cells[1] || "";
    const parsedOrder = Number.parseInt(rec.order || tableRow.cells[0], 10);
    const order =
      Number.isSafeInteger(parsedOrder) && parsedOrder > 0
        ? parsedOrder
        : nextOrder;
    const mode = rec["requested mode"] || rec.mode || "Chat";
    const identifier = slugify(rec.identifier || label, `service-${order}`);
    const rowId = `row-${order}`;
    const account = normalizeOptionalField(rec.account);
    const thread = normalizeOptionalField(rec.thread);
    const dependsOn = parseDependsOnCell(rec["depends on"] || rec.inputs || "");
    const expectedOutput =
      normalizeOptionalField(rec.output) ||
      `${String(order).padStart(2, "0")}-${identifier}-r1.docx`;

    const resolved = resolvePlaceholdersInPrompt(commonPromptText, inputsMap);
    const mergedDepends = [
      ...new Set([...dependsOn, ...resolved.linkedRowIds]),
    ];

    rows.push({
      rowId,
      order,
      kind: "service",
      label,
      identifier,
      account,
      thread,
      threadMode: thread ? "continuation" : "new_chat",
      promptId: "prompt-common",
      rawPrompt: commonPromptText,
      prompt: resolved.prompt,
      promptFingerprint: fingerprint(resolved.prompt),
      unresolvedPlaceholders: resolved.unresolved,
      resolvedPlaceholders: resolved.resolved,
      mode,
      sourcePages: [...commonPromptInfo.sourcePages],
      sourceSpans: commonPromptInfo.sourceSpans.map((s) => ({ ...s })),
      requiredInputs: mergedDepends,
      dependsOn: mergedDepends,
      expectedOutput,
      status: "planned",
      revision: 1,
    });
    serviceRowIds.push(rowId);
    nextOrder = Math.max(nextOrder + 1, order + 1);
  }

  for (const entry of commonPromptEntries) {
    markCoverage(
      entry.pageObj.page,
      entry.line,
      serviceRowIds.length > 0 ? "included" : "uncertain",
      "common_prompt",
      serviceRowIds.length > 0
        ? "common prompt expanded per service"
        : "common prompt has no resolved service destinations",
      serviceRowIds,
    );
  }

  for (const tableRow of botTableRows) {
    const rec = tableRow.record;
    const rawBot = rec.bot || rec.name || tableRow.cells[0] || "";
    const label = /^bot\b/i.test(rawBot) ? rawBot : `Bot ${rawBot}`;
    const botSlug = slugify(rawBot, String(nextOrder));
    const identifier = slugify(rec.identifier || label, `bot-${botSlug}`);
    const mode = rec["requested mode"] || rec.mode || "Chat";
    const rawPrompt = rec.prompt ?? tableRow.cells[3] ?? "";
    const order = nextOrder;
    const rowId = `row-${order}`;
    const account = normalizeOptionalField(rec.account);
    const thread = normalizeOptionalField(rec.thread);
    const dependsOn = parseDependsOnCell(rec["depends on"] || rec.inputs || "");
    const expectedOutput =
      normalizeOptionalField(rec.output) ||
      `${String(order).padStart(2, "0")}-${identifier}-r1.docx`;

    const resolved = resolvePlaceholdersInPrompt(rawPrompt, inputsMap);
    const mergedDepends = [
      ...new Set([...dependsOn, ...resolved.linkedRowIds]),
    ];
    const botByPage = new Map();
    for (const e of tableRow.entries) {
      const list = botByPage.get(e.pageObj.page) || {
        pageObj: e.pageObj,
        entries: [],
      };
      list.entries.push(e);
      botByPage.set(e.pageObj.page, list);
    }
    const botSpans = [];
    for (const { pageObj, entries: pEntries } of botByPage.values()) {
      const sp = makeSpan(pageObj, pEntries);
      if (sp) botSpans.push(sp);
    }

    rows.push({
      rowId,
      order,
      kind: "bot",
      label,
      identifier,
      account,
      thread,
      threadMode: thread ? "continuation" : "new_chat",
      promptId: `prompt-bot-${botSlug}`,
      rawPrompt,
      prompt: resolved.prompt,
      promptFingerprint: fingerprint(resolved.prompt),
      unresolvedPlaceholders: resolved.unresolved,
      resolvedPlaceholders: resolved.resolved,
      mode,
      sourcePages: [...botByPage.keys()].sort((a, b) => a - b),
      sourceSpans: botSpans,
      requiredInputs: mergedDepends,
      dependsOn: mergedDepends,
      expectedOutput,
      status: "planned",
      revision: 1,
    });
    for (const e of tableRow.entries) {
      markCoverage(
        e.pageObj.page,
        e.line,
        "included",
        "bot_prompts",
        `bot prompt for ${identifier}`,
        [rowId],
      );
    }
    nextOrder += 1;
  }

  // Mark any leftover lines in "other" sections as uncertain so nothing is silently dropped.
  for (const section of sections.filter((s) => s.kind === "other")) {
    for (const entry of section.lines) {
      if (!lineCoverage.has(`${entry.pageObj.page}:${entry.line}`)) {
        markCoverage(
          entry.pageObj.page,
          entry.line,
          "uncertain",
          "other",
          "unassigned section text",
        );
      }
    }
  }

  // Build page-by-page coverage report
  const coverage = pages.map((pageObj) => {
    const items = [];
    if (pageObj.header) {
      items.push({
        type: "header",
        text: pageObj.header,
        status: "excluded",
        category: "running_header",
        reason: "repeated page header",
        rowIds: [],
      });
    }
    if (pageObj.unreadable) {
      items.push({
        type: "page",
        text: "",
        status: "unreadable",
        category: pageObj.scanDetected ? "scanned_page" : "unreadable_page",
        reason:
          pageObj.unreadableRegions?.[0]?.reason || "no readable text layer",
        rowIds: [],
      });
    } else {
      for (const lineEntry of pageObj.lines) {
        const cov = lineCoverage.get(`${pageObj.page}:${lineEntry.line}`) || {
          status: "excluded",
          category: "unclassified",
          reason: "not assigned to any prompt",
          rowIds: [],
        };
        items.push({
          type: "line",
          line: lineEntry.line,
          startOffset: lineEntry.start,
          endOffset: lineEntry.end,
          text: lineEntry.text,
          status: cov.status,
          category: cov.category,
          reason: cov.reason,
          rowIds: cov.rowIds,
        });
      }
    }
    if (pageObj.footer) {
      items.push({
        type: "footer",
        text: pageObj.footer,
        status: "excluded",
        category: "running_footer",
        reason: "repeated page footer",
        rowIds: [],
      });
    }
    return {
      page: pageObj.page,
      unreadable: Boolean(pageObj.unreadable),
      ocrUsed: Boolean(pageObj.ocrUsed),
      scanDetected: Boolean(pageObj.scanDetected),
      unreadableRegions: [...(pageObj.unreadableRegions || [])],
      items,
      includedCount: items.filter((i) => i.status === "included").length,
      excludedCount: items.filter((i) => i.status === "excluded").length,
      unreadableCount: items.filter((i) => i.status === "unreadable").length,
      uncertainCount: items.filter((i) => i.status === "uncertain").length,
    };
  });

  const untrustedDirectives = scanUntrustedDirectives(pages);
  const ambiguousIssues = scanAmbiguousRecipients(
    sections,
    destTableRows.length > 0,
    botTableRows.length > 0,
  );

  const savedBindings =
    options.bindings && typeof options.bindings === "object"
      ? structuredClone(options.bindings)
      : null;

  const plan = {
    ok: true,
    planId,
    briefId,
    source: extracted.source,
    sourceSha256: extracted.sha256,
    sourceBytes: extracted.bytes,
    languages: extracted.languages,
    totalPages: extracted.totalPages,
    pages,
    bindings: savedBindings,
    goal,
    requirements,
    commonPrompt: {
      promptId: "prompt-common",
      text: commonPromptText,
      fingerprint: fingerprint(commonPromptText),
      sourcePages: commonPromptInfo.sourcePages,
      sourceSpans: commonPromptInfo.sourceSpans,
    },
    exclusions: {
      quotedExamples,
      forbiddenTopics,
      rules: exclusionRules,
    },
    output,
    outputFolder:
      options.outputFolder || `TB Research/${slugify(briefId, "brief")}`,
    maxPromptBytes,
    rows,
    coverage,
    untrustedDirectives,
    ambiguousIssues,
    limits: {
      maxRows: LIMITS.rows,
      maxInputs: LIMITS.inputs,
      maxPages: LIMITS.pages,
      maxPromptBytes,
    },
    outboundSubmissions: 0,
  };

  plan.validation = validatePlan(plan, {
    bindings: options.bindings,
    maxPromptBytes,
    inputs: inputsMap,
  });

  return plan;
}

function checkDependencyGraph(rows) {
  const issues = [];
  const byId = new Map();
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    if (byId.has(row.rowId)) {
      issues.push({
        code: "repeated_row",
        blocking: true,
        rowId: row.rowId,
        message: `Row ID ${row.rowId} appears more than once.`,
      });
    } else {
      byId.set(row.rowId, row);
    }
    if (i > 0 && row.order <= rows[i - 1].order) {
      issues.push({
        code: "invalid_order",
        blocking: true,
        rowId: row.rowId,
        message: `Row ${row.rowId} order (${row.order}) must be greater than previous row (${rows[i - 1].order}).`,
      });
    }
  }

  for (const row of rows) {
    const deps = Array.isArray(row.dependsOn) ? row.dependsOn : [];
    const seen = new Set();
    for (const dep of deps) {
      if (seen.has(dep)) {
        issues.push({
          code: "repeated_input",
          blocking: true,
          rowId: row.rowId,
          input: dep,
          message: `Row ${row.rowId} lists input ${dep} more than once.`,
        });
        continue;
      }
      seen.add(dep);
      const target = byId.get(dep);
      if (!target) {
        issues.push({
          code: "missing_input",
          blocking: true,
          rowId: row.rowId,
          input: dep,
          message: `Row ${row.rowId} depends on missing input ${dep}.`,
        });
      }
    }
  }

  const visited = new Set();
  const flaggedCycles = new Set();
  const walk = (row, stack) => {
    if (stack.has(row.rowId)) {
      if (!flaggedCycles.has(row.rowId)) {
        flaggedCycles.add(row.rowId);
        issues.push({
          code: "cycle",
          blocking: true,
          rowId: row.rowId,
          message: `Dependency cycle detected involving ${row.rowId}.`,
        });
      }
      return;
    }
    if (visited.has(row.rowId)) return;
    stack.add(row.rowId);
    for (const dep of row.dependsOn || []) {
      const target = byId.get(dep);
      if (target) walk(target, stack);
    }
    stack.delete(row.rowId);
    visited.add(row.rowId);
  };
  for (const row of rows) walk(row, new Set());

  for (const row of rows) {
    for (const dep of row.dependsOn || []) {
      const target = byId.get(dep);
      if (
        target &&
        target.order >= row.order &&
        !flaggedCycles.has(row.rowId)
      ) {
        issues.push({
          code: "input_after_row",
          blocking: true,
          rowId: row.rowId,
          input: dep,
          message: `Row ${row.rowId} (order ${row.order}) depends on ${dep} (order ${target.order}), which does not come earlier.`,
        });
      }
    }
  }

  return issues;
}

/**
 * Validate a parsed plan for unreadable pages, ambiguous recipients,
 * exclusions, untrusted directives, placeholders, dependency graph,
 * recipient boundaries, modes, and prompt byte limits.
 */
function validatePlan(plan, options = {}) {
  const blockingIssues = [];
  const warnings = [];
  const rowIssues = {};
  const maxPromptBytes =
    Number.isSafeInteger(options.maxPromptBytes) && options.maxPromptBytes > 0
      ? options.maxPromptBytes
      : plan.maxPromptBytes || LIMITS.defaultMaxPromptBytes;
  const bindings =
    options.bindings && typeof options.bindings === "object"
      ? options.bindings
      : plan.bindings && typeof plan.bindings === "object"
        ? plan.bindings
        : null;

  const addIssue = (issue) => {
    if (issue.blocking) blockingIssues.push(issue);
    else warnings.push(issue);
    if (issue.rowId) {
      if (!rowIssues[issue.rowId]) rowIssues[issue.rowId] = [];
      rowIssues[issue.rowId].push(issue);
    }
  };

  // 1. Unreadable / scanned pages and page limit
  const pageCount = Math.max(
    Array.isArray(plan.pages) ? plan.pages.length : 0,
    Number.isSafeInteger(plan.totalPages) ? plan.totalPages : 0,
  );
  if (pageCount > LIMITS.pages) {
    addIssue({
      code: "too_many_pages",
      blocking: true,
      message: `Brief has ${pageCount} pages; maximum allowed is ${LIMITS.pages}.`,
    });
  }
  for (const page of plan.pages || []) {
    if (page.unreadable) {
      addIssue({
        code: "unreadable_page",
        blocking: true,
        page: page.page,
        message: `unreadable page ${page.page}`,
      });
    }
  }

  // 1b. Any uncovered/uncertain text blocks approval so nothing is silently lost.
  for (const pageCov of plan.coverage || []) {
    for (const item of pageCov.items || []) {
      if (item.status === "uncertain") {
        addIssue({
          code: "uncertain_text",
          blocking: true,
          page: pageCov.page,
          line: item.line,
          message: `Unassigned text on page ${pageCov.page}${item.line ? ` line ${item.line}` : ""} was not included in any row.`,
        });
      }
    }
  }

  // 2. Ambiguous recipient prose
  for (const issue of plan.ambiguousIssues || []) {
    addIssue({ ...issue, blocking: true });
  }

  // 3. Untrusted PDF directives
  for (const issue of plan.untrustedDirectives || []) {
    addIssue({ ...issue, blocking: true });
  }

  // 4. Row count limit and non-empty active plan requirement
  const rows = Array.isArray(plan.rows) ? plan.rows : [];
  if (rows.length === 0) {
    addIssue({
      code: "empty_plan",
      blocking: true,
      message: "Plan has no rows to review or run.",
    });
  }
  const activeRows = rows.filter((r) => r.status !== "skipped");
  if (rows.length > 0 && activeRows.length === 0) {
    addIssue({
      code: "empty_plan",
      blocking: true,
      message: "All rows are skipped; nothing remains to run.",
    });
  }
  if (rows.length > LIMITS.rows) {
    addIssue({
      code: "too_many_rows",
      blocking: true,
      message: `Plan has ${rows.length} rows; maximum allowed is ${LIMITS.rows}.`,
    });
  }

  // 4b. Active row must not depend on a skipped row.
  const skippedIds = new Set(
    rows.filter((r) => r.status === "skipped").map((r) => r.rowId),
  );
  for (const row of activeRows) {
    for (const dep of row.dependsOn || []) {
      if (skippedIds.has(dep)) {
        addIssue({
          code: "missing_input",
          blocking: true,
          rowId: row.rowId,
          input: dep,
          message: `Row ${row.rowId} depends on skipped row ${dep}.`,
        });
      }
    }
  }

  // 5. Dependency graph (matches TB-37B reason codes)
  for (const issue of checkDependencyGraph(rows)) {
    addIssue(issue);
  }

  // 6. Build bot prompt ownership map for recipient boundary checks
  const botPromptsByIdentifier = new Map();
  for (const row of rows) {
    if (row.kind === "bot" && row.prompt) {
      botPromptsByIdentifier.set(row.identifier, row.prompt);
    }
  }

  const quotedTexts = (plan.exclusions?.quotedExamples || [])
    .map((q) => q.text)
    .filter((t) => typeof t === "string" && t.length > 0);
  const seenDestinationPrompt = new Set();

  for (const row of rows) {
    if (row.status === "skipped") continue;

    if (!isValidId(row.rowId)) {
      addIssue({
        code: "invalid_id",
        blocking: true,
        rowId: row.rowId,
        message: `Row ID ${row.rowId} is invalid.`,
      });
    }
    if (!isValidId(row.identifier)) {
      addIssue({
        code: "invalid_id",
        blocking: true,
        rowId: row.rowId,
        message: `Destination identifier ${row.identifier} is invalid.`,
      });
    }
    if (!MODES.includes(row.mode)) {
      addIssue({
        code: "unsupported_mode",
        blocking: true,
        rowId: row.rowId,
        message: `Row ${row.rowId} requests unsupported mode "${row.mode}".`,
      });
    }

    // Binding check: exact identifier only — never infer from similar name.
    let rowMaxBytes = maxPromptBytes;
    if (bindings) {
      if (!Object.hasOwn(bindings, row.identifier)) {
        addIssue({
          code: "ambiguous_recipients",
          blocking: true,
          rowId: row.rowId,
          identifier: row.identifier,
          message: `No exact binding found for "${row.identifier}". TB never infers identity from a similar name.`,
        });
      } else {
        const binding = bindings[row.identifier];
        if (
          Array.isArray(binding.supportedModes) &&
          !binding.supportedModes.includes(row.mode)
        ) {
          addIssue({
            code: "unsupported_mode",
            blocking: true,
            rowId: row.rowId,
            identifier: row.identifier,
            message: `${row.identifier} does not support mode "${row.mode}".`,
          });
        }
        if (
          Number.isSafeInteger(binding.maxPromptBytes) &&
          binding.maxPromptBytes > 0
        ) {
          rowMaxBytes = Math.min(rowMaxBytes, binding.maxPromptBytes);
        }
      }
    }

    // Prompt byte limit (never truncate)
    const promptBytes = Buffer.byteLength(row.prompt || "", "utf8");
    if (promptBytes === 0) {
      addIssue({
        code: "empty_prompt",
        blocking: true,
        rowId: row.rowId,
        message: `Row ${row.rowId} has an empty prompt.`,
      });
    } else if (promptBytes > rowMaxBytes) {
      addIssue({
        code: "prompt_too_long",
        blocking: true,
        rowId: row.rowId,
        bytes: promptBytes,
        limit: rowMaxBytes,
        message: `Row ${row.rowId} prompt is ${promptBytes} bytes (limit ${rowMaxBytes}). Nothing was truncated.`,
      });
    }

    // Unresolved placeholders
    const unresolved =
      Array.isArray(row.unresolvedPlaceholders) &&
      row.unresolvedPlaceholders.length > 0
        ? row.unresolvedPlaceholders
        : extractPlaceholders(row.prompt || "");
    for (const placeholder of unresolved) {
      addIssue({
        code: "missing_input",
        blocking: true,
        rowId: row.rowId,
        placeholder,
        message: `Row ${row.rowId} has unresolved placeholder {{${placeholder}}}.`,
      });
    }

    // Exclusion leakage (quoted examples must never be sent)
    for (const quoted of quotedTexts) {
      if ((row.prompt || "").includes(quoted)) {
        addIssue({
          code: "exclusion_leaked",
          blocking: true,
          rowId: row.rowId,
          message: `Row ${row.rowId} contains an excluded quoted example.`,
        });
      }
    }

    // Recipient boundaries: no bot prompt leaked to a service or another bot.
    if (row.kind === "service") {
      for (const [botId, botPrompt] of botPromptsByIdentifier) {
        if (botPrompt && (row.prompt || "").includes(botPrompt)) {
          addIssue({
            code: "recipient_boundary",
            blocking: true,
            rowId: row.rowId,
            message: `Service row ${row.rowId} (${row.identifier}) contains bot prompt belonging to ${botId}.`,
          });
        }
      }
    } else if (row.kind === "bot") {
      for (const [otherBotId, otherPrompt] of botPromptsByIdentifier) {
        if (
          otherBotId !== row.identifier &&
          otherPrompt &&
          (row.prompt || "").includes(otherPrompt)
        ) {
          addIssue({
            code: "recipient_boundary",
            blocking: true,
            rowId: row.rowId,
            message: `Bot row ${row.rowId} (${row.identifier}) contains prompt belonging to ${otherBotId}.`,
          });
        }
      }
    }

    // Duplicate destination + prompt conflict
    const key = `${row.identifier}|${row.account || ""}|${row.promptId}|${fingerprint(row.prompt || "").sha256}`;
    if (seenDestinationPrompt.has(key)) {
      addIssue({
        code: "conflict",
        blocking: true,
        rowId: row.rowId,
        message: `Duplicate submission detected for ${row.identifier} (${row.promptId}).`,
      });
    } else {
      seenDestinationPrompt.add(key);
    }
  }

  // Informational reminder when brief lists forbidden topics
  if ((plan.exclusions?.forbiddenTopics || []).length > 0) {
    warnings.push({
      code: "forbidden_topic",
      blocking: false,
      message: `Brief lists ${plan.exclusions.forbiddenTopics.length} forbidden-topic restriction line(s).`,
    });
  }

  const reviewRequired = blockingIssues.length > 0;
  return {
    ok: !reviewRequired,
    reviewRequired,
    blockingIssues,
    warnings,
    rowIssues,
  };
}

// --- Editable review table model (pure & immutable) ---

function cloneRow(row) {
  return {
    ...row,
    promptFingerprint: fingerprint(row.prompt || ""),
    sourcePages: [...(row.sourcePages || [])],
    sourceSpans: (row.sourceSpans || []).map((s) => ({ ...s })),
    requiredInputs: [...(row.requiredInputs || [])],
    dependsOn: [...(row.dependsOn || [])],
    unresolvedPlaceholders: [...(row.unresolvedPlaceholders || [])],
    resolvedPlaceholders: (row.resolvedPlaceholders || []).map((p) => ({
      ...p,
    })),
  };
}

function collectDependents(rows, changedIds) {
  const result = new Set(changedIds);
  let grew = true;
  while (grew) {
    grew = false;
    for (const row of rows) {
      if (result.has(row.rowId)) continue;
      if ((row.dependsOn || []).some((dep) => result.has(dep))) {
        result.add(row.rowId);
        grew = true;
      }
    }
  }
  return [...result];
}

function refreshReview(review, rows, metaPatch = {}) {
  const nextRows = rows.map(cloneRow);
  const validation = validatePlan(
    { ...review.plan, rows: nextRows },
    { bindings: review.bindings, maxPromptBytes: review.maxPromptBytes },
  );
  return {
    ...review,
    rows: nextRows,
    validation,
    ...metaPatch,
  };
}

function createPlanReview(plan, options = {}) {
  const bindings =
    options.bindings && typeof options.bindings === "object"
      ? structuredClone(options.bindings)
      : plan.bindings && typeof plan.bindings === "object"
        ? structuredClone(plan.bindings)
        : null;
  const maxPromptBytes =
    Number.isSafeInteger(options.maxPromptBytes) && options.maxPromptBytes > 0
      ? options.maxPromptBytes
      : plan.maxPromptBytes || LIMITS.defaultMaxPromptBytes;
  const rows = (plan.rows || []).map(cloneRow);
  const validation = validatePlan(
    { ...plan, rows },
    { bindings, maxPromptBytes },
  );
  return {
    plan,
    bindings,
    maxPromptBytes,
    rows,
    lastApprovedRows: null,
    validation,
    approved: false,
    approvedBy: null,
    approvedAt: null,
    reReviewRequired: false,
    changedRowIds: [],
    planRevision: 1,
    outboundSubmissions: 0,
  };
}

function getReviewTable(review) {
  const activeRows = review.rows.filter((r) => r.status !== "skipped");
  return {
    planId: review.plan.planId,
    briefId: review.plan.briefId,
    planRevision: review.planRevision,
    approved: review.approved,
    reReviewRequired: review.reReviewRequired,
    changedRowIds: [...review.changedRowIds],
    rows: review.rows.map((row) => ({
      rowId: row.rowId,
      order: row.order,
      kind: row.kind,
      label: row.label,
      identifier: row.identifier,
      account: row.account,
      thread: row.thread,
      threadMode: row.threadMode,
      promptId: row.promptId,
      prompt: row.prompt,
      promptBytes: row.promptFingerprint.bytes,
      promptSha256: row.promptFingerprint.sha256,
      mode: row.mode,
      sourcePages: [...row.sourcePages],
      sourceSpans: row.sourceSpans.map((s) => ({ ...s })),
      requiredInputs: [...row.requiredInputs],
      dependsOn: [...row.dependsOn],
      expectedOutput: row.expectedOutput,
      status: row.status,
      skipReason: row.skipReason || null,
      revision: row.revision,
      issues: review.validation.rowIssues[row.rowId] || [],
    })),
    summary: {
      totalRows: review.rows.length,
      expectedSubmissions: activeRows.length,
      skippedRows: review.rows.length - activeRows.length,
      outboundSubmissions: 0,
      outputFolder: review.plan.outputFolder,
      limits: { ...review.plan.limits, maxPromptBytes: review.maxPromptBytes },
    },
    coverage: review.plan.coverage,
    exclusions: review.plan.exclusions,
    blockingIssues: review.validation.blockingIssues,
    warnings: review.validation.warnings,
    reviewRequired: review.validation.reviewRequired,
  };
}

function editReviewRow(review, rowId, patch = {}, options = {}) {
  const index = review.rows.findIndex((r) => r.rowId === rowId);
  if (index === -1) {
    return { ok: false, reason: "row_not_found", review };
  }
  const current = review.rows[index];
  const updated = cloneRow(current);

  if (typeof patch.prompt === "string") {
    const resolved = resolvePlaceholdersInPrompt(
      patch.prompt,
      options.inputs || {},
    );
    updated.rawPrompt = patch.prompt;
    updated.prompt = resolved.prompt;
    updated.unresolvedPlaceholders = resolved.unresolved;
    updated.resolvedPlaceholders = resolved.resolved;
    updated.promptFingerprint = fingerprint(updated.prompt);
    if (resolved.linkedRowIds.length > 0) {
      updated.dependsOn = [
        ...new Set([...updated.dependsOn, ...resolved.linkedRowIds]),
      ];
      updated.requiredInputs = [...updated.dependsOn];
    }
  }
  if (typeof patch.mode === "string") updated.mode = patch.mode;
  if (patch.account !== undefined) updated.account = patch.account;
  if (patch.thread !== undefined) {
    updated.thread = patch.thread;
    updated.threadMode = patch.thread ? "continuation" : "new_chat";
  }
  if (typeof patch.label === "string") updated.label = patch.label;
  if (typeof patch.identifier === "string")
    updated.identifier = patch.identifier;
  if (Array.isArray(patch.dependsOn)) {
    updated.dependsOn = [...patch.dependsOn];
    updated.requiredInputs = [...patch.dependsOn];
  }
  if (typeof patch.expectedOutput === "string") {
    updated.expectedOutput = patch.expectedOutput;
  }

  const nextRows = review.rows.map((r, i) => (i === index ? updated : r));
  const changedSet = collectDependents(nextRows, [rowId]);
  const wasApproved = review.approved || review.reReviewRequired;
  const nextReview = refreshReview(review, nextRows, {
    approved: false,
    reReviewRequired: wasApproved,
    changedRowIds: wasApproved
      ? [...new Set([...review.changedRowIds, ...changedSet])]
      : [],
    planRevision: wasApproved ? review.planRevision + 1 : review.planRevision,
  });
  return { ok: true, review: nextReview };
}

function reorderReviewRows(review, orderedRowIds) {
  if (
    !Array.isArray(orderedRowIds) ||
    orderedRowIds.length !== review.rows.length
  ) {
    return { ok: false, reason: "invalid_order", review };
  }
  const byId = new Map(review.rows.map((r) => [r.rowId, r]));
  const seen = new Set();
  const nextRows = [];
  for (let i = 0; i < orderedRowIds.length; i += 1) {
    const id = orderedRowIds[i];
    if (!byId.has(id) || seen.has(id)) {
      return { ok: false, reason: "invalid_order", review };
    }
    seen.add(id);
    nextRows.push({ ...cloneRow(byId.get(id)), order: i + 1 });
  }
  const wasApproved = review.approved || review.reReviewRequired;
  const movedIds = nextRows
    .filter((row) => row.order !== byId.get(row.rowId).order)
    .map((row) => row.rowId);
  const nextReview = refreshReview(review, nextRows, {
    approved: false,
    reReviewRequired: wasApproved && movedIds.length > 0,
    changedRowIds:
      wasApproved && movedIds.length > 0
        ? [...new Set([...review.changedRowIds, ...movedIds])]
        : review.changedRowIds,
    planRevision:
      wasApproved && movedIds.length > 0
        ? review.planRevision + 1
        : review.planRevision,
  });
  return { ok: true, review: nextReview };
}

function toggleSkipRow(review, rowId, skipped, reason = null) {
  const index = review.rows.findIndex((r) => r.rowId === rowId);
  if (index === -1) {
    return { ok: false, reason: "row_not_found", review };
  }
  const nextRows = review.rows.map((row, i) => {
    if (i !== index) return row;
    return {
      ...cloneRow(row),
      status: skipped ? "skipped" : "planned",
      skipReason: skipped ? reason || "user request" : null,
    };
  });
  const wasApproved = review.approved || review.reReviewRequired;
  const changedSet = collectDependents(nextRows, [rowId]);
  const nextReview = refreshReview(review, nextRows, {
    approved: false,
    reReviewRequired: wasApproved,
    changedRowIds: wasApproved
      ? [...new Set([...review.changedRowIds, ...changedSet])]
      : [],
    planRevision: wasApproved ? review.planRevision + 1 : review.planRevision,
  });
  return { ok: true, review: nextReview };
}

function rowContentChanged(before, after) {
  return (
    before.prompt !== after.prompt ||
    before.mode !== after.mode ||
    before.identifier !== after.identifier ||
    before.label !== after.label ||
    before.kind !== after.kind ||
    before.account !== after.account ||
    before.thread !== after.thread ||
    JSON.stringify(before.sourcePages || []) !==
      JSON.stringify(after.sourcePages || []) ||
    JSON.stringify(before.dependsOn || []) !==
      JSON.stringify(after.dependsOn || [])
  );
}

function approveReview(review, { by, at = 0 } = {}) {
  if (by !== "person") {
    return { ok: false, reason: "person_required", review };
  }
  if (review.validation.reviewRequired) {
    return {
      ok: false,
      reason: "review_required",
      issues: review.validation.blockingIssues,
      review,
    };
  }
  const prevApproved = Array.isArray(review.lastApprovedRows)
    ? new Map(review.lastApprovedRows.map((r) => [r.rowId, r]))
    : null;
  const approvedRows = review.rows.map((row) => {
    const cloned = cloneRow(row);
    if (review.reReviewRequired && prevApproved) {
      const prev = prevApproved.get(row.rowId);
      if (
        prev &&
        prev.status !== "skipped" &&
        cloned.status !== "skipped" &&
        rowContentChanged(prev, cloned)
      ) {
        cloned.revision = prev.revision + 1;
      } else if (prev) {
        cloned.revision = prev.revision;
      }
    }
    return cloned;
  });
  return {
    ok: true,
    review: {
      ...review,
      rows: approvedRows,
      lastApprovedRows: approvedRows.map(cloneRow),
      approved: true,
      approvedBy: "person",
      approvedAt: at,
      reReviewRequired: false,
      changedRowIds: [],
    },
  };
}

function buildPromptRef(row, revision = row.revision) {
  return slugify(`${row.promptId}-${row.rowId}-r${revision}`, row.rowId);
}

function buildContractContent(row, promptStore, revision = row.revision) {
  const ref = buildPromptRef(row, revision);
  const text = row.prompt || "";
  promptStore[ref] = text;
  const fp = fingerprint(text);
  return {
    kind: row.kind,
    label: row.label,
    identifier: row.identifier,
    account: row.account ?? null,
    thread: row.thread ?? null,
    promptId: row.promptId,
    prompt: { ref, sha256: fp.sha256, bytes: fp.bytes },
    mode: row.mode,
    sourcePages: [...(row.sourcePages || [])],
    dependsOn: [...(row.dependsOn || [])],
  };
}

/**
 * Convert a person-approved review into the exact input shape for TB-37B's
 * `research-state.create({ projectId, at, rows, maxUnresolved? })`.
 * Skipped rows are excluded so they never arrive as `planned`.
 */
function toResearchStateInput(
  review,
  { projectId, at = 0, maxUnresolved } = {},
) {
  if (!isValidId(projectId)) {
    return { ok: false, reason: "invalid_project_id" };
  }
  if (!review?.approved || review.approvedBy !== "person") {
    return { ok: false, reason: "approval_required" };
  }
  if (review.validation.reviewRequired) {
    return {
      ok: false,
      reason: "review_required",
      issues: review.validation.blockingIssues,
    };
  }
  const promptStore = {};
  const skippedRowIds = [];
  const rows = [];
  for (const row of review.rows) {
    if (row.status === "skipped") {
      skippedRowIds.push(row.rowId);
      continue;
    }
    rows.push({
      rowId: row.rowId,
      order: row.order,
      content: buildContractContent(row, promptStore, row.revision),
    });
  }
  const input = { projectId, at, rows };
  if (maxUnresolved !== undefined) input.maxUnresolved = maxUnresolved;
  return { ok: true, input, promptStore, skippedRowIds };
}

/**
 * Build TB-37B `skip` and `revise` events representing the diff between two
 * person-approved reviews, ready for `applyAll`.
 * Refuses unapproved reviews and diffs that TB-37B cannot represent (unskip,
 * reorder, or added/removed rows).
 */
function toResearchStateRevisionEvents(
  beforeReview,
  afterReview,
  { projectId, at = 0, by = "person" } = {},
) {
  if (by !== "person") {
    return { ok: false, reason: "person_required" };
  }
  if (!isValidId(projectId)) {
    return { ok: false, reason: "invalid_project_id" };
  }
  if (
    !beforeReview?.approved ||
    beforeReview.approvedBy !== "person" ||
    !afterReview?.approved ||
    afterReview.approvedBy !== "person"
  ) {
    return { ok: false, reason: "approval_required" };
  }
  if (afterReview.validation.reviewRequired) {
    return {
      ok: false,
      reason: "review_required",
      issues: afterReview.validation.blockingIssues,
    };
  }

  const beforeIds = beforeReview.rows.map((r) => r.rowId);
  const afterIds = afterReview.rows.map((r) => r.rowId);
  if (
    beforeIds.length !== afterIds.length ||
    !beforeIds.every((id) => afterIds.includes(id))
  ) {
    return { ok: false, reason: "unsupported_row_change" };
  }
  if (!beforeIds.every((id, idx) => afterIds[idx] === id)) {
    return { ok: false, reason: "unsupported_reorder" };
  }

  const beforeById = new Map(beforeReview.rows.map((r) => [r.rowId, r]));
  const events = [];
  const promptStore = {};
  const changedRowIds = [];

  for (const after of afterReview.rows) {
    const before = beforeById.get(after.rowId);
    if (before.order !== after.order) {
      return { ok: false, reason: "unsupported_reorder" };
    }
    if (before.status === "skipped" && after.status !== "skipped") {
      return { ok: false, reason: "unsupported_unskip", rowId: after.rowId };
    }
    if (before.status !== "skipped" && after.status === "skipped") {
      changedRowIds.push(after.rowId);
      events.push({
        type: "skip",
        projectId,
        by,
        at,
        rowId: after.rowId,
        revision: before.revision,
        reason: after.skipReason || "user request",
      });
      continue;
    }
    if (after.status === "skipped") continue;
    if (rowContentChanged(before, after)) {
      const nextRevision =
        after.revision > before.revision ? after.revision : before.revision + 1;
      changedRowIds.push(after.rowId);
      events.push({
        type: "revise",
        projectId,
        by,
        at,
        rowId: after.rowId,
        revision: before.revision,
        content: buildContractContent(after, promptStore, nextRevision),
      });
    }
  }

  return { ok: true, events, promptStore, changedRowIds };
}

module.exports = {
  LIMITS,
  MODES,
  approveReview,
  createPlanReview,
  editReviewRow,
  extractPlaceholders,
  fingerprint,
  getReviewTable,
  isValidId,
  parseResearchBrief,
  reorderReviewRows,
  resolvePlaceholdersInPrompt,
  toggleSkipRow,
  toResearchStateInput,
  toResearchStateRevisionEvents,
  validatePlan,
};
