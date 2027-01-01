const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  diagnose,
  categories,
  refused,
  desktopNames,
  trialSteps,
} = require("../app/install-diagnosis");
const { main } = require("../scripts/diagnose-install");

const fixtures = path.join(__dirname, "fixtures", "install-diagnosis");
const read = (name) =>
  JSON.parse(fs.readFileSync(path.join(fixtures, name), "utf8"));
const expected = read("expected.json");
const fresh = read("fresh.json");
const upgrade = read("upgrade.json");
const index = (report) =>
  Object.fromEntries(report.checks.map((row) => [row.id, row.status]));

test("a fresh install reports the correct version and keeps selected settings", () => {
  const report = diagnose(fresh);
  assert.equal(report.schema, 1);
  assert.equal(report.readOnly, true);
  assert.equal(report.appVersion, expected.fresh.appVersion);
  assert.equal(report.previousVersion, expected.fresh.previousVersion);
  assert.equal(report.installKind, expected.fresh.installKind);
  assert.deepEqual(index(report), expected.fresh.statuses);
  assert.deepEqual(report.summary.counts, expected.fresh.counts);
  assert.deepEqual(report.summary.reasons, expected.fresh.reasons);
  assert.equal(report.summary.ok, expected.fresh.summaryOk);
  const settings = report.checks.find((row) => row.id === "install-settings");
  assert.equal(settings.kept, 3);
  assert.deepEqual(settings.lost, []);
});

test("an upgrade reports the new version, the old one, and keeps selected settings", () => {
  const report = diagnose(upgrade);
  assert.equal(report.appVersion, expected.upgrade.appVersion);
  assert.equal(report.previousVersion, expected.upgrade.previousVersion);
  assert.equal(report.installKind, expected.upgrade.installKind);
  assert.deepEqual(index(report), expected.upgrade.statuses);
  assert.deepEqual(report.summary.counts, expected.upgrade.counts);
  assert.equal(report.summary.ok, expected.upgrade.summaryOk);
  assert.deepEqual(report.ignored, expected.upgrade.ignored);
});

test("the four failure categories are told apart", () => {
  assert.deepEqual(Object.keys(categories).sort(), [
    "bad-model",
    "helper-failure",
    "missing-device",
    "permission-unavailable",
  ]);
  const find = (report, id) =>
    report.checks.find((row) => row.id === id).reason;

  // Missing device: nothing to select from.
  assert.equal(
    find(diagnose({ devices: [], selectedDeviceId: "mic-1" }), "input-device"),
    "missing-device",
  );
  // Selected device vanished while others remain.
  assert.equal(
    find(
      diagnose({ devices: [{ id: "mic-1" }], selectedDeviceId: "mic-9" }),
      "input-device",
    ),
    "missing-device",
  );
  // Device present, permission not available.
  assert.equal(
    find(
      diagnose({
        devices: [{ id: "mic-1" }],
        selectedDeviceId: "mic-1",
        permission: "denied",
      }),
      "permission",
    ),
    "permission-unavailable",
  );
  // Helper failed.
  assert.equal(
    find(
      diagnose({
        helpers: [
          { name: "whisper", present: true, running: true, failed: true },
        ],
      }),
      "helper-whisper-0",
    ),
    "helper-failure",
  );
  assert.equal(
    find(diagnose({ capture: { state: "error" } }), "capture"),
    "helper-failure",
  );
  assert.equal(
    find(
      diagnose({ recognizer: { ready: false, reason: "helper" } }),
      "recognizer",
    ),
    "helper-failure",
  );
  // Bad model.
  assert.equal(
    find(
      diagnose({ models: [{ name: "parakeet", status: "failed" }] }),
      "model-parakeet-0",
    ),
    "bad-model",
  );
  assert.equal(
    find(
      diagnose({ models: [{ name: "parakeet", digestOk: false }] }),
      "model-parakeet-0",
    ),
    "bad-model",
  );
  assert.equal(
    find(
      diagnose({ recognizer: { ready: false, reason: "model" } }),
      "recognizer",
    ),
    "bad-model",
  );
  // And they never collapse into one another.
  const seen = new Set([
    find(diagnose({ devices: [], selectedDeviceId: "x" }), "input-device"),
    find(diagnose({ permission: "denied" }), "permission"),
    find(diagnose({ helpers: [{ name: "a", present: false }] }), "helper-a-0"),
    find(diagnose({ models: [{ name: "b", status: "failed" }] }), "model-b-0"),
  ]);
  assert.equal(seen.size, 4);
});

test("a report carries no secret, token, account identifier or personal path", () => {
  const secret = "sk-live-secret-value";
  const report = diagnose({
    ...fresh,
    account: "person@example.com",
    accountId: "acct-998877",
    userId: "u-1234",
    email: "person@example.com",
    home: "C:\\Users\\Someone",
    paths: ["/home/someone/.config/tb"],
    log: "token=" + secret,
    logs: ["token=" + secret],
    screenshot: "iVBORw0KGgo=",
    transcript: "my private words",
    keystrokes: ["a", "b"],
    credentials: { chatgpt: secret },
    token: secret,
    apiKey: secret,
    secret,
    password: "hunter2",
    devices: [{ id: "mic-1", label: "Someone's Headset" }],
    helpers: [
      {
        name: "whisper",
        present: true,
        running: true,
        command: "C:\\Users\\Someone\\whisper.exe",
      },
    ],
    models: [
      {
        name: "parakeet",
        status: "passed",
        file: "C:\\Users\\Someone\\model.onnx",
      },
    ],
    desktopRows: [{ name: "Voice", ok: false, detail: secret }],
  });
  const text = JSON.stringify(report);
  for (const needle of [
    secret,
    "hunter2",
    "person@example.com",
    "acct-998877",
    "u-1234",
    "Someone",
    "somebody",
    "/home/",
    "C:",
    "iVBORw0KGgo",
    "my private words",
    "Headset",
    "whisper.exe",
    "model.onnx",
  ])
    assert.ok(!text.includes(needle), `report leaked ${needle}`);
  // Every refused field name is named as ignored, which is the only trace left.
  for (const name of [
    "account",
    "accountId",
    "userId",
    "email",
    "home",
    "paths",
    "log",
    "logs",
    "screenshot",
    "transcript",
    "keystrokes",
    "credentials",
    "token",
    "apiKey",
    "secret",
    "password",
  ])
    assert.ok(report.ignored.includes(name), `${name} was not refused`);
  // Only names from the allow list survive as text.
  assert.ok(report.ignored.every((name) => refused.includes(name)));
});

test("a refused field cannot turn a diagnosis into a probe", () => {
  let called = 0;
  const report = diagnose({
    activate: () => called++,
    record: () => called++,
    probe: () => called++,
    captureAudio: () => called++,
    openMicrophone: () => called++,
    requestPermission: () => called++,
    startHelper: () => called++,
    devices: [{ id: "mic-1" }],
    selectedDeviceId: "mic-1",
  });
  assert.equal(called, 0);
  assert.equal(report.microphoneTrial.ran, false);
  assert.equal(report.microphoneTrial.reason, "not-started");
  assert.equal(report.microphoneTrial.needsConsent, true);
  assert.deepEqual(report.microphoneTrial.steps, trialSteps);
});

test("the microphone trial is only ever described, never started", () => {
  for (const state of [fresh, upgrade, {}, { capture: { state: "active" } }]) {
    const report = diagnose(state);
    assert.equal(report.microphoneTrial.ran, false);
    assert.ok(
      report.microphoneTrial.steps.some((step) => /never starts it/.test(step)),
    );
    assert.match(
      report.microphoneTrial.steps.join(" "),
      /Start the microphone trial yourself/,
    );
  }
});

test("no passive check can activate a microphone", () => {
  // The module cannot reach an operating system: it requires no node:child_process,
  // node:net, node:fs, node:dgram or node:worker_threads, and no other app module.
  const source = fs.readFileSync(
    path.join(__dirname, "../app/install-diagnosis.js"),
    "utf8",
  );
  const requires = [...source.matchAll(/require\(\s*"([^"]+)"/g)].map(
    ([, name]) => name,
  );
  assert.deepEqual(requires, []);
  for (const banned of [
    "child_process",
    "node:net",
    "node:fs",
    "node:dgram",
    "worker_threads",
    "node:os",
    "node:https",
    "node:http",
  ])
    assert.ok(
      !source.includes(banned),
      `install-diagnosis must not use ${banned}`,
    );
  // The CLI reads one file that the caller names and nothing else.
  const cli = fs.readFileSync(
    path.join(__dirname, "../scripts/diagnose-install.js"),
    "utf8",
  );
  assert.deepEqual(
    [...cli.matchAll(/require\(\s*"([^"]+)"/g)].map(([, name]) => name).sort(),
    ["../app/install-diagnosis", "node:fs"],
  );
});

test("values that do not match the fixed shapes are dropped, not echoed", () => {
  const report = diagnose({
    install: {
      version: "0.9.48 evil",
      expectedVersion: "0.9.48",
      selected: { "voice; rm -rf /": 1 },
      kept: {},
    },
    devices: "not a list",
    helpers: [{ name: "Whisper Server <script>" }],
    models: [{ name: "../../etc/passwd" }],
  });
  assert.equal(report.appVersion, null);
  assert.ok(!JSON.stringify(report).includes("rm -rf"));
  assert.ok(!JSON.stringify(report).includes("script"));
  assert.ok(!JSON.stringify(report).includes("passwd"));
  assert.equal(
    report.checks.find((row) => row.id.startsWith("helper-")).id,
    "helper-unknown-0",
  );
  assert.equal(
    report.checks.find((row) => row.id.startsWith("model-")).id,
    "model-unknown-0",
  );
  assert.equal(
    report.checks.find((row) => row.id === "input-device").reason,
    "unknown",
  );
});

test("desktop rows keep only allow-listed names, without their text", () => {
  const report = diagnose(fresh);
  const rows = report.checks.filter((row) => row.id.startsWith("desktop-"));
  assert.equal(rows.length, 5);
  for (const row of rows) assert.ok(desktopNames.includes(row.title));
  assert.ok(!JSON.stringify(report).includes("discarded"));
  assert.ok(!JSON.stringify(report).includes("800 x 500"));
  const skipped = rows.find((row) => row.title === "Keyboard focus");
  assert.equal(skipped.status, "attention");
  assert.equal(skipped.reason, "skipped");
});

test("every status has fixed words and the two counts add up", () => {
  for (const state of [
    fresh,
    upgrade,
    {},
    { models: [{ name: "x", status: "failed" }] },
  ]) {
    const report = diagnose(state);
    assert.equal(
      report.checks.length,
      report.summary.counts.ok + report.summary.counts.attention,
    );
    for (const row of report.checks) {
      assert.ok(["ok", "attention"].includes(row.status));
      assert.equal(typeof row.detail, "string");
      assert.ok(row.detail.length > 0);
      assert.ok(row.reason === null || typeof row.reason === "string");
    }
  }
});

test("the command line prints a sanitized report from a state file", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tb-31-"));
  try {
    const file = path.join(dir, "state.json");
    fs.writeFileSync(file, JSON.stringify(upgrade));
    const out = [];
    const write = process.stdout.write;
    process.stdout.write = (chunk) => {
      out.push(String(chunk));
      return true;
    };
    let code;
    try {
      code = main(["--state", file]);
    } finally {
      process.stdout.write = write;
    }
    const text = out.join("");
    assert.equal(code, 0);
    assert.match(text, /read-only, no device accessed/);
    assert.match(text, /Version: 0\.9\.48/);
    assert.match(text, /Install: upgrade/);
    assert.match(text, /Microphone trial: not started/);
    assert.ok(!text.includes("sk-live"));
    assert.ok(!text.includes("C:\\"));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("the command line exits non-zero when something needs attention", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tb-31-"));
  try {
    const file = path.join(dir, "state.json");
    fs.writeFileSync(file, JSON.stringify(fresh));
    const write = process.stdout.write;
    process.stdout.write = () => true;
    let code;
    try {
      code = main(["--state", file]);
    } finally {
      process.stdout.write = write;
    }
    assert.equal(code, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("the live seam is refused, so nothing here can probe a machine", () => {
  assert.throws(() => main(["--live"]), /Live collection is not implemented/);
  assert.throws(() => main([]), /Pass --state/);
  assert.throws(() => main(["--state"]), /Pass --state/);
  assert.throws(() => main(["--probe"]), /Unknown argument/);
  // --help never needs a state file and never touches a device.
  const write = process.stdout.write;
  let text = "";
  process.stdout.write = (chunk) => {
    text += String(chunk);
    return true;
  };
  let code;
  try {
    code = main(["--help"]);
  } finally {
    process.stdout.write = write;
  }
  assert.equal(code, 0);
  assert.match(
    text,
    /reads no device, permission, credential store, network or helper/,
  );
});

test("the command line writes nothing but the report and leaves no file behind", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tb-31-"));
  try {
    const file = path.join(dir, "state.json");
    fs.writeFileSync(file, JSON.stringify(upgrade));
    const write = process.stdout.write;
    process.stdout.write = () => true;
    try {
      main(["--state", file, "--json"]);
    } finally {
      process.stdout.write = write;
    }
    assert.deepEqual(fs.readdirSync(dir), ["state.json"]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
