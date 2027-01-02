const test = require("node:test");
const assert = require("node:assert/strict");
const {
  type,
  checks,
  statuses,
  outcomes,
  cacheKey,
  normalizeResult,
  runChecks,
  buildScorecard,
  createCache,
  createLiveProbe,
} = require("../scripts/model-capability-scorecard");
const {
  row,
  stubs,
  models,
  expected,
} = require("./fixtures/model-capabilities");

function probeFor(name) {
  return stubs[name];
}

test("the module exposes only content-free fields and fixed vocabularies", () => {
  assert.deepEqual(checks, [
    "text",
    "structuredActions",
    "imageInput",
    "smallTargetSelection",
    "ambiguityConfidence",
  ]);
  assert.deepEqual(statuses, ["tested", "unsupported", "unknown"]);
  assert.deepEqual(outcomes, [
    "passed",
    "failed",
    "rejected",
    "skipped",
    "error",
  ]);
  assert.equal(type, "tb-model-capability");
});

test("a probe row keeps its check, outcome and short reason", () => {
  assert.deepEqual(normalizeResult(row("text", "passed")), {
    result: { type, check: "text", outcome: "passed" },
  });
  assert.deepEqual(normalizeResult(row("imageInput", "rejected", "why")), {
    result: {
      type,
      check: "imageInput",
      outcome: "rejected",
      reason: "why",
    },
  });
});

test("content, unknown checks and unknown outcomes are rejected", () => {
  assert.deepEqual(normalizeResult("nope"), { error: "not-an-object" });
  assert.deepEqual(normalizeResult({ ...row("text", "passed"), type: "x" }), {
    error: "wrong-type",
  });
  assert.deepEqual(normalizeResult(row("screenshot", "passed")), {
    error: "unknown-check",
  });
  assert.deepEqual(normalizeResult(row("text", "maybe")), {
    error: "unknown-outcome",
  });
  assert.deepEqual(normalizeResult(row("text", "passed", "")), {
    error: "invalid-reason",
  });
  // A prompt, screenshot or provider payload must never enter a scorecard.
  for (const field of ["prompt", "screenshot", "image", "apiKey", "text"]) {
    assert.deepEqual(
      normalizeResult({ ...row("text", "passed"), [field]: "secret" }),
      { error: "unexpected-field" },
    );
  }
});

test("every synthetic stub scores the hand-written expectation", () => {
  for (const name of Object.keys(stubs)) {
    const run = runChecks({ model: models[name], probe: probeFor(name) });
    assert.equal(run.error, undefined, name);
    const built = buildScorecard({ model: models[name], results: run.results });
    assert.equal(built.error, undefined, name);
    const card = built.scorecard;
    const want = expected[name];
    assert.equal(card.provider, models[name].provider);
    assert.equal(card.model, models[name].model);
    assert.equal(card.version, models[name].version);
    assert.equal(card.key, cacheKey(models[name]));
    assert.equal(card.grade, want.grade, name);
    assert.equal(card.complete, want.complete, name);
    assert.deepEqual(card.status, want.status, name);
    assert.deepEqual(card.counts, want.counts, name);
    for (const check of checks) {
      assert.ok(statuses.includes(card.status[check]));
      assert.equal(card.detail[check].status, card.status[check]);
    }
  }
});

test("a text-only model never probes screen checks", () => {
  const seen = [];
  const probe = (model, check) => {
    seen.push(check);
    return probeFor("textOnly")(model, check);
  };
  const run = runChecks({ model: models.textOnly, probe });
  assert.equal(run.error, undefined);
  assert.deepEqual(seen, ["text", "structuredActions", "imageInput"]);
  const skipped = run.results.filter((r) => r.outcome === "skipped");
  assert.deepEqual(
    skipped.map((r) => [r.check, r.reason]),
    [
      ["smallTargetSelection", "needs-image-input"],
      ["ambiguityConfidence", "needs-image-input"],
    ],
  );
});

test("an unchecked model stays unknown rather than supported", () => {
  const built = buildScorecard({
    model: models.capable,
    results: [row("text", "passed")],
  });
  assert.equal(built.error, undefined);
  assert.equal(built.scorecard.complete, false);
  assert.equal(built.scorecard.grade, "unknown");
  assert.equal(built.scorecard.status.imageInput, "unknown");
  assert.equal(built.scorecard.detail.imageInput.reason, "not-probed");
  assert.deepEqual(built.scorecard.counts, {
    tested: 1,
    unsupported: 0,
    unknown: 4,
  });
});

test("a probe that throws is recorded as unknown, never as supported", () => {
  const probe = () => {
    throw Error("boom");
  };
  const run = runChecks({ model: models.erroring, probe });
  assert.equal(run.error, undefined);
  assert.deepEqual(
    run.results.map((r) => r.outcome),
    ["error", "error", "error", "error", "error"],
  );
  const built = buildScorecard({
    model: models.erroring,
    results: run.results,
  });
  assert.equal(built.scorecard.grade, "unknown");
  assert.equal(built.scorecard.complete, false);
});

test("invalid models, probes, check lists and duplicate results are refused", () => {
  assert.deepEqual(runChecks({ model: { provider: "p" }, probe: () => {} }), {
    error: "invalid-model",
  });
  assert.deepEqual(runChecks({ model: models.capable, probe: 1 }), {
    error: "invalid-probe",
  });
  assert.deepEqual(
    runChecks({
      model: models.capable,
      probe: () => {},
      only: ["text", "text"],
    }),
    { error: "invalid-check-list" },
  );
  assert.deepEqual(
    runChecks({ model: models.capable, probe: () => {}, only: ["nope"] }),
    { error: "invalid-check-list" },
  );
  const bad = runChecks({
    model: models.capable,
    probe: () => ({ type, check: "text", outcome: "passed", prompt: "x" }),
  });
  assert.deepEqual(bad, { error: "unexpected-field", check: "text" });
  assert.deepEqual(buildScorecard({ model: models.capable }), {
    error: "invalid-results",
  });
  assert.deepEqual(
    buildScorecard({
      model: models.capable,
      results: [row("text", "passed"), row("text", "failed")],
    }),
    { error: "duplicate-check" },
  );
});

test("a partial run reports only the requested checks", () => {
  const run = runChecks({
    model: models.capable,
    probe: probeFor("capable"),
    only: ["text", "imageInput"],
  });
  assert.equal(run.error, undefined);
  assert.deepEqual(
    run.results.map((r) => r.check),
    ["text", "imageInput"],
  );
});

test("the cache is keyed by provider, model and version", () => {
  const cache = createCache();
  assert.equal(cache.needsRecheck(models.capable), "no-entry");

  const run = runChecks({
    model: models.capable,
    probe: probeFor("capable"),
  });
  const built = buildScorecard({
    model: models.capable,
    results: run.results,
  });
  assert.deepEqual(cache.set(models.capable, built.scorecard), {
    scorecard: built.scorecard,
  });
  assert.equal(cache.size(), 1);
  assert.equal(cache.needsRecheck(models.capable), undefined);
  assert.equal(cache.get(models.capable), built.scorecard);

  // A new version of the same model must be rechecked.
  const bumped = { ...models.capable, version: "2" };
  assert.equal(cache.needsRecheck(bumped), "version-changed");
  assert.equal(cache.get(bumped), undefined);

  // A different model must be rechecked too.
  assert.equal(cache.needsRecheck(models.weakVision), "model-changed");

  // A scorecard built for another model cannot be stored under this key.
  assert.deepEqual(cache.set(models.weakVision, built.scorecard), {
    error: "mismatched-scorecard",
  });
  assert.deepEqual(cache.set({ provider: "p" }, built.scorecard), {
    error: "invalid-model",
  });
  assert.equal(cache.needsRecheck({ provider: "p" }), "invalid-model");
});

test("the live probe seam is disabled by default and needs a transport", () => {
  const off = createLiveProbe();
  assert.equal(off.enabled, false);
  assert.throws(() => off.probe(models.capable, "text"), /live-probe-disabled/);

  assert.throws(() => createLiveProbe({ enabled: true }), /needs-send/);

  let calls = 0;
  const on = createLiveProbe({
    enabled: true,
    send: (model, check) => {
      calls += 1;
      return row(check, "passed");
    },
  });
  assert.equal(on.enabled, true);
  assert.deepEqual(on.probe(models.capable, "text"), row("text", "passed"));
  assert.equal(calls, 1);
});
