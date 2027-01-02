const test = require("node:test");
const assert = require("node:assert/strict");
const {
  type,
  routes,
  phases,
  runModes,
  normalize,
  summarize,
} = require("../scripts/request-span-summary");
const { buildRows } = require("./fixtures/request-spans");

function row(overrides) {
  return {
    type,
    route: "model-request",
    run: "warm",
    trialId: "model-request-0000",
    outcome: "finished",
    totalMs: 100,
    userWaitMs: 10,
    machineWaitMs: 80,
    costUsd: 0.002,
    wrongAction: false,
    transcriptMs: 5,
    intentMs: 9,
    firstFeedbackMs: 14,
    screenMs: 20,
    verifiedEffectMs: 30,
    finalResultMs: 100,
    skipped: [],
    ...overrides,
  };
}

test("a complete row keeps every phase and no skipped marker", () => {
  const { row: normalized, error } = normalize(row());
  assert.equal(error, undefined);
  assert.deepEqual(normalized.skipped, []);
  for (const phase of phases) assert.equal(normalized[phase], row()[phase]);
});

test("an unobserved phase must be marked skipped explicitly", () => {
  const missing = row();
  delete missing.verifiedEffectMs;
  assert.deepEqual(normalize(missing), { error: "missing-verifiedEffectMs" });
  const marked = row({
    verifiedEffectMs: undefined,
    skipped: ["verifiedEffectMs"],
  });
  const { row: normalized } = normalize(marked);
  assert.deepEqual(normalized.skipped, ["verifiedEffectMs"]);
  assert.equal("verifiedEffectMs" in normalized, false);
});

test("content, unknown routes, run modes and outcomes are rejected", () => {
  assert.deepEqual(normalize({ ...row(), type: "tb-request-timing" }), {
    error: "wrong-type",
  });
  assert.deepEqual(normalize({ ...row(), route: "shell" }), {
    error: "unknown-route",
  });
  assert.deepEqual(normalize({ ...row(), run: "hot" }), {
    error: "unknown-run-mode",
  });
  assert.deepEqual(normalize({ ...row(), outcome: "sample contents" }), {
    error: "unknown-outcome",
  });
  assert.deepEqual(normalize({ ...row(), skipped: ["sample contents"] }), {
    error: "unknown-skipped-phase",
  });
  assert.deepEqual(normalize(null), { error: "not-an-object" });
});

test("durations must be finite, non-negative and inside the total", () => {
  assert.deepEqual(normalize({ ...row(), totalMs: -1 }), {
    error: "invalid-total",
  });
  assert.deepEqual(normalize({ ...row(), screenMs: 500 }), {
    error: "invalid-screenMs",
  });
  assert.deepEqual(normalize({ ...row(), costUsd: -1 }), {
    error: "invalid-cost",
  });
  assert.deepEqual(normalize({ ...row(), userWaitMs: 60, machineWaitMs: 60 }), {
    error: "wait-exceeds-total",
  });
});

test("a local shortcut never needs a screen phase", () => {
  const local = row({
    route: "local-command",
    screenMs: undefined,
    skipped: ["screenMs"],
    costUsd: 0,
    userWaitMs: 0,
  });
  const { row: normalized, error } = normalize(local);
  assert.equal(error, undefined);
  assert.deepEqual(normalized.skipped, ["screenMs"]);
  const summary = summarize([local]);
  assert.equal(summary.routes["local-command"].warm.screenOptional, true);
  assert.deepEqual(summary.routes["local-command"].warm.skipped, {
    screenMs: 1,
  });
  assert.equal(summary.routes["local-command"].warm.screenMs, undefined);
});

test("30 paired cold and warm runs per route reach coverage", () => {
  const summary = summarize(buildRows(30));
  assert.deepEqual(summary.rejected, {});
  assert.equal(summary.complete, true);
  assert.deepEqual(summary.coverage, []);
  for (const route of routes) {
    for (const run of runModes) {
      const bucket = summary.routes[route][run];
      assert.equal(bucket.samples, 30);
      assert.equal(typeof bucket.totalMs.p50, "number");
      assert.equal(typeof bucket.totalMs.p95, "number");
      assert.equal(typeof bucket.failures, "number");
      assert.equal(typeof bucket.wrongActions, "number");
      assert.equal(typeof bucket.costUsd, "number");
    }
  }
});

test("fewer than 30 pairs is reported as incomplete coverage", () => {
  const summary = summarize(buildRows(5));
  assert.equal(summary.complete, false);
  assert.deepEqual(
    summary.coverage.map((entry) => entry.route).sort(),
    [...routes].sort(),
  );
  for (const entry of summary.coverage) {
    assert.equal(entry.pairs, 5);
    assert.equal(entry.required, 30);
  }
});

test("rejected rows are counted and never summarized", () => {
  const rows = [
    row(),
    { type, route: "shell" },
    "sample contents",
    { ...row(), totalMs: "fast" },
  ];
  const summary = summarize(rows);
  assert.equal(summary.routes["model-request"].warm.samples, 1);
  assert.deepEqual(summary.rejected, {
    "unknown-route": 1,
    "not-an-object": 1,
    "invalid-total": 1,
  });
});

test("median and p95 use the nearest-rank order of the observed values", () => {
  const rows = [];
  for (let index = 1; index <= 20; index += 1) {
    rows.push(
      row({
        totalMs: index,
        finalResultMs: index,
        transcriptMs: 0,
        intentMs: 0,
        firstFeedbackMs: 0,
        screenMs: 0,
        verifiedEffectMs: 0,
        userWaitMs: 0,
        machineWaitMs: 0,
      }),
    );
  }
  const bucket = summarize(rows).routes["model-request"].warm;
  assert.deepEqual(bucket.totalMs, { samples: 20, p50: 10, p95: 19 });
  assert.equal(bucket.failures, 0);
  assert.equal(bucket.wrongActions, 0);
  assert.equal(bucket.costUsd, 0.04);
});

test("failures and wrong actions are counted per route and run mode", () => {
  const rows = [
    row({ outcome: "failed" }),
    row({ outcome: "stopped", wrongAction: true }),
    row({ outcome: "finished" }),
  ];
  const bucket = summarize(rows).routes["model-request"].warm;
  assert.equal(bucket.samples, 3);
  assert.equal(bucket.failures, 2);
  assert.equal(bucket.wrongActions, 1);
});

test("user wait and machine wait are summarized separately", () => {
  const bucket = summarize([
    row({ userWaitMs: 0, machineWaitMs: 100 }),
    row({ userWaitMs: 40, machineWaitMs: 50 }),
  ]).routes["model-request"].warm;
  assert.deepEqual(bucket.userWaitMs, { samples: 2, p50: 0, p95: 40 });
  assert.deepEqual(bucket.machineWaitMs, { samples: 2, p50: 50, p95: 100 });
});

test("a route with no rows is absent and left in coverage", () => {
  const summary = summarize([row({ route: "preview" })]);
  assert.equal("workflow-replay" in summary.routes, false);
  assert.equal(
    summary.coverage.some((entry) => entry.route === "workflow-replay"),
    true,
  );
});

test("coverage counts distinct matched cold and warm trial IDs", () => {
  const summary = summarize(buildRows(30));
  assert.equal(summary.complete, true);
  for (const route of routes) {
    assert.deepEqual(summary.routes[route].pairing, {
      pairs: 30,
      duplicateObservations: 0,
      conflictingObservations: 0,
      conflictingTrialIds: { cold: [], warm: [] },
      unmatchedObservations: 0,
      required: 30,
    });
  }
});

test("one repeated pair does not reach the 30-pair requirement", () => {
  const rows = buildRows(1).flatMap((single) => Array(30).fill(single));
  const summary = summarize(rows);
  assert.equal(summary.complete, false);
  for (const route of routes) {
    const entry = summary.coverage.find((item) => item.route === route);
    assert.equal(entry.pairs, 1);
    assert.equal(entry.required, 30);
    assert.equal(entry.duplicateObservations, 58);
    assert.equal(entry.unmatchedObservations, 0);
  }
});

test("29 distinct pairs are incomplete and 30 distinct pairs are complete", () => {
  const incomplete = summarize(buildRows(29));
  assert.equal(incomplete.complete, false);
  for (const route of routes) {
    assert.equal(
      incomplete.coverage.find((item) => item.route === route).pairs,
      29,
    );
  }
  assert.equal(summarize(buildRows(30)).complete, true);
});

test("cold and warm rows with disjoint IDs are not pairs", () => {
  const rows = buildRows(30).map((single) => ({
    ...single,
    trialId: single.trialId + "-" + single.run,
  }));
  const summary = summarize(rows);
  assert.equal(summary.complete, false);
  for (const route of routes) {
    const entry = summary.coverage.find((item) => item.route === route);
    assert.equal(entry.pairs, 0);
    assert.equal(entry.unmatchedObservations, 60);
    assert.equal(entry.duplicateObservations, 0);
  }
});

test("an unmatched observation is reported without being paired", () => {
  const rows = buildRows(30);
  const extra = {
    ...buildRows(30).find(
      (single) => single.route === "model-request" && single.run === "warm",
    ),
    trialId: "model-request-9999",
  };
  const summary = summarize([...rows, extra]);
  const entry = summary.routes["model-request"].pairing;
  assert.equal(entry.pairs, 30);
  assert.equal(entry.unmatchedObservations, 1);
  assert.equal(summary.complete, true);
});

test("a non-boolean wrongAction flag is rejected, never counted as false", () => {
  const summary = summarize([
    row({ wrongAction: "true" }),
    row({ trialId: "model-request-0001", wrongAction: 1 }),
    row({ trialId: "model-request-0002", wrongAction: undefined }),
    row({ trialId: "model-request-0003" }),
  ]);
  assert.deepEqual(summary.rejected, { "invalid-wrongAction": 3 });
  assert.equal(summary.rejectedRows, 3);
  assert.equal(summary.routes["model-request"].warm.wrongActions, 0);
  assert.equal(summary.routes["model-request"].warm.samples, 1);
});

test("a phase marked both measured and skipped is rejected", () => {
  assert.deepEqual(normalize(row({ skipped: ["intentMs"] })), {
    error: "measured-and-skipped-intentMs",
  });
  const summary = summarize([row({ skipped: ["intentMs"] })]);
  assert.deepEqual(summary.rejected, { "measured-and-skipped-intentMs": 1 });
  assert.equal(summary.rejectedRows, 1);
  assert.equal("model-request" in summary.routes, false);
});

test("a duplicate or unknown skipped phase is rejected", () => {
  assert.deepEqual(normalize(row({ skipped: ["screenMs", "screenMs"] })), {
    error: "duplicate-skipped-phase",
  });
});

test("a trial ID must be a short content-free label", () => {
  assert.deepEqual(normalize({ ...row(), trialId: undefined }), {
    error: "invalid-trialId",
  });
  assert.deepEqual(normalize({ ...row(), trialId: 7 }), {
    error: "invalid-trialId",
  });
  assert.deepEqual(normalize({ ...row(), trialId: "a".repeat(33) }), {
    error: "invalid-trialId",
  });
  assert.deepEqual(normalize({ ...row(), trialId: "open the invoice" }), {
    error: "invalid-trialId",
  });
  assert.equal(normalize({ ...row(), trialId: "trial_01-A" }).error, undefined);
});

// Paired statistics must describe one observation per mode per matched ID, so
// a repeated or extra row cannot move a reported number.
test("repeated observations of a paired trial do not change paired metrics", () => {
  const rows = buildRows(30);
  const first = rows.find(
    (row) => row.route === "model-request" && row.run === "warm",
  );
  const base = summarize(rows).routes["model-request"].paired.warm;
  const repeated = Array.from({ length: 40 }, () => ({
    ...first,
    wrongAction: true,
  }));
  const route = summarize([...rows, ...repeated]).routes["model-request"];

  assert.deepEqual(route.paired.warm, base);
  // The raw bucket still shows every accepted row, so nothing disappears.
  assert.equal(route.warm.samples, 70);
  assert.equal(route.warm.wrongActions, 42);
  assert.equal(route.warm.costUsd, 0.07);
  assert.equal(route.pairing.pairs, 30);
  assert.equal(route.pairing.duplicateObservations, 40);
  assert.equal(route.pairing.conflictingObservations, 40);
  assert.deepEqual(route.pairing.conflictingTrialIds, {
    cold: [],
    warm: ["model-request-0000"],
  });
});

test("unmatched observations do not change paired metrics", () => {
  const rows = buildRows(30);
  const first = rows.find(
    (row) => row.route === "model-request" && row.run === "warm",
  );
  const base = summarize(rows).routes["model-request"].paired.warm;
  const extra = Array.from({ length: 2 }, (unused, index) => ({
    ...first,
    trialId: "warm-only-" + index,
    totalMs: 9000,
    finalResultMs: 9000,
    machineWaitMs: 8980,
  }));
  const route = summarize([...rows, ...extra]).routes["model-request"];

  assert.deepEqual(route.paired.warm, base);
  assert.equal(route.paired.warm.totalMs.p95, 210);
  assert.equal(route.pairing.pairs, 30);
  assert.equal(route.pairing.unmatchedObservations, 2);
  assert.equal(route.warm.samples, 32);
});

test("a conflicting duplicate is flagged and cannot move a paired metric", () => {
  const rows = buildRows(30);
  const first = rows.find(
    (row) => row.route === "model-request" && row.run === "warm",
  );
  const base = summarize(rows).routes["model-request"].paired.warm;
  const route = summarize([
    ...rows,
    { ...first, totalMs: 9000, finalResultMs: 9000, machineWaitMs: 8980 },
  ]).routes["model-request"];

  assert.deepEqual(route.paired.warm, base);
  assert.equal(route.pairing.conflictingObservations, 1);
  assert.deepEqual(route.pairing.conflictingTrialIds, {
    cold: [],
    warm: ["model-request-0000"],
  });
  // The conflicting row is still counted in the raw bucket.
  assert.equal(route.warm.samples, 31);
});

test("an identical repeat is a duplicate but not a conflict", () => {
  const rows = buildRows(30);
  const first = rows.find(
    (row) => row.route === "model-request" && row.run === "warm",
  );
  const route = summarize([...rows, { ...first }]).routes["model-request"];

  assert.equal(route.pairing.duplicateObservations, 1);
  assert.equal(route.pairing.conflictingObservations, 0);
  assert.deepEqual(route.pairing.conflictingTrialIds, { cold: [], warm: [] });
});

test("paired metrics cover every route and match the single-pair sample", () => {
  const summary = summarize(buildRows(30));
  assert.equal(summary.complete, true);
  for (const route of routes) {
    const entry = summary.routes[route];
    assert.equal(entry.paired.pairs, 30);
    assert.equal(entry.paired.cold.samples, 30);
    assert.equal(entry.paired.warm.samples, 30);
    assert.deepEqual(entry.paired.cold.totalMs, entry.cold.totalMs);
    assert.deepEqual(entry.paired.warm.totalMs, entry.warm.totalMs);
  }
});
