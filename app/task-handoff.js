// TB-34. Hand a task to another machine and check what comes back.
//
// Everything here is local and dependency free. A package is portable Markdown
// that a person can copy between laptops: the goal, the branch, the base commit,
// the accepted context, the exclusions, the tests and the evidence that must
// come back. A result is the same kind of Markdown, naming the task, the
// package revision it answers and the commits it used.
//
// Nothing in this module opens a network socket, starts a process, reaches a
// second device, reads the screen or sends desktop input. There is no transport
// implementation: `createTransport()` throws, and `delegate()` only accepts a
// transport the caller supplies. The module never carries credentials, tokens,
// account identifiers or paths that identify a person; a package or result that
// contains them is refused, and a report names the kind of problem without
// repeating the text.
//
// Checking is two steps. `offer()` records what arrived and reports what does
// not line up; the result stays unverified. `verify()` is the explicit check by
// the owner: it confirms a result with no problems, and rejects anything else.
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const TRANSPORT_DISABLED = "ETransportDisabled";
const PACKAGE_REVISION = "EPackageRevision";
const BAD_PACKAGE = "EBadPackage";
const BAD_RESULT = "EBadResult";
const UNKNOWN_RESULT = "EUnknownResult";

function fail(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

const sha256 = (text) =>
  crypto.createHash("sha256").update(String(text), "utf8").digest("hex");

// --- text that must never travel -------------------------------------------

// The patterns name the shape of a secret. A report only says which kind was
// seen, so the finding itself never leaves this function.
const CREDENTIAL = [
  /\b(?:api[_-]?key|secret|token|password|passwd|authorization)\b\s*[:=]\s*\S+/i,
  /\bBearer\s+[A-Za-z0-9._-]{8,}/,
  /\bgh[pousr]_[A-Za-z0-9]{16,}/,
  /\bsk-[A-Za-z0-9_-]{16,}/,
  /\bAKIA[0-9A-Z]{16}\b/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
];
const PATH = [
  /\b[A-Za-z]:\\+Users\\+[^\\\s"'<>]+/i,
  /\\\\[A-Za-z0-9._-]+\\+Users\\+[^\\\s"'<>]+/i,
  /\/home\/[^/\s"'<>]+/,
  /\/Users\/[^/\s"'<>]+/,
];
const ACCOUNT = [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/];

// Returns the kinds found, in a fixed order, without any of the text.
function findSecrets(text) {
  const value = String(text ?? "");
  const kinds = [];
  if (CREDENTIAL.some((pattern) => pattern.test(value)))
    kinds.push("credential");
  if (PATH.some((pattern) => pattern.test(value))) kinds.push("path");
  if (ACCOUNT.some((pattern) => pattern.test(value))) kinds.push("account");
  return kinds;
}

// --- the package -----------------------------------------------------------

const TASK = /^TB-\d+[A-Z]?$/;
const COMMIT = /^[0-9a-f]{7,40}$/;

const lines = (value) => String(value ?? "").replace(/\r\n?/g, "\n");

function text(value, what) {
  const clean = lines(value).trim();
  if (!clean) throw fail(BAD_PACKAGE, `${what} is required.`);
  if (clean.includes("\n\n"))
    throw fail(BAD_PACKAGE, `${what} has a blank line.`);
  return clean;
}

function list(value, what) {
  if (!Array.isArray(value) || value.length === 0)
    throw fail(BAD_PACKAGE, `${what} needs at least one entry.`);
  return value.map((entry) => text(entry, what));
}

function normalizeSpec(input) {
  if (!input || typeof input !== "object")
    throw fail(BAD_PACKAGE, "A package needs a description.");
  const task = text(input.task, "task");
  if (!TASK.test(task)) throw fail(BAD_PACKAGE, `${task} is not a task ID.`);
  const branch = text(input.branch, "branch");
  if (/\s/.test(branch)) throw fail(BAD_PACKAGE, "A branch has no spaces.");
  const baseSha = text(input.baseSha, "base commit");
  if (!COMMIT.test(baseSha))
    throw fail(BAD_PACKAGE, "The base commit is not a SHA.");
  const tests = list(input.tests, "tests").map((entry) => {
    const match = /^(\S.*?)\s*->\s*exit\s+(\d+),\s*failed\s+(\d+)$/.exec(entry);
    if (!match)
      throw fail(BAD_PACKAGE, `A test reads as command -> exit N, failed N.`);
    return {
      command: match[1],
      exitCode: Number(match[2]),
      failed: Number(match[3]),
    };
  });
  const evidence = list(input.evidence, "expected evidence");
  for (const item of evidence)
    if (!/^[a-z][a-zA-Z]*$/.test(item))
      throw fail(
        BAD_PACKAGE,
        `Evidence is named with plain words, not ${item}.`,
      );
  return {
    task,
    branch,
    baseSha,
    goal: text(input.goal, "goal"),
    context: list(input.context, "accepted context"),
    exclusions: list(input.exclusions, "exclusions"),
    tests,
    evidence,
  };
}

// The revision covers every field a second machine relies on, so an edited
// package cannot be passed off as the one that was sent.
function packageRevision(spec) {
  return sha256(JSON.stringify(spec));
}

function toMarkdown(spec, revision = packageRevision(spec)) {
  const out = [
    `# TB task package / ${spec.task}`,
    "",
    `- Task: ${spec.task}`,
    `- Package revision: ${revision}`,
    `- Branch: ${spec.branch}`,
    `- Base commit: ${spec.baseSha}`,
    "",
    "## Goal",
    "",
    spec.goal,
    "",
    "## Accepted context",
    "",
    ...spec.context.map((item) => `- ${item}`),
    "",
    "## Exclusions",
    "",
    ...spec.exclusions.map((item) => `- ${item}`),
    "",
    "## Tests",
    "",
    ...spec.tests.map(
      (test) =>
        `- ${test.command} -> exit ${test.exitCode}, failed ${test.failed}`,
    ),
    "",
    "## Expected evidence",
    "",
    ...spec.evidence.map((item) => `- ${item}`),
    "",
  ];
  return out.join("\n");
}

function createPackage(input) {
  const spec = normalizeSpec(input);
  const revision = packageRevision(spec);
  const markdown = toMarkdown(spec, revision);
  const kinds = findSecrets(markdown);
  if (kinds.length > 0)
    throw fail(BAD_PACKAGE, `The package would carry a ${kinds.join(", ")}.`);
  return { spec, revision, markdown, revisionOk: true };
}

// --- reading Markdown ------------------------------------------------------

function sections(body) {
  const found = new Map();
  let name = "";
  for (const line of lines(body).split("\n")) {
    const heading = /^## (.+)$/.exec(line);
    if (heading) {
      name = heading[1].trim();
      found.set(name, []);
      continue;
    }
    if (name) found.get(name).push(line);
  }
  const read = (title) => (found.get(title) ?? []).join("\n").trim();
  const bullets = (title) =>
    read(title)
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.startsWith("- "))
      .map((line) => line.slice(2).trim());
  return { read, bullets };
}

function header(body) {
  const head = lines(body).split("\n## ")[0];
  const values = new Map();
  for (const line of head.split("\n")) {
    const match = /^- ([A-Za-z][A-Za-z ]*): (.*)$/.exec(line.trim());
    if (match) values.set(match[1].toLowerCase(), match[2].trim());
  }
  return values;
}

function parsePackage(markdown) {
  const body = lines(markdown);
  if (!/^# TB task package \/ /.test(body.trimStart()))
    throw fail(BAD_PACKAGE, "This is not a task package.");
  const values = header(body);
  const parts = sections(body);
  const declared = values.get("package revision") ?? "";
  let spec;
  try {
    spec = normalizeSpec({
      task: values.get("task"),
      branch: values.get("branch"),
      baseSha: values.get("base commit"),
      goal: parts.read("Goal"),
      context: parts.bullets("Accepted context"),
      exclusions: parts.bullets("Exclusions"),
      tests: parts.bullets("Tests"),
      evidence: parts.bullets("Expected evidence"),
    });
  } catch (error) {
    throw fail(BAD_PACKAGE, `The package could not be read: ${error.message}`);
  }
  const revision = packageRevision(spec);
  return { spec, revision, declared, revisionOk: revision === declared };
}

// --- the result ------------------------------------------------------------

function parseResult(markdown) {
  const body = lines(markdown);
  if (!/^# TB task result \/ /.test(body.trimStart()))
    throw fail(BAD_RESULT, "This is not a task result.");
  const values = header(body);
  const parts = sections(body);
  const number = (name) => {
    const value = values.get(name);
    if (value === undefined || !/^\d+$/.test(value))
      throw fail(BAD_RESULT, `${name} is missing.`);
    return Number(value);
  };
  const named = (name) => {
    const value = values.get(name);
    if (!value) throw fail(BAD_RESULT, `${name} is missing.`);
    return value;
  };
  const files = parts.bullets("Changed files").map((entry) => {
    const match = /^(\S+)\s+sha256:([0-9a-f]{64})$/.exec(entry);
    if (!match)
      throw fail(BAD_RESULT, "A changed file reads as path sha256:digest.");
    return { path: match[1], sha256: match[2] };
  });
  const tests = parts.bullets("Tests").map((entry) => {
    const match =
      /^(\S.*?)\s*->\s*exit\s+(\d+),\s*passed\s+(\d+),\s*failed\s+(\d+)$/.exec(
        entry,
      );
    if (!match)
      throw fail(
        BAD_RESULT,
        "A test reads as command -> exit N, passed N, failed N.",
      );
    return {
      command: match[1],
      exitCode: Number(match[2]),
      passed: Number(match[3]),
      failed: Number(match[4]),
    };
  });
  const evidence = {};
  for (const entry of parts.bullets("Evidence")) {
    const match = /^([a-zA-Z]+): (.*)$/.exec(entry);
    if (!match) throw fail(BAD_RESULT, "Evidence reads as name: value.");
    evidence[match[1]] = match[2].trim();
  }
  return {
    task: named("task"),
    revision: named("package revision"),
    agent: named("agent"),
    sequence: number("sequence"),
    branch: named("branch"),
    baseSha: named("base commit"),
    headSha: named("head commit"),
    files,
    tests,
    evidence,
    notes: parts.read("Notes"),
  };
}

// --- checking what comes back ----------------------------------------------

function createIntake(source) {
  const parsed = typeof source === "string" ? parsePackage(source) : source;
  if (!parsed?.spec) throw fail(BAD_PACKAGE, "An intake needs a package.");
  if (parsed.revisionOk === false)
    throw fail(
      PACKAGE_REVISION,
      "The package does not match its own revision.",
    );
  const { spec, revision } = parsed;
  const accepted = new Map(); // path -> digest of a verified result
  const offered = new Map(); // path -> digests seen so far
  const results = new Map(); // agent -> { result, report }
  let newest = 0;

  function evaluate(result) {
    const checks = [];
    const problems = [];
    const check = (name, ok, code, detail) => {
      checks.push({ name, ok, detail });
      if (!ok) problems.push(code);
    };

    check(
      "task",
      result.task === spec.task,
      "wrong-task",
      `${result.task} answers ${spec.task}.`,
    );
    check(
      "package revision",
      result.revision === revision,
      "package-revision",
      "The result answers a different package revision.",
    );
    check(
      "branch",
      result.branch === spec.branch,
      "wrong-branch",
      `${result.branch} is not ${spec.branch}.`,
    );
    check(
      "base commit",
      result.baseSha === spec.baseSha,
      "stale-base",
      `${result.baseSha} is not the base ${spec.baseSha}.`,
    );

    // A result that arrived after a newer one was confirmed is stale work.
    const confirmed = [...results.values()].filter(
      (entry) => entry.verified && entry.result.sequence > result.sequence,
    );
    const superseded = confirmed.some(
      (entry) => entry.result.headSha !== result.headSha,
    );
    check(
      "commit order",
      !superseded,
      "superseded",
      "A later result was already confirmed on another commit.",
    );

    const paths = new Map();
    let clash = false;
    for (const file of result.files) {
      const seen = paths.get(file.path);
      if (seen && seen !== file.sha256) clash = true;
      paths.set(file.path, file.sha256);
      if (
        (offered.get(file.path) ?? []).some((digest) => digest !== file.sha256)
      )
        clash = true;
      const confirmedDigest = accepted.get(file.path);
      if (confirmedDigest && confirmedDigest !== file.sha256) clash = true;
    }
    check(
      "changed files",
      result.files.length > 0 && !clash,
      result.files.length === 0 ? "no-changes" : "conflicting-edit",
      clash
        ? "A path was edited differently from another result."
        : result.files.length === 0
          ? "The result changes nothing."
          : "No path conflicts with another result.",
    );

    const declared = new Map(spec.tests.map((test) => [test.command, test]));
    const reported = new Map(result.tests.map((test) => [test.command, test]));
    const missing = [...declared.keys()].filter(
      (command) => !reported.has(command),
    );
    const extra = [...reported.keys()].filter(
      (command) => !declared.has(command),
    );
    const wrong = [...declared.keys()].filter((command) => {
      const test = reported.get(command);
      return (
        test &&
        (test.exitCode !== declared.get(command).exitCode ||
          test.failed !== declared.get(command).failed)
      );
    });
    check(
      "tests",
      missing.length === 0 && extra.length === 0 && wrong.length === 0,
      missing.length > 0
        ? "missing-test"
        : extra.length > 0
          ? "unexpected-test"
          : "test-mismatch",
      [
        missing.length > 0 ? `missing ${missing.length}` : "",
        extra.length > 0 ? `unexpected ${extra.length}` : "",
        wrong.length > 0 ? `mismatched ${wrong.length}` : "",
      ]
        .filter(Boolean)
        .join(", ") || "Every declared test ran with the expected result.",
    );

    // Evidence is what the package asked to see. A header field, a changed
    // file and a test run all count; anything named in the evidence section
    // counts as well.
    const supplied = {
      task: result.task,
      revision: result.revision,
      agent: result.agent,
      sequence: String(result.sequence),
      branch: result.branch,
      baseSha: result.baseSha,
      headSha: result.headSha,
      ...result.evidence,
    };
    const absent = spec.evidence.filter((item) => {
      if (item === "files") return result.files.length === 0;
      if (item === "tests") return result.tests.length === 0;
      const value = supplied[item];
      return value === undefined || value === "";
    });
    check(
      "evidence",
      absent.length === 0,
      "missing-evidence",
      absent.length > 0
        ? `No evidence for ${absent.join(", ")}.`
        : "Every expected piece of evidence came back.",
    );

    const kinds = findSecrets(
      [
        result.task,
        result.revision,
        result.agent,
        result.branch,
        result.baseSha,
        result.headSha,
        result.notes,
        ...result.files.map((file) => file.path),
        ...result.tests.map((test) => test.command),
        ...Object.values(result.evidence),
      ].join("\n"),
    );
    check(
      "no credentials",
      kinds.length === 0,
      "credentials",
      kinds.length > 0
        ? `The result carries a ${kinds.join(", ")}.`
        : "No credential, account or personal path.",
    );

    return {
      task: result.task,
      agent: result.agent,
      sequence: result.sequence,
      headSha: result.headSha,
      checks,
      problems,
    };
  }

  function offer(input) {
    const result = typeof input === "string" ? parseResult(input) : input;
    if (!result || typeof result !== "object" || !result.agent)
      throw fail(BAD_RESULT, "A result needs an agent.");
    const report = evaluate(result);
    // A result that carries a credential is never kept, not even as text.
    if (!report.problems.includes("credentials")) {
      for (const file of result.files) {
        const digests = offered.get(file.path) ?? [];
        digests.push(file.sha256);
        offered.set(file.path, digests);
      }
      newest = Math.max(newest, result.sequence);
      results.set(result.agent, { result, report, verified: false });
    }
    return { ...report, state: "unverified" };
  }

  function verify(agent) {
    const entry = results.get(agent);
    if (!entry) throw fail(UNKNOWN_RESULT, `No result from ${agent}.`);
    const report = evaluate(entry.result);
    const state = report.problems.length === 0 ? "verified" : "rejected";
    if (state === "verified") {
      entry.verified = true;
      entry.report = report;
      for (const file of entry.result.files)
        accepted.set(file.path, file.sha256);
    }
    return { ...report, state };
  }

  return {
    spec,
    revision,
    offer,
    verify,
    get newest() {
      return newest;
    },
    get agents() {
      return [...results.keys()];
    },
  };
}

// --- the seam that is not there --------------------------------------------

// Delegation needs a transport. This module does not have one: no socket, no
// process, no second device. A caller that wants to try a real transfer has to
// supply the transport itself, and the default refuses.
function createTransport() {
  throw fail(
    TRANSPORT_DISABLED,
    "This module has no transport. Supply one explicitly.",
  );
}

function delegate({ markdown, transport } = {}) {
  if (typeof transport?.send !== "function")
    throw fail(TRANSPORT_DISABLED, "Delegation needs a transport with send().");
  const kinds = findSecrets(markdown);
  if (kinds.length > 0)
    throw fail(BAD_PACKAGE, `The package would carry a ${kinds.join(", ")}.`);
  return transport.send(markdown);
}

// --- files -----------------------------------------------------------------

const packageName = (spec) => `${spec.task.toLowerCase()}-package.md`;

function writePackage(directory, pkg) {
  const file = path.join(directory, packageName(pkg.spec));
  fs.writeFileSync(file, pkg.markdown, "utf8");
  return file;
}

function readPackage(file) {
  return parsePackage(fs.readFileSync(file, "utf8"));
}

module.exports = {
  BAD_PACKAGE,
  BAD_RESULT,
  PACKAGE_REVISION,
  TRANSPORT_DISABLED,
  UNKNOWN_RESULT,
  createIntake,
  createPackage,
  createTransport,
  delegate,
  findSecrets,
  packageRevision,
  parsePackage,
  parseResult,
  readPackage,
  sha256,
  toMarkdown,
  writePackage,
};
