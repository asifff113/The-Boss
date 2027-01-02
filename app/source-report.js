// TB-17. Compare sources and write a report.
//
// Everything here is local and dependency free. The caller supplies the text of
// documents it already has permission to read, together with the link and the
// retrieval date of each one. There is no network call, no provider call, no
// file picker and no desktop input in this module, so an unavailable page is
// simply a document that reports `Status: unavailable`.
//
// Every factual cell of the comparison table carries either a source (link plus
// retrieval date) or an explicit unknown. A row can be refreshed on its own,
// and the other rows are copied through untouched.
const fs = require("node:fs");

const UNKNOWN = "unknown";

function parseSourceDocument(text, meta = {}) {
  if (typeof text !== "string")
    throw new TypeError("Source text must be a string.");
  const lines = text.split(/\r?\n/);
  const head = {};
  const facts = {};
  let inFacts = false;
  for (const line of lines) {
    if (!inFacts) {
      if (line.trim() === "---") {
        inFacts = true;
        continue;
      }
      const match = /^([A-Za-z][A-Za-z ]*):[ \t]*(.*)$/.exec(line.trim());
      if (match) head[match[1].trim().toLowerCase()] = match[2].trim();
      continue;
    }
    if (!line.trim()) continue;
    const match = /^([^:]+):[ \t]*(.*)$/.exec(line.trim());
    if (!match) continue;
    const field = match[1].trim();
    const value = match[2].trim();
    if (!field) continue;
    // A field repeated inside one document disagrees with itself, so the later
    // value wins and the earlier one is kept as a note.
    if (Object.hasOwn(facts, field)) {
      facts[field] = { value, note: `also stated as ${facts[field].value}` };
    } else {
      facts[field] = { value, note: "" };
    }
  }
  const available =
    (head.status || "available").toLowerCase() !== "unavailable";
  const source = {
    id: meta.id || head.id || "",
    title: meta.title || head.title || "",
    link: meta.link || head.link || "",
    retrievedAt: meta.retrievedAt || head.retrieved || "",
    available,
    facts: available ? facts : {},
  };
  if (!source.id) throw new Error("A source needs an id.");
  return source;
}

function collectFields(sources, fields) {
  if (Array.isArray(fields) && fields.length) return [...fields];
  const seen = [];
  for (const source of sources) {
    for (const field of Object.keys(source.facts)) {
      if (!seen.includes(field)) seen.push(field);
    }
  }
  return seen;
}

function cellFor(source, field) {
  if (!source.available) {
    return {
      sourceId: source.id,
      status: UNKNOWN,
      value: null,
      link: source.link,
      retrievedAt: source.retrievedAt,
      note: "source unavailable",
    };
  }
  const fact = source.facts[field];
  if (!fact || !fact.value) {
    return {
      sourceId: source.id,
      status: UNKNOWN,
      value: null,
      link: source.link,
      retrievedAt: source.retrievedAt,
      note: "not stated",
    };
  }
  return {
    sourceId: source.id,
    status: "sourced",
    value: fact.value,
    link: source.link,
    retrievedAt: source.retrievedAt,
    note: fact.note || "",
  };
}

function buildRow(sources, field) {
  const cells = sources.map((source) => cellFor(source, field));
  const stated = cells.filter((cell) => cell.status === "sourced");
  const values = [...new Set(stated.map((cell) => cell.value))];
  return {
    field,
    cells,
    conflicts: values.length > 1 ? values : [],
    missing: cells
      .filter((cell) => cell.status === UNKNOWN)
      .map((c) => c.sourceId),
  };
}

function buildComparison(sources, options = {}) {
  if (!Array.isArray(sources) || sources.length < 2) {
    throw new Error("A comparison needs at least two sources.");
  }
  const fields = collectFields(sources, options.fields);
  return {
    fields,
    sources: sources.map((source) => ({
      id: source.id,
      title: source.title,
      link: source.link,
      retrievedAt: source.retrievedAt,
      available: source.available,
    })),
    unavailable: sources.filter((s) => !s.available).map((s) => s.id),
    rows: fields.map((field) => buildRow(sources, field)),
    refreshed: [],
  };
}

// Replace one row with a freshly read source. Every other row is copied through
// by reference, so unrelated work is never rewritten. Only the refreshed
// source's cell is rebuilt; the other cells of that row come from the table as
// it already stands, so no earlier source is read again.
function refreshRow(table, field, source) {
  const index = table.rows.findIndex((row) => row.field === field);
  if (index < 0) throw new Error(`No row called ${field}.`);
  const previous = table.rows[index];
  const known = table.sources.some((entry) => entry.id === source.id);
  if (!known) throw new Error(`No source called ${source.id}.`);
  const cells = previous.cells.map((cell) =>
    cell.sourceId === source.id ? cellFor(source, field) : cell,
  );
  const stated = cells.filter((cell) => cell.status === "sourced");
  const values = [...new Set(stated.map((cell) => cell.value))];
  const row = {
    field,
    cells,
    conflicts: values.length > 1 ? values : [],
    missing: cells
      .filter((cell) => cell.status === UNKNOWN)
      .map((c) => c.sourceId),
  };
  const rows = [...table.rows];
  rows[index] = row;
  return {
    ...table,
    fields: table.fields.includes(field)
      ? table.fields
      : [...table.fields, field],
    sources: table.sources.map((entry) =>
      entry.id === source.id
        ? {
            id: source.id,
            title: source.title,
            link: source.link,
            retrievedAt: source.retrievedAt,
            available: source.available,
          }
        : entry,
    ),
    unavailable: table.sources
      .map((entry) => (entry.id === source.id ? source : entry))
      .filter((entry) => !entry.available)
      .map((entry) => entry.id),
    rows,
    refreshed: [...table.refreshed, { field, sourceId: source.id }],
  };
}

// A factual cell is acceptable only when it names a source with a link and a
// retrieval date, or when it says explicitly that the value is unknown.
function validateTable(table) {
  const problems = [];
  for (const row of table.rows) {
    if (!row.cells.length) problems.push(`${row.field}: no cells`);
    for (const cell of row.cells) {
      if (cell.status === UNKNOWN) {
        if (cell.value !== null)
          problems.push(`${row.field}/${cell.sourceId}: unknown with a value`);
        continue;
      }
      if (cell.status !== "sourced") {
        problems.push(
          `${row.field}/${cell.sourceId}: unknown status ${cell.status}`,
        );
        continue;
      }
      if (!cell.value)
        problems.push(`${row.field}/${cell.sourceId}: empty value`);
      if (!cell.link) problems.push(`${row.field}/${cell.sourceId}: no link`);
      if (!cell.retrievedAt)
        problems.push(`${row.field}/${cell.sourceId}: no retrieval date`);
    }
  }
  return problems;
}

function cellText(cell) {
  if (cell.status === UNKNOWN) return `unknown (${cell.note || "not stated"})`;
  return cell.value;
}

function escapeCell(text) {
  return String(text).replaceAll("|", "\\|").replaceAll("\n", " ");
}

function toMarkdownTable(table) {
  const header = [
    "Field",
    ...table.sources.map((source) => source.title || source.id),
  ];
  const lines = [
    `| ${header.map(escapeCell).join(" | ")} |`,
    `| ${header.map(() => "---").join(" | ")} |`,
  ];
  for (const row of table.rows) {
    const cells = row.cells.map((cell) => escapeCell(cellText(cell)));
    lines.push(`| ${[escapeCell(row.field), ...cells].join(" | ")} |`);
  }
  return lines.join("\n");
}

function renderReport(table, options = {}) {
  const title = options.title || "Source comparison";
  const lines = [
    `# ${title}`,
    "",
    toMarkdownTable(table),
    "",
    "## Sources",
    "",
  ];
  for (const source of table.sources) {
    const state = source.available ? "" : " — unavailable";
    lines.push(
      `- **${source.title || source.id}**${state} — ${source.link || "no link"} (retrieved ${source.retrievedAt || "unknown"})`,
    );
  }
  lines.push("", "## Conflicts", "");
  const conflicts = table.rows.filter((row) => row.conflicts.length);
  if (!conflicts.length) lines.push("- None.");
  for (const row of conflicts) {
    lines.push(
      `- **${row.field}**: ${row.conflicts.map(escapeCell).join(" vs ")}`,
    );
  }
  lines.push("", "## Missing fields", "");
  const missing = table.rows.filter((row) => row.missing.length);
  if (!missing.length) lines.push("- None.");
  for (const row of missing) {
    lines.push(`- **${row.field}**: unknown in ${row.missing.join(", ")}`);
  }
  return lines.join("\n") + "\n";
}

function saveComparison(file, table) {
  fs.writeFileSync(file, JSON.stringify(table, null, 2) + "\n", { flag: "wx" });
  return file;
}

function loadComparison(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

module.exports = {
  UNKNOWN,
  buildComparison,
  buildRow,
  cellFor,
  loadComparison,
  parseSourceDocument,
  refreshRow,
  renderReport,
  saveComparison,
  toMarkdownTable,
  validateTable,
};
