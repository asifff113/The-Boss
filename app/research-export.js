// Write the research project's reports, index and manifest into one folder
// (TB-37D). This module only touches the local disk. It never submits, never
// contacts a service and never asks for another send: an export that fails is
// retried from the answer that was already saved, and the failure is recorded.
const nodeCrypto = require("node:crypto");
const nodeFs = require("node:fs");
const path = require("node:path");
const {
  buildDocxWithReport,
  readDocx,
  linkProblem,
} = require("./research-docx");

// Dots are left out so no part of a name can be "..", a hidden file or an
// unexpected extension. The ".docx" suffix is added by the caller.
const UNSAFE = /[^A-Za-z0-9_-]+/g;

const INDEX_NAME = "Index.docx";
const MANIFEST_NAME = "manifest.json";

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

function failed(row, code, message, extra) {
  return {
    ok: false,
    rowId: row && row.rowId,
    revision: row && row.revision,
    code,
    reason: message,
    fileVerified: { kind: "fileVerified", value: false },
    resubmitted: false,
    ...extra,
  };
}

/**
 * The answer must name the row and the revision it was collected for. Without
 * that evidence an old answer could be written under a newer revision's name.
 */
function identityProblem(row, answer) {
  if (!row || typeof row !== "object") return "A row is required";
  if (!answer || typeof answer !== "object")
    return "A saved answer is required";
  if (typeof row.rowId !== "string" || row.rowId.length === 0) {
    return "The row has no rowId";
  }
  const revision = Number(row.revision);
  if (!Number.isInteger(revision) || revision < 1) {
    return "The row has no valid revision";
  }
  if (answer.rowId === undefined || answer.rowId === null) {
    return "The saved answer does not name a row";
  }
  if (answer.revision === undefined || answer.revision === null) {
    return "The saved answer does not name a revision";
  }
  if (typeof answer.rowId !== "string" || answer.rowId !== row.rowId) {
    return `The saved answer belongs to row ${String(answer.rowId)}, not ${row.rowId}`;
  }
  if (String(answer.revision) !== String(revision)) {
    return `The saved answer is revision ${String(answer.revision)}, but the row is at revision ${revision}`;
  }
  // TB-37B collects an answer as `result: { ref, sha256, bytes }`. When the
  // caller passes it through, it has to be well formed.
  if (answer.result !== undefined && answer.result !== null) {
    const result = answer.result;
    if (typeof result !== "object") {
      return "The saved answer result is not an object";
    }
    if (typeof result.ref !== "string" || result.ref.length === 0) {
      return "The saved answer result has no ref";
    }
    if (!/^[0-9a-f]{64}$/i.test(String(result.sha256 || ""))) {
      return "The saved answer result has no sha256";
    }
    if (!Number.isInteger(result.bytes) || result.bytes < 0) {
      return "The saved answer result has no byte count";
    }
  }
  return null;
}

function answerHasContent(answer) {
  if (!Array.isArray(answer.blocks) || answer.blocks.length === 0) return false;
  return answer.blocks.some((block) => {
    if (!block || typeof block !== "object") return false;
    if (block.type === "table") {
      return Array.isArray(block.rows) && block.rows.length > 0;
    }
    if (Array.isArray(block.runs)) {
      return block.runs.some((run) =>
        typeof run === "string" ? run.length > 0 : Boolean(run && run.text),
      );
    }
    return typeof block.text === "string" && block.text.length > 0;
  });
}

const SCHEME = /^([A-Za-z][A-Za-z0-9+.-]*):/;

/**
 * Answer links are kept only when they are safe to write. An http or https
 * target is always allowed; a relative target is allowed only when it names a
 * report of this export. Anything else keeps its text as plain text, so
 * nothing is lost silently and no fake link is created.
 */
function safeRuns(runs, dropped, allowedReports) {
  return runs.map((run) => {
    if (typeof run === "string") return run;
    if (!run || typeof run.text !== "string" || typeof run.url !== "string") {
      return run;
    }
    const problem = linkProblem(run.url);
    if (problem) {
      dropped.push({ text: run.text, url: run.url, reason: problem });
      return run.text;
    }
    if (
      !SCHEME.test(run.url) &&
      !(allowedReports && allowedReports.has(run.url))
    ) {
      dropped.push({
        text: run.text,
        url: run.url,
        reason: "a relative link must name a report of this export",
      });
      return run.text;
    }
    return run;
  });
}

function safeBlock(block, dropped, allowedReports) {
  if (!block || typeof block !== "object") return block;
  if (block.type === "paragraph" && Array.isArray(block.runs)) {
    return { ...block, runs: safeRuns(block.runs, dropped, allowedReports) };
  }
  return block;
}

function reportBlocks(row, answer, dropped, allowedReports) {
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
  for (const block of answer.blocks || []) {
    blocks.push(safeBlock(block, dropped, allowedReports));
  }
  if (answer.links && answer.links.length) {
    blocks.push({ type: "heading", level: 2, text: "Sources" });
    blocks.push({
      type: "paragraph",
      runs: safeRuns(
        answer.links.map((link) => ({ text: link.text, url: link.url })),
        dropped,
        allowedReports,
      ),
    });
  }
  return blocks;
}

/**
 * Write `data` to `target` through a temporary file this call owns. The
 * temporary file is removed when the write or the rename fails, and no other
 * file in the directory is touched.
 */
function writeAtomically(target, data, io) {
  const temporary = `${target}.partial`;
  try {
    io.writeFileSync(temporary, data);
    io.renameSync(temporary, target);
  } catch (error) {
    try {
      if (io.existsSync(temporary)) io.rmSync(temporary, { force: true });
    } catch {
      // Nothing else can be done; the original error is the one reported.
    }
    throw error;
  }
  return target;
}

/**
 * Write a report without ever overwriting an existing document. Candidates are
 * tried in order: the plan name first, then -2, -3 and so on. A candidate that
 * already holds identical bytes is reused, so repeating an unchanged export is
 * idempotent and creates no duplicate.
 */
function writeReport(directory, fileName, data, io) {
  const parsed = path.parse(fileName);
  for (let counter = 1; counter <= 1000; counter += 1) {
    const candidate = path.join(
      directory,
      counter === 1 ? fileName : `${parsed.name}-${counter}${parsed.ext}`,
    );
    if (!io.existsSync(candidate)) {
      writeAtomically(candidate, data, io);
      return { file: candidate, reused: false };
    }
    let existing = null;
    try {
      existing = io.readFileSync(candidate);
    } catch {
      existing = null;
    }
    if (existing && Buffer.compare(existing, data) === 0) {
      return { file: candidate, reused: true };
    }
  }
  throw new Error(`Too many existing files named like ${fileName}`);
}

function fileEvidence(file, fileName, io) {
  const bytes = io.readFileSync(file);
  return {
    kind: "fileVerified",
    value: true,
    file: {
      ref: fileName,
      sha256: nodeCrypto.createHash("sha256").update(bytes).digest("hex"),
      bytes: bytes.length,
    },
  };
}

/**
 * Export one already-collected answer. The answer is read-only here, so a
 * failure can never turn into a second submission.
 */
function exportReport({
  directory,
  row,
  answer,
  allowedReports = null,
  io = nodeFs,
}) {
  if (!directory) return failed(row, "no_directory", "A directory is required");
  const identity = identityProblem(row, answer);
  if (identity) return failed(row, "identity_mismatch", identity);
  if (!answerHasContent(answer)) {
    return failed(
      row,
      "empty_answer",
      "The saved answer has no content to export",
    );
  }
  const droppedLinks = [];
  try {
    const built = buildDocxWithReport(
      reportBlocks(row, answer, droppedLinks, allowedReports),
    );
    const written = writeReport(directory, reportFileName(row), built.data, io);
    const file = written.file;
    // The name always comes from the path that was actually written.
    const fileName = path.basename(file);
    const reopened = readDocx(io.readFileSync(file));
    return {
      ok: true,
      rowId: row.rowId,
      revision: row.revision,
      file,
      fileName,
      reused: written.reused,
      reopened,
      sanitized: built.sanitized,
      droppedLinks,
      fileVerified: fileEvidence(file, fileName, io),
      resubmitted: false,
    };
  } catch (error) {
    return failed(
      row,
      "write_failed",
      error && error.message ? error.message : String(error),
      { droppedLinks },
    );
  }
}

function entryFor(row, result) {
  return {
    rowId: row.rowId,
    order: row.order,
    label: row.label,
    mode: row.mode,
    sourcePages: row.sourcePages || [],
    revision: row.revision,
    // The research state is the row's own and is never changed by writing a
    // file. Only the export outcome is recorded here.
    status: row.status,
    exportStatus: result ? (result.ok ? "exported" : "failed") : "no-answer",
    reason: result ? (result.ok ? "" : result.reason) : "No saved answer",
    fileName: result && result.ok ? result.fileName : null,
  };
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
  const allowed = new Set(
    entries.map((entry) => entry.fileName).filter(Boolean),
  );
  for (const entry of entries) {
    const prefix =
      `${pad(entry.order)} ${entry.label} · ${entry.mode} · pages ` +
      `${(entry.sourcePages || []).join(", ") || "none"} · revision ` +
      `${entry.revision} · ${entry.status} · ${entry.exportStatus}: `;
    const name = entry.fileName;
    // A link is only written for a report this export actually produced.
    if (name && allowed.has(name) && !linkProblem(name)) {
      blocks.push({
        type: "paragraph",
        runs: [prefix, { text: name, url: name }],
      });
    } else {
      blocks.push({ type: "paragraph", text: `${prefix}(no report)` });
    }
  }
  const problems = entries.filter((entry) => entry.exportStatus !== "exported");
  blocks.push({ type: "heading", level: 2, text: "Exceptions" });
  blocks.push({
    type: "paragraph",
    text: problems.length
      ? problems
          .map(
            (entry) =>
              `${entry.rowId}: ${entry.status} — ${entry.exportStatus}${
                entry.reason ? ` — ${entry.reason}` : ""
              }`,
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

function manifestText(project, entries) {
  return `${JSON.stringify(
    {
      projectId: project.projectId,
      title: project.title || null,
      folder: project.folder || null,
      simulated: true,
      entries: entries.map((entry) => ({
        rowId: entry.rowId,
        order: entry.order,
        label: entry.label,
        mode: entry.mode,
        sourcePages: entry.sourcePages || [],
        revision: entry.revision,
        status: entry.status,
        exportStatus: entry.exportStatus,
        reason: entry.reason || "",
        file: entry.fileName,
      })),
    },
    null,
    2,
  )}\n`;
}

/**
 * Write Index.docx and manifest.json over their fixed names. Both are rewritten
 * in place, so a retry never leaves a second index behind.
 */
function writeIndexAndManifest(directory, project, entries, io) {
  const indexFile = writeAtomically(
    path.join(directory, INDEX_NAME),
    buildDocxWithReport(indexBlocks(entries, project)).data,
    io,
  );
  const manifestFile = writeAtomically(
    path.join(directory, MANIFEST_NAME),
    Buffer.from(manifestText(project, entries), "utf8"),
    io,
  );
  return { indexFile, manifestFile };
}

function readManifest(directory, io) {
  try {
    const file = path.join(directory, MANIFEST_NAME);
    if (!io.existsSync(file)) return null;
    const parsed = JSON.parse(io.readFileSync(file, "utf8"));
    if (
      !parsed ||
      typeof parsed !== "object" ||
      !Array.isArray(parsed.entries)
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Write reports, Index.docx and manifest.json into one existing directory.
 * `rows` are plan rows in plan order; `answers` maps rowId to a saved answer.
 * Returns { ok, entries, indexFile, manifestFile } and never sends anything.
 * When the index or the manifest fails, the reports stay on disk and the
 * entries of the reports that were written are still returned.
 */
function exportProject({
  directory,
  project,
  rows,
  answers,
  writeIndex = true,
  io = nodeFs,
}) {
  if (!directory) throw new Error("A directory is required");
  if (!project || !project.projectId)
    throw new Error("A project with a projectId is required");
  if (!Array.isArray(rows)) throw new Error("rows must be an array");
  io.mkdirSync(directory, { recursive: true });
  // A relative link inside an answer may only name a report of this export.
  const allowedReports = new Set(
    rows
      .filter((row) => row && row.status !== "skipped")
      .map((row) => reportFileName(row)),
  );
  const entries = [];
  for (const row of rows) {
    if (row && row.status === "skipped") {
      entries.push({
        rowId: row.rowId,
        order: row.order,
        label: row.label,
        mode: row.mode,
        sourcePages: row.sourcePages || [],
        revision: row.revision,
        status: row.status,
        exportStatus: "skipped",
        reason: "Skipped by the person",
        fileName: null,
      });
      continue;
    }
    const answer = answers ? answers[row.rowId] : null;
    if (!answer) {
      entries.push(entryFor(row, null));
      continue;
    }
    entries.push(
      entryFor(
        row,
        exportReport({ directory, row, answer, allowedReports, io }),
      ),
    );
  }
  const exported = entries.every(
    (entry) =>
      entry.exportStatus === "exported" || entry.exportStatus === "skipped",
  );
  if (!writeIndex) {
    return { ok: exported, entries, indexFile: null, manifestFile: null };
  }
  try {
    const written = writeIndexAndManifest(directory, project, entries, io);
    return {
      ok: exported,
      entries,
      indexFile: written.indexFile,
      manifestFile: written.manifestFile,
    };
  } catch (error) {
    // The reports are already on disk. Say what failed and keep the entries so
    // the caller can retry the index without regenerating the reports.
    return {
      ok: false,
      entries,
      indexFile: null,
      manifestFile: null,
      indexError: error && error.message ? error.message : String(error),
      reportsWritten: entries.filter((entry) => entry.fileName).length,
    };
  }
}

/**
 * Retry a failed export from the answer that is already saved, then rebuild the
 * index and the manifest so both reflect the retry. Entries that came from an
 * earlier run are taken from the saved manifest and checked against the disk,
 * so a completed report is never regenerated. This function has no parameter
 * for sending, so it cannot submit again.
 */
function retryExport({ directory, row, answer, project, io = nodeFs }) {
  const result = exportReport({ directory, row, answer, io });
  const saved = readManifest(directory, io);
  const projectInfo =
    project ||
    (saved && saved.projectId
      ? {
          projectId: saved.projectId,
          title: saved.title,
          folder: saved.folder,
        }
      : null);
  const entries = [];
  if (saved) {
    for (const entry of saved.entries) {
      if (entry.rowId === row.rowId) continue;
      const name = entry.file || null;
      const onDisk = Boolean(name && io.existsSync(path.join(directory, name)));
      entries.push({
        rowId: entry.rowId,
        order: entry.order,
        label: entry.label,
        mode: entry.mode,
        sourcePages: entry.sourcePages || [],
        revision: entry.revision,
        status: entry.status,
        exportStatus: onDisk ? entry.exportStatus : "failed",
        reason: onDisk
          ? entry.reason || ""
          : "The report named in the manifest is not on disk",
        fileName: onDisk ? name : null,
      });
    }
  }
  entries.push(entryFor(row, result));
  entries.sort((left, right) => Number(left.order) - Number(right.order));
  if (!projectInfo) {
    return { ...result, entries, indexFile: null, manifestFile: null };
  }
  try {
    const written = writeIndexAndManifest(directory, projectInfo, entries, io);
    return {
      ...result,
      entries,
      indexFile: written.indexFile,
      manifestFile: written.manifestFile,
    };
  } catch (error) {
    return {
      ...result,
      entries,
      indexFile: null,
      manifestFile: null,
      indexError: error && error.message ? error.message : String(error),
    };
  }
}

module.exports = {
  exportProject,
  exportReport,
  retryExport,
  reportFileName,
  safeName,
};
