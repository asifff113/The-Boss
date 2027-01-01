// Write the research project's reports, index and manifest into one folder
// (TB-37D). This module only touches the local disk. It never submits, never
// contacts a service and never asks for another send: an export that fails is
// retried from the answer that was already saved, and the failure is recorded.
const fs = require("node:fs");
const path = require("node:path");
const { buildDocx, readDocx } = require("./research-docx");

// Dots are left out so no part of a name can be "..", a hidden file or an
// unexpected extension. The ".docx" suffix is added by the caller.
const UNSAFE = /[^A-Za-z0-9_-]+/g;

function safeName(value, fallback) {
  const cleaned = String(value == null ? "" : value)
    .replace(UNSAFE, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return cleaned || fallback;
}

function pad(order) {
  return String(order).padStart(2, "0");
}

function reportFileName(row) {
  const parts = [
    pad(row.order),
    safeName(row.identifier, "destination"),
    safeName(row.promptId, "prompt"),
    `r${Number(row.revision) || 1}`,
  ];
  return `${parts.join("-")}.docx`;
}

function reportBlocks(row, answer) {
  const blocks = [
    {
      type: "heading",
      level: 1,
      text: String(answer.title || `${row.label} report`),
    },
    {
      type: "table",
      rows: [
        ["Field", "Value"],
        ["Destination", String(row.label)],
        ["Identifier", String(row.identifier)],
        ["Prompt ID", String(row.promptId)],
        ["Revision", String(row.revision)],
        ["Mode requested", String(row.mode)],
        ["Source pages", (row.sourcePages || []).join(", ")],
      ],
    },
  ];
  for (const block of answer.blocks || []) blocks.push(block);
  if (answer.links && answer.links.length) {
    blocks.push({ type: "heading", level: 2, text: "Sources" });
    blocks.push({
      type: "paragraph",
      runs: answer.links.map((link) => ({ text: link.text, url: link.url })),
    });
  }
  return blocks;
}

function uniquePath(directory, fileName) {
  let candidate = path.join(directory, fileName);
  let counter = 2;
  while (fs.existsSync(candidate)) {
    const parsed = path.parse(fileName);
    candidate = path.join(directory, `${parsed.name}-${counter}${parsed.ext}`);
    counter += 1;
  }
  return candidate;
}

function writeFile(directory, fileName, data) {
  const target = uniquePath(directory, fileName);
  const temporary = `${target}.partial`;
  fs.writeFileSync(temporary, data);
  fs.renameSync(temporary, target);
  return target;
}

/**
 * Export one already-collected answer. The answer is read-only here, so a
 * failure can never turn into a second submission.
 */
function exportReport({ directory, row, answer }) {
  if (!row || typeof row !== "object") throw new Error("A row is required");
  if (!answer || typeof answer !== "object")
    throw new Error("A saved answer is required");
  try {
    const fileName = reportFileName(row);
    const data = buildDocx(reportBlocks(row, answer));
    const file = writeFile(directory, fileName, data);
    const reopened = readDocx(fs.readFileSync(file));
    return {
      ok: true,
      rowId: row.rowId,
      revision: row.revision,
      file,
      fileName,
      reopened,
    };
  } catch (error) {
    return {
      ok: false,
      rowId: row.rowId,
      revision: row.revision,
      reason: error && error.message ? error.message : String(error),
      resubmitted: false,
    };
  }
}

function indexBlocks(entries, project) {
  const blocks = [
    {
      type: "heading",
      level: 1,
      text: `${project.title || "Research project"} index`,
    },
    {
      type: "paragraph",
      text: `Project ${project.projectId}. Simulated answers only. ${entries.length} row(s) listed.`,
    },
    { type: "heading", level: 2, text: "Reports" },
  ];
  for (const entry of entries) {
    blocks.push({
      type: "paragraph",
      runs: [
        `${pad(entry.order)} ${entry.label} · ${entry.mode} · pages ${
          (entry.sourcePages || []).join(", ") || "none"
        } · revision ${entry.revision} · ${entry.status}: `,
        {
          text: entry.fileName || "(no file)",
          url: entry.fileName || "missing",
        },
      ],
    });
  }
  const problems = entries.filter((entry) => entry.status !== "verified");
  blocks.push({ type: "heading", level: 2, text: "Exceptions" });
  blocks.push({
    type: "paragraph",
    text: problems.length
      ? problems
          .map(
            (entry) =>
              `${entry.rowId}: ${entry.status} — ${entry.reason || ""}`,
          )
          .join("\n")
      : "None.",
  });
  blocks.push({
    type: "paragraph",
    text: `Project folder: ${project.folder || "(not shown)"}`,
  });
  return blocks;
}

/**
 * Write reports, Index.docx and manifest.json into one existing directory.
 * `rows` are plan rows in plan order; `answers` maps rowId to a saved answer.
 * Returns { ok, entries, indexFile, manifestFile } and never sends anything.
 */
function exportProject({
  directory,
  project,
  rows,
  answers,
  writeIndex = true,
}) {
  if (!directory) throw new Error("A directory is required");
  if (!project || !project.projectId)
    throw new Error("A project with a projectId is required");
  if (!Array.isArray(rows)) throw new Error("rows must be an array");
  fs.mkdirSync(directory, { recursive: true });
  const entries = [];
  for (const row of rows) {
    const answer = answers ? answers[row.rowId] : null;
    if (!answer) {
      entries.push({
        rowId: row.rowId,
        order: row.order,
        label: row.label,
        mode: row.mode,
        sourcePages: row.sourcePages || [],
        revision: row.revision,
        status: row.status === "skipped" ? "skipped" : "incomplete",
        reason:
          row.status === "skipped"
            ? "Skipped by the person"
            : "No saved answer",
        fileName: null,
      });
      continue;
    }
    const result = exportReport({ directory, row, answer });
    entries.push({
      rowId: row.rowId,
      order: row.order,
      label: row.label,
      mode: row.mode,
      sourcePages: row.sourcePages || [],
      revision: row.revision,
      status: result.ok ? "verified" : "export-failed",
      reason: result.ok ? "" : result.reason,
      fileName: result.ok ? path.basename(result.file) : null,
    });
  }
  let indexFile = null;
  let manifestFile = null;
  if (writeIndex) {
    const index = buildDocx(indexBlocks(entries, project));
    indexFile = writeFile(directory, "Index.docx", index);
    manifestFile = writeFile(
      directory,
      "manifest.json",
      Buffer.from(
        `${JSON.stringify(
          {
            projectId: project.projectId,
            simulated: true,
            entries: entries.map((entry) => ({
              rowId: entry.rowId,
              revision: entry.revision,
              status: entry.status,
              file: entry.fileName,
            })),
          },
          null,
          2,
        )}\n`,
        "utf8",
      ),
    );
  }
  return {
    ok: entries.every(
      (entry) => entry.status === "verified" || entry.status === "skipped",
    ),
    entries,
    indexFile,
    manifestFile,
  };
}

/**
 * Retry a failed export from the answer that is already saved. This function
 * has no parameter for sending, so it cannot submit again.
 */
function retryExport({ directory, row, answer }) {
  return exportReport({ directory, row, answer });
}

module.exports = {
  exportProject,
  exportReport,
  retryExport,
  reportFileName,
  safeName,
};
