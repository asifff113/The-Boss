// TB-34. Every task, branch, commit, path and agent here is fictional. The
// module turns a description into portable Markdown and checks the Markdown
// that comes back. No test opens a socket, starts a process, reaches a second
// device or sends desktop input; the only transport used is a fake object
// defined in this file.
//
// The expected values live in test/fixtures/task-handoff/expected.json and were
// written by hand from the fixture text, never produced by the code under test.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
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
  parsePackage,
  parseResult,
  readPackage,
  writePackage,
} = require("../app/task-handoff");

const FIXTURES = path.join(__dirname, "fixtures", "task-handoff");
const EXPECTED = JSON.parse(
  fs.readFileSync(path.join(FIXTURES, "expected.json"), "utf8"),
);

const BASE = "a60ed529bd83658ae7c4b745998601900c0e7c8b";
const OTHER = "1111111111111111111111111111111111111111";
const HEAD_A = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const HEAD_B = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";

function spec(overrides = {}) {
  return {
    task: "TB-34",
    branch: "test/tb-34-handoff-package",
    baseSha: BASE,
    goal: "Hand a task package to another machine and check the result.",
    context: ["Base is v0.9.48 at a60ed529.", "Node 24 and built-ins only."],
    exclusions: ["No network, no second device, no credentials."],
    tests: ["node --test test/task-handoff.test.js -> exit 0, failed 0"],
    evidence: [
      "task",
      "revision",
      "agent",
      "sequence",
      "branch",
      "baseSha",
      "headSha",
      "files",
      "tests",
    ],
    ...overrides,
  };
}

function resultMarkdown(overrides = {}) {
  const values = {
    task: "TB-34",
    revision: "REVISION",
    agent: "agent-one",
    sequence: 1,
    branch: "test/tb-34-handoff-package",
    baseSha: BASE,
    headSha: HEAD_A,
    files: ["app/task-handoff.js sha256:" + "a".repeat(64)],
    tests: [
      "node --test test/task-handoff.test.js -> exit 0, passed 20, failed 0",
    ],
    evidence: ["baseSha: " + BASE, "headSha: " + HEAD_A],
    notes: "Synthetic run on a disposable fixture.",
    ...overrides,
  };
  return [
    `# TB task result / ${values.task}`,
    "",
    `- Task: ${values.task}`,
    `- Package revision: ${values.revision}`,
    `- Agent: ${values.agent}`,
    `- Sequence: ${values.sequence}`,
    `- Branch: ${values.branch}`,
    `- Base commit: ${values.baseSha}`,
    `- Head commit: ${values.headSha}`,
    "",
    "## Changed files",
    "",
    ...values.files.map((entry) => `- ${entry}`),
    "",
    "## Tests",
    "",
    ...values.tests.map((entry) => `- ${entry}`),
    "",
    "## Evidence",
    "",
    ...values.evidence.map((entry) => `- ${entry}`),
    "",
    "## Notes",
    "",
    values.notes,
    "",
  ].join("\n");
}

function intake(overrides = {}) {
  const pkg = createPackage(spec(overrides));
  return { pkg, intake: createIntake(pkg) };
}

function resultFor(pkg, overrides = {}) {
  return resultMarkdown({ revision: pkg.revision, ...overrides });
}

test("a package is portable Markdown that carries the whole assignment", () => {
  const pkg = createPackage(spec());
  assert.match(pkg.revision, /^[0-9a-f]{64}$/);
  assert.deepEqual(
    pkg.markdown.split("\n").filter((line) => line.startsWith("## ")),
    [
      "## Goal",
      "## Accepted context",
      "## Exclusions",
      "## Tests",
      "## Expected evidence",
    ],
  );
  assert.ok(pkg.markdown.includes(`- Base commit: ${BASE}`));
  assert.ok(
    pkg.markdown.includes(
      "- node --test test/task-handoff.test.js -> exit 0, failed 0",
    ),
  );
  assert.equal(pkg.markdown, EXPECTED.markdown);
  assert.equal(pkg.revision, EXPECTED.revision);
});

test("the revision changes when any field the other machine relies on changes", () => {
  const base = createPackage(spec());
  const changed = [
    spec({ task: "TB-35" }),
    spec({ branch: "test/tb-34-other" }),
    spec({ baseSha: OTHER }),
    spec({ goal: "A different goal." }),
    spec({ context: ["Base is v0.9.48 at a60ed529."] }),
    spec({ exclusions: ["No credentials."] }),
    spec({
      tests: ["node --test test/task-handoff.test.js -> exit 1, failed 1"],
    }),
    spec({ evidence: ["task", "revision"] }),
  ].map((input) => createPackage(input).revision);
  for (const revision of changed) assert.notEqual(revision, base.revision);
  assert.equal(createPackage(spec()).revision, base.revision);
});

test("a package read back from Markdown is the package that was written", () => {
  const pkg = createPackage(spec());
  const read = parsePackage(pkg.markdown);
  assert.equal(read.revisionOk, true);
  assert.equal(read.revision, pkg.revision);
  assert.deepEqual(read.spec, pkg.spec);
});

test("a package whose text was edited no longer matches its own revision", () => {
  const pkg = createPackage(spec());
  const edited = pkg.markdown.replace(
    "Node 24 and built-ins only.",
    "Node 22.",
  );
  const read = parsePackage(edited);
  assert.equal(read.revisionOk, false);
  assert.notEqual(read.revision, pkg.revision);
  assert.throws(
    () => createIntake(edited),
    (error) => error.code === PACKAGE_REVISION,
  );
});

test("a description without a task, branch, base, tests or evidence is refused", () => {
  for (const [field, value] of [
    ["task", "34"],
    ["task", undefined],
    ["branch", "has a space"],
    ["baseSha", "not-a-sha"],
    ["goal", "   "],
    ["context", []],
    ["exclusions", []],
    ["tests", []],
    ["tests", ["node --test test/x.test.js"]],
    ["evidence", []],
    ["evidence", ["head sha"]],
  ])
    assert.throws(
      () => createPackage(spec({ [field]: value })),
      (error) => error.code === BAD_PACKAGE,
      `${field}: ${JSON.stringify(value)}`,
    );
});

test("a package that would carry a credential, account or personal path is refused", () => {
  for (const [name, kinds] of Object.entries(EXPECTED.secrets))
    for (const secret of EXPECTED.secretSamples[name])
      assert.deepEqual(findSecrets(secret), kinds, secret);
  assert.deepEqual(findSecrets("Nothing sensitive here."), []);
  for (const [field, value] of Object.entries(EXPECTED.secretFields)) {
    let error;
    try {
      createPackage(spec({ [field]: value }));
    } catch (thrown) {
      error = thrown;
    }
    assert.ok(error, `${field} must be refused`);
    assert.equal(error.code, BAD_PACKAGE);
    // The refusal names the kind of problem, never the text itself.
    assert.ok(!error.message.includes(value));
  }
});

test("a result read from Markdown keeps every field the check needs", () => {
  const { pkg } = intake();
  const result = parseResult(resultFor(pkg));
  assert.equal(result.task, "TB-34");
  assert.equal(result.agent, "agent-one");
  assert.equal(result.sequence, 1);
  assert.equal(result.headSha, HEAD_A);
  assert.deepEqual(result.files, [
    { path: "app/task-handoff.js", sha256: "a".repeat(64) },
  ]);
  assert.deepEqual(result.tests, [
    {
      command: "node --test test/task-handoff.test.js",
      exitCode: 0,
      passed: 20,
      failed: 0,
    },
  ]);
});

test("text that is not a result, or has an unreadable field, is refused", () => {
  for (const bad of [
    "# Something else",
    resultMarkdown({ agent: "" }),
    resultMarkdown({ sequence: "first" }),
    resultMarkdown({ headSha: "" }),
    resultMarkdown({ files: ["app/task-handoff.js"] }),
    resultMarkdown({ tests: ["node --test test/x.test.js"] }),
    resultMarkdown({ evidence: ["baseSha"] }),
  ])
    assert.throws(
      () => parseResult(bad),
      (error) => error.code === BAD_RESULT,
      bad.split("\n")[0],
    );
});

test("a clean result is proposed first and only verified when it is checked", () => {
  const { pkg, intake: desk } = intake();
  const offered = desk.offer(resultFor(pkg));
  assert.equal(offered.state, "unverified");
  assert.deepEqual(offered.problems, []);
  assert.ok(offered.checks.every((check) => check.ok));
  const verified = desk.verify("agent-one");
  assert.equal(verified.state, "verified");
  assert.deepEqual(verified.problems, []);
});

test("a result that answers another task, branch or package revision is rejected", () => {
  const { pkg, intake: desk } = intake();
  const wrongTask = desk.offer(
    resultFor(pkg, { agent: "agent-two", task: "TB-35" }),
  );
  assert.deepEqual(wrongTask.problems, ["wrong-task"]);
  const wrongBranch = desk.offer(
    resultFor(pkg, { agent: "agent-three", branch: "test/tb-34-other" }),
  );
  assert.deepEqual(wrongBranch.problems, ["wrong-branch"]);
  const wrongRevision = desk.offer(
    resultFor(pkg, { agent: "agent-four", revision: "0".repeat(64) }),
  );
  assert.deepEqual(wrongRevision.problems, ["package-revision"]);
  for (const agent of ["agent-two", "agent-three", "agent-four"])
    assert.equal(desk.verify(agent).state, "rejected");
});

test("a result built on a stale base is rejected", () => {
  const { pkg, intake: desk } = intake();
  const report = desk.offer(resultFor(pkg, { baseSha: OTHER }));
  assert.deepEqual(report.problems, ["stale-base"]);
  assert.equal(desk.verify("agent-one").state, "rejected");
});

test("two results editing the same path differently conflict, whichever arrives first", () => {
  for (const order of ["one-first", "two-first"]) {
    const { pkg, intake: desk } = intake();
    const one = resultFor(pkg, { agent: "agent-one", sequence: 1 });
    const two = resultFor(pkg, {
      agent: "agent-two",
      sequence: 2,
      headSha: HEAD_B,
      files: ["app/task-handoff.js sha256:" + "b".repeat(64)],
    });
    const reports =
      order === "one-first"
        ? [desk.offer(one), desk.offer(two)]
        : [desk.offer(two), desk.offer(one)];
    const clashes = reports.filter((report) =>
      report.problems.includes("conflicting-edit"),
    );
    assert.equal(clashes.length, 1, order);
    assert.equal(
      clashes[0].agent,
      order === "one-first" ? "agent-two" : "agent-one",
    );
  }
});

test("a result that arrives out of order is stale once a later one is confirmed", () => {
  const { pkg, intake: desk } = intake();
  const later = desk.offer(
    resultFor(pkg, { agent: "agent-two", sequence: 2, headSha: HEAD_B }),
  );
  assert.equal(desk.verify("agent-two").state, "verified");
  const earlier = desk.offer(
    resultFor(pkg, { agent: "agent-one", sequence: 1 }),
  );
  assert.deepEqual(earlier.problems, ["superseded"]);
  assert.equal(desk.verify("agent-one").state, "rejected");
});

test("results out of order on the same commit do not make each other stale", () => {
  const { pkg, intake: desk } = intake();
  desk.offer(resultFor(pkg, { agent: "agent-two", sequence: 2 }));
  assert.equal(desk.verify("agent-two").state, "verified");
  const earlier = desk.offer(
    resultFor(pkg, { agent: "agent-one", sequence: 1 }),
  );
  assert.deepEqual(earlier.problems, []);
});

test("a result that touches an already confirmed path differently conflicts", () => {
  const { pkg, intake: desk } = intake();
  desk.offer(resultFor(pkg, { agent: "agent-one", sequence: 1 }));
  assert.equal(desk.verify("agent-one").state, "verified");
  const second = desk.offer(
    resultFor(pkg, {
      agent: "agent-two",
      sequence: 2,
      headSha: HEAD_B,
      files: ["app/task-handoff.js sha256:" + "b".repeat(64)],
    }),
  );
  assert.deepEqual(second.problems, ["conflicting-edit"]);
});

test("a result with a missing, unexpected or mismatched test is rejected", () => {
  for (const [overrides, problems] of [
    [{ tests: [] }, ["missing-test", "missing-evidence"]],
    [
      {
        tests: ["node --test test/other.test.js -> exit 0, passed 1, failed 0"],
      },
      ["missing-test"],
    ],
    [
      {
        tests: [
          "node --test test/task-handoff.test.js -> exit 0, passed 20, failed 0",
          "node --test test/other.test.js -> exit 0, passed 1, failed 0",
        ],
      },
      ["unexpected-test"],
    ],
    [
      {
        tests: [
          "node --test test/task-handoff.test.js -> exit 1, passed 19, failed 1",
        ],
      },
      ["test-mismatch"],
    ],
    [
      {
        tests: [
          "node --test test/task-handoff.test.js -> exit 0, passed 20, failed 1",
        ],
      },
      ["test-mismatch"],
    ],
  ]) {
    const { pkg, intake: desk } = intake();
    const report = desk.offer(resultFor(pkg, overrides));
    assert.deepEqual(report.problems, problems);
    assert.equal(desk.verify("agent-one").state, "rejected");
  }
});

test("a result without the evidence the package asked for is rejected", () => {
  const { pkg, intake: desk } = intake({
    evidence: ["task", "headSha", "reviewer"],
  });
  const report = desk.offer(
    resultFor(pkg, { evidence: ["headSha: " + HEAD_A] }),
  );
  assert.deepEqual(report.problems, ["missing-evidence"]);
  const ok = desk.offer(
    resultFor(pkg, {
      agent: "agent-two",
      evidence: ["headSha: " + HEAD_A, "reviewer: the owner"],
    }),
  );
  assert.deepEqual(ok.problems, []);
});

test("a result that changes nothing is rejected", () => {
  const { pkg, intake: desk } = intake();
  const report = desk.offer(resultFor(pkg, { files: [] }));
  assert.deepEqual(report.problems, ["no-changes", "missing-evidence"]);
});

test("a result carrying a credential is reported and never kept", () => {
  const { pkg, intake: desk } = intake();
  const report = desk.offer(
    resultFor(pkg, { notes: "token: abcdefghijklmnop and nothing else" }),
  );
  assert.deepEqual(report.problems, ["credentials"]);
  assert.deepEqual(desk.agents, []);
  assert.throws(
    () => desk.verify("agent-one"),
    (error) => error.code === UNKNOWN_RESULT,
  );
  // The report names the kind of problem, never the text.
  assert.ok(!JSON.stringify(report).includes("abcdefghijklmnop"));
});

test("a result already kept is refused when it is offered again with a credential", () => {
  const { pkg, intake: desk } = intake();
  desk.offer(resultFor(pkg));
  const report = desk.offer(
    resultFor(pkg, { notes: "Authorization: Bearer abcdefghijklmnopqrst" }),
  );
  assert.deepEqual(report.problems, ["credentials"]);
  assert.equal(desk.verify("agent-one").state, "verified");
});

test("verifying a result nobody offered is refused", () => {
  const { intake: desk } = intake();
  assert.throws(
    () => desk.verify("agent-nine"),
    (error) => error.code === UNKNOWN_RESULT,
  );
});

test("there is no transport, and delegation needs one the caller supplies", () => {
  assert.throws(
    () => createTransport(),
    (error) => error.code === TRANSPORT_DISABLED,
  );
  const pkg = createPackage(spec());
  assert.throws(
    () => delegate({ markdown: pkg.markdown }),
    (error) => error.code === TRANSPORT_DISABLED,
  );
  assert.throws(
    () => delegate({ markdown: pkg.markdown, transport: {} }),
    (error) => error.code === TRANSPORT_DISABLED,
  );
  const sent = [];
  const transport = { send: (markdown) => sent.push(markdown) };
  delegate({ markdown: pkg.markdown, transport });
  assert.deepEqual(sent, [pkg.markdown]);
});

test("delegation refuses a package that would carry a credential", () => {
  const transport = { send: () => assert.fail("nothing may be sent") };
  assert.throws(
    () => delegate({ markdown: "api_key: abcdefghijklmnop", transport }),
    (error) => error.code === BAD_PACKAGE,
  );
});

test("a package written to a disposable folder reads back as the same package", (t) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "tb-34-"));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const pkg = createPackage(spec());
  const file = writePackage(folder, pkg);
  assert.equal(path.basename(file), "tb-34-package.md");
  const read = readPackage(file);
  assert.equal(read.revisionOk, true);
  assert.equal(read.revision, pkg.revision);
  assert.deepEqual(read.spec, pkg.spec);
  // Nothing outside the disposable folder was touched.
  assert.deepEqual(fs.readdirSync(folder), ["tb-34-package.md"]);
});

test("the module itself reaches no network, process or device", () => {
  const source = fs.readFileSync(
    path.join(__dirname, "..", "app", "task-handoff.js"),
    "utf8",
  );
  for (const forbidden of [
    "node:http",
    "node:https",
    "node:net",
    "node:tls",
    "node:dgram",
    "node:child_process",
    "node:worker_threads",
    "fetch(",
    "WebSocket",
    "XMLHttpRequest",
  ])
    assert.ok(!source.includes(forbidden), `task-handoff.js uses ${forbidden}`);
  assert.deepEqual(
    Object.keys(require("../app/task-handoff")).sort(),
    EXPECTED.exports,
  );
});
