const test = require("node:test");
const assert = require("node:assert/strict");
const { benchmark } = require("../scripts/desktop-bench");
const fixture = require("../scripts/desktop-bench-fixture");

test("desktop tasks finish or stop for the right reason with exactly the expected input", async () => {
  const summary = await benchmark();
  assert.equal(summary.total, 22);
  assert.deepEqual(
    summary.results.filter((r) => !r.passed),
    [],
  );
  assert.equal(summary.passed, summary.total);
  assert.equal(summary.wrongActions, 0);
  assert.equal(summary.falsePauses, 0);
  assert.ok(
    Number.isFinite(summary.p95Ms) && summary.p95Ms >= summary.medianMs,
  );
});

test("the benchmark checks which draft was saved after the dialog appears", async () => {
  const summary = await benchmark((name) => {
    const app = fixture(name);
    if (name === "dialog-ready") {
      const result = app.result;
      // A faulty app saved the wrong draft when it received the right click.
      app.result = () => ({ ...result(), drafts: ["main"] });
    }
    return app;
  });
  const failed = summary.results.filter(({ passed }) => !passed);
  assert.equal(failed.length, 1);
  assert.equal(failed[0].name, "dialog-ready");
  assert.equal(failed[0].actual.outcome, "Workflow complete");
  assert.deepEqual(failed[0].actual.events, ["preview", "dialog-save"]);
  assert.deepEqual(failed[0].actual.drafts, ["main"]);
  assert.equal(summary.wrongActions, 0);
  assert.equal(summary.falsePauses, 0);
});

test("the benchmark scores missing and extra clicks after a learned target moves", async () => {
  const summary = await benchmark((name) =>
    fixture(
      name === "learn-moved"
        ? "learn-ambiguous"
        : name === "learn-ambiguous"
          ? "learn-moved"
          : name,
    ),
  );
  const failures = summary.results.filter((r) => !r.passed);
  assert.deepEqual(
    failures.map((r) => r.name),
    ["learn-moved", "learn-ambiguous"],
  );
  assert.deepEqual(failures[0].actual.events, ["preview"]);
  assert.deepEqual(failures[1].actual.events, ["preview", "next"]);
  assert.equal(summary.wrongActions, 1);
  assert.equal(summary.falsePauses, 1);
});

test("the benchmark detects wrong clicks even if the guard reports success, and rejects false pauses", async () => {
  const summary = await benchmark((name) => {
    const app = fixture(name);
    if (name === "advance") app.snapshot = () => [];
    if (name === "late") {
      const click = app.click;
      // A broken driver redirected Last to Preview.
      app.click = () => click(149, 27);
    }
    if (name === "receipt") {
      const click = app.click;
      app.click = () => click(999, 999);
    }
    return app;
  });
  const failures = summary.results.filter((r) => !r.passed);
  assert.deepEqual(
    failures.map((r) => r.name),
    ["advance", "late", "receipt"],
  );
  assert.equal(failures[1].actual.outcome, "Workflow complete");
  assert.deepEqual(failures[1].actual.events, ["preview"]);
  assert.deepEqual(failures[2].actual.events, ["outside"]);
  assert.equal(summary.wrongActions, 2);
  assert.equal(summary.falsePauses, 1);
});
