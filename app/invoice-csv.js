// TB-16. Turn selectable-text invoices into a new spreadsheet.
//
// Everything here is local and dependency free: the caller supplies page text
// that was already selected by the user. There is no PDF parser, no OCR, no
// file picker and no network call in this module. OCR and real file access are
// deliberately deferred until review, so a caller that cannot read a file
// simply does not call these functions.
//
// The exporter never writes over an input file. `writeInvoiceCsv` refuses an
// existing path, so the original invoices are preserved by construction.
const fs = require("node:fs");
const path = require("node:path");

const FIELDS = ["vendor", "date", "amount", "currency"];
const REQUIRED = ["vendor", "date", "amount", "currency"];

const LABELS = {
  invoiceNumber: ["invoice number", "invoice no", "invoice no.", "invoice #"],
  vendor: ["vendor", "seller", "bill from", "billed by"],
  date: ["date", "invoice date", "issued", "issue date"],
  amount: ["total due", "amount due", "total", "amount"],
  currency: ["currency"],
};

const COLUMNS = [
  "file",
  "invoice_number",
  "vendor",
  "date",
  "amount",
  "currency",
  "source_page",
  "status",
  "uncertain",
  "unresolved",
  "duplicate_of",
];

const MONTHS = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

const SYMBOLS = { $: "USD", "€": "EUR", "£": "GBP" };
const CODES = ["USD", "EUR", "GBP"];

function labelOf(line) {
  const match = /^([A-Za-z][A-Za-z .#]*):[ \t]*(.*)$/.exec(line.trim());
  if (!match) return null;
  return {
    key: match[1]
      .toLowerCase()
      .replace(/[.]+$/, "")
      .replace(/\s+/g, " ")
      .trim(),
    value: match[2].trim(),
  };
}

function fieldOf(key) {
  for (const field of Object.keys(LABELS)) {
    if (LABELS[field].includes(key)) return field;
  }
  return null;
}

function normalizeDate(value) {
  const text = value.trim();
  let match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (match) return `${match[1]}-${match[2]}-${match[3]}`;
  match = /^(\d{1,2})[ /]([A-Za-z]{3})[ /](\d{4})$/.exec(text);
  if (match) {
    const month = MONTHS[match[2].toLowerCase()];
    if (month) {
      return `${match[3]}-${String(month).padStart(2, "0")}-${String(
        Number(match[1]),
      ).padStart(2, "0")}`;
    }
  }
  return "";
}

function normalizeAmount(value) {
  const text = value.replace(/[ ]/g, " ").trim();
  const match = /^([$€£])?\s*(-?[\d,]+(?:\.\d{1,2})?)\s*([A-Z]{3})?$/.exec(
    text,
  );
  if (!match) return null;
  const digits = match[2].replace(/,/g, "");
  if (!/^-?\d+(\.\d{1,2})?$/.test(digits)) return null;
  const [whole, fraction = ""] = digits.split(".");
  return {
    value: `${whole}.${fraction.padEnd(2, "0")}`,
    symbol: match[1] || "",
    code: match[3] || "",
  };
}

// Read one invoice from its page texts. Page numbers are 1-based and follow
// the order of the array, so the caller decides what a page is.
function extractInvoice(pages, meta = {}) {
  const source = Array.isArray(pages) ? pages : [String(pages || "")];
  const candidates = {
    invoiceNumber: [],
    vendor: [],
    date: [],
    amount: [],
    currency: [],
  };
  source.forEach((page, index) => {
    for (const line of String(page).split(/\r?\n/)) {
      const labeled = labelOf(line);
      if (!labeled) continue;
      const field = fieldOf(labeled.key);
      if (!field || !labeled.value) continue;
      candidates[field].push({ raw: labeled.value, page: index + 1 });
    }
  });

  const uncertain = [];
  const unresolved = [];
  const row = {
    file: meta.file || "",
    invoiceNumber: "",
    vendor: "",
    date: "",
    amount: "",
    currency: "",
    sourcePage: 0,
  };

  if (candidates.invoiceNumber.length) {
    const values = [...new Set(candidates.invoiceNumber.map((c) => c.raw))];
    row.invoiceNumber = values[0];
    if (values.length > 1) uncertain.push("invoice_number");
  }

  if (candidates.vendor.length) {
    const values = [...new Set(candidates.vendor.map((c) => c.raw))];
    row.vendor = values[0];
    if (values.length > 1) uncertain.push("vendor");
  }

  if (candidates.date.length) {
    const values = [
      ...new Set(candidates.date.map((c) => normalizeDate(c.raw))),
    ];
    if (values.length > 1) uncertain.push("date");
    row.date = values[0] || "";
    if (!row.date) {
      uncertain.push("date");
      unresolved.push("unreadable date");
    }
  }

  const amounts = candidates.amount
    .map((c) => ({ ...c, parsed: normalizeAmount(c.raw) }))
    .filter((c) => c.parsed);
  if (amounts.length) {
    const values = [...new Set(amounts.map((c) => c.parsed.value))];
    if (values.length > 1) uncertain.push("amount");
    row.amount = values[0];
    row.sourcePage = amounts[0].page;
  } else if (candidates.amount.length) {
    uncertain.push("amount");
    unresolved.push("unreadable amount");
  }

  const currencyValues = new Set();
  for (const candidate of candidates.currency) {
    const code = candidate.raw.toUpperCase();
    if (CODES.includes(code)) currencyValues.add(code);
    else uncertain.push("currency");
  }
  if (amounts.length) {
    const first = amounts[0].parsed;
    if (first.symbol && SYMBOLS[first.symbol])
      currencyValues.add(SYMBOLS[first.symbol]);
    if (first.code && CODES.includes(first.code))
      currencyValues.add(first.code);
  }
  if (currencyValues.size > 1) uncertain.push("currency");
  row.currency = [...currencyValues][0] || "";

  if (!row.sourcePage) {
    const first = source.findIndex((page) =>
      String(page)
        .split(/\r?\n/)
        .some((line) => {
          const labeled = labelOf(line);
          return labeled && fieldOf(labeled.key);
        }),
    );
    row.sourcePage = first >= 0 ? first + 1 : 1;
  }

  for (const field of REQUIRED) {
    if (!row[field])
      unresolved.push(
        `missing ${field.replace("invoiceNumber", "invoice number")}`,
      );
  }

  row.uncertain = [...new Set(uncertain)].sort();
  row.unresolved = [...new Set(unresolved)];
  return row;
}

// Merge extracted invoices into ledger rows, flagging duplicates and rows that
// still need a person. A duplicate never changes an earlier row.
function buildLedger(rows, options = {}) {
  const seen = new Map();
  return rows.map((row) => {
    const unresolved = [...(row.unresolved || [])];
    const uncertain = [...(row.uncertain || [])];
    const key = [row.invoiceNumber, row.vendor, row.amount, row.currency]
      .map((value) => String(value || "").toLowerCase())
      .join("|");
    let duplicateOf = "";
    const identified = Boolean(row.invoiceNumber && row.amount && row.currency);
    if (options.detectDuplicates !== false && identified) {
      if (seen.has(key)) duplicateOf = seen.get(key);
      else seen.set(key, row.file);
    }
    const status = unresolved.length
      ? "unresolved"
      : duplicateOf
        ? "duplicate"
        : "ok";
    return { ...row, uncertain, unresolved, duplicateOf, status };
  });
}

function escapeCell(value) {
  const text = value === undefined || value === null ? "" : String(value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function rowToCells(row) {
  return [
    row.file,
    row.invoiceNumber,
    row.vendor,
    row.date,
    row.amount,
    row.currency,
    row.sourcePage,
    row.status,
    (row.uncertain || []).join("; "),
    (row.unresolved || []).join("; "),
    row.duplicateOf || "",
  ];
}

function toCsv(rows) {
  const lines = [COLUMNS.map(escapeCell).join(",")];
  for (const row of rows) lines.push(rowToCells(row).map(escapeCell).join(","));
  return lines.join("\n") + "\n";
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (quoted) {
      if (char === '"') {
        if (text[index + 1] === '"') {
          cell += '"';
          index += 1;
        } else quoted = false;
      } else cell += char;
      continue;
    }
    if (char === '"') quoted = true;
    else if (char === ",") {
      row.push(cell);
      cell = "";
    } else if (char === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else if (char !== "\r") cell += char;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  const [header = [], ...body] = rows.filter(
    (line) => line.length > 1 || line[0] !== "",
  );
  return body.map((line) => {
    const record = {};
    header.forEach((name, position) => {
      record[name] = line[position] === undefined ? "" : line[position];
    });
    return record;
  });
}

// Write a new spreadsheet. An existing path is refused so an original invoice or
// an earlier export is never overwritten.
function writeInvoiceCsv(file, rows) {
  const target = path.resolve(file);
  if (fs.existsSync(target)) {
    const error = new Error(`refusing to overwrite ${target}`);
    error.code = "EEXIST";
    throw error;
  }
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, toCsv(rows), "utf8");
  return target;
}

function readInvoiceCsv(file) {
  return parseCsv(fs.readFileSync(file, "utf8"));
}

module.exports = {
  COLUMNS,
  FIELDS,
  REQUIRED,
  buildLedger,
  extractInvoice,
  normalizeAmount,
  normalizeDate,
  parseCsv,
  readInvoiceCsv,
  toCsv,
  writeInvoiceCsv,
};
