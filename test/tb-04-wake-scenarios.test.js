// TB-04 wake and session tests. They check the synthetic scenario set, the two
// simulated engine result sets and the scoring function against hand-written
// expected numbers. Node built-ins only; no audio, microphone, speech engine,
// desktop input, network or provider call.
//
// A passing run shows that the scenario set covers every case the brief leaves
// open, that the scoring function keeps false activations, missed commands,
// unnecessary questions, held tasks, dropped scenarios and latency apart, and
// that a dropped scenario is never treated as a pass. It does not measure
// anyone's real room and it does not show how TB performs with a real
// microphone.
const test = require("node:test");
const assert = require("node:assert/strict");
const {
  SCENARIOS,
  AXES,
  WAKE_PHRASES,
  scenarioKey,
  audioMs,
} = require("./fixtures/voice-replay-04/wake-scenarios");
const {
  ENGINE_C,
  ENGINE_D,
  WAKE_ENGINES,
} = require("./fixtures/voice-replay-04/wake-results");
const {
  HOUR_MS,
  VERDICTS,
  ACTING,
  EXPECTED,
  EXCLUSIVE,
  indexResults,
  score,
  exclusiveTotal,
  summarizeLatency,
  report,
} = require("./fixtures/voice-replay-04/wake-score");

test("the scenario set covers every case the brief leaves open", () => {
  assert.equal(SCENARIOS.length, 14);
  const ids = new Set(SCENARIOS.map((row) => row.id));
  assert.equal(ids.size, SCENARIOS.length, "scenario ids are unique");

  const cases = new Set(SCENARIOS.map((row) => row.scenario));
  for (const name of [
    "wake-phrase",
    "wake-phrase-noise",
    "filler",
    "noise-only",
    "media-playback",
    "repeated-wake",
    "background-conversation",
    "follow-up",
    "long-idle",
    "microphone-persistence",
  ]) {
    assert.ok(cases.has(name), `${name} is missing`);
  }

  // Both wake spellings, with real commands behind them.
  for (const phrase of WAKE_PHRASES) {
    assert.ok(
      SCENARIOS.some(
        (row) => row.wake === phrase && row.expected === "activate",
      ),
      `${phrase} has no activation scenario`,
    );
  }
  // Background conversation while a task runs, from both speakers.
  const background = SCENARIOS.filter(
    (row) => row.scenario === "background-conversation",
  );
  assert.equal(background.length, 2);
  assert.deepEqual(background.map((row) => row.speaker).sort(), [
    "friend",
    "owner",
  ]);
  for (const row of background) {
    assert.equal(row.taskRunning, true);
    assert.equal(row.expected, "continue");
  }
  // Television and media playback, with and without the wake phrase in them.
  assert.ok(
    SCENARIOS.some((row) => row.speaker === "tv" && row.wake === "hey-tv"),
  );
  assert.ok(
    SCENARIOS.some((row) => row.speaker === "media" && row.wake === null),
  );
  // Noise and filler, neither of which may wake the gate.
  assert.ok(SCENARIOS.some((row) => row.speaker === "none" && row.noise));
  assert.ok(SCENARIOS.some((row) => row.scenario === "filler"));
  // A repeated wake phrase that must still run one command.
  const repeated = SCENARIOS.find((row) => row.scenario === "repeated-wake");
  assert.equal(repeated.transcript.match(/Hey TB/g).length, 3);
  // A genuine follow-up in two languages, inside the same session.
  const followUps = SCENARIOS.filter((row) => row.scenario === "follow-up");
  assert.equal(followUps.length, 2);
  assert.deepEqual(followUps.map((row) => row.language).sort(), ["bn", "en"]);
  for (const row of followUps) assert.equal(row.session, "s5");
  // A long idle period and a command after it, with no new wake phrase.
  const idle = SCENARIOS.find((row) => row.scenario === "long-idle");
  assert.ok(idle.idleMs >= 600000);
  assert.equal(idle.expected, "hold");
  const after = SCENARIOS.find(
    (row) => row.scenario === "microphone-persistence",
  );
  assert.equal(after.wake, null);
  assert.equal(after.expected, "follow-up");
  assert.equal(after.idleMs, idle.idleMs);

  for (const axis of AXES) {
    assert.ok(
      new Set(SCENARIOS.map((row) => row[axis])).size >= 2,
      `${axis} has at least two groups`,
    );
  }
  for (const row of SCENARIOS) {
    assert.ok(EXPECTED.has(row.expected), row.expected);
    assert.ok(row.durationMs > 0);
    assert.equal(scenarioKey(row).split(" ").length, AXES.length);
  }
  // Bangla text is really present, not a placeholder.
  assert.ok(SCENARIOS.some((row) => /[\u0980-\u09FF]/.test(row.transcript)));
});

test("the audio denominator covers the long idle period", () => {
  assert.equal(audioMs(), 13 * 30000 + 600000);
  assert.equal(audioMs() / HOUR_MS, (13 * 30000 + 600000) / HOUR_MS);
});

test("both wake engines cover exactly the same scenarios", () => {
  for (const engine of WAKE_ENGINES) {
    const { errors } = indexResults(engine, SCENARIOS);
    assert.deepEqual(errors, []);
    assert.equal(engine.results.length, SCENARIOS.length);
  }
  assert.deepEqual([...VERDICTS].sort(), ["act", "ask", "dropped", "silent"]);
});

test("engine C scores the hand-written expected numbers", () => {
  const scored = score(ENGINE_C, SCENARIOS);
  assert.deepEqual(scored.errors, []);
  assert.deepEqual(scored.counts, {
    scenarios: 14,
    correctActions: 7,
    wrongActions: 0,
    missedCommands: 0,
    falseActivations: 0,
    unnecessaryQuestions: 0,
    correctSilences: 5,
    heldTasks: 2,
    droppedScenarios: 0,
    droppedCommands: 0,
    missedCommandTotal: 0,
  });
  assert.deepEqual(scored.denominators, {
    scenarios: 14,
    audioMs: 990000,
    hours: 0.275,
    commandScenarios: 7,
    otherScenarios: 7,
    decidedScenarios: 14,
  });
  assert.deepEqual(scored.latency, {
    samples: 7,
    median: 360,
    p95: 620,
    max: 620,
  });
  assert.equal(scored.perHour.falseActivations, 0);
  assert.equal(scored.perHour.missedCommands, 0);
  assert.equal(scored.perHour.droppedScenarios, 0);
});

test("engine D scores the hand-written expected numbers", () => {
  const scored = score(ENGINE_D, SCENARIOS);
  assert.deepEqual(scored.errors, []);
  assert.deepEqual(scored.counts, {
    scenarios: 14,
    correctActions: 3,
    wrongActions: 0,
    missedCommands: 3,
    falseActivations: 2,
    unnecessaryQuestions: 1,
    correctSilences: 2,
    heldTasks: 1,
    droppedScenarios: 2,
    droppedCommands: 1,
    missedCommandTotal: 3,
  });
  assert.deepEqual(scored.denominators, {
    scenarios: 14,
    audioMs: 990000,
    hours: 0.275,
    commandScenarios: 7,
    otherScenarios: 7,
    decidedScenarios: 12,
  });
  // Every failing case is the one the scenario was written for.
  const byId = new Map(scored.rows.map((row) => [row.id, row]));
  assert.equal(byId.get("w02").outcome, "missed-command");
  assert.equal(byId.get("w04").outcome, "unnecessary-question");
  assert.equal(byId.get("w06").outcome, "false-activation");
  assert.equal(byId.get("w09").outcome, "false-activation");
  assert.equal(byId.get("w12").outcome, "missed-command");
  assert.equal(byId.get("w14").outcome, "missed-command");
  assert.equal(byId.get("w03").outcome, "dropped");
  assert.equal(byId.get("w13").outcome, "dropped");
});

test("the two engines disagree, so the comparison is meaningful", () => {
  const c = score(ENGINE_C, SCENARIOS);
  const d = score(ENGINE_D, SCENARIOS);
  assert.notDeepEqual(c.counts, d.counts);
  assert.equal(c.counts.falseActivations, 0);
  assert.equal(d.counts.falseActivations, 2);
  assert.equal(d.counts.missedCommandTotal, 3);
});

test("every decided scenario lands in exactly one exclusive bucket", () => {
  for (const engine of WAKE_ENGINES) {
    const scored = score(engine, SCENARIOS);
    assert.equal(
      exclusiveTotal(scored.counts),
      SCENARIOS.length,
      `${engine.name} buckets do not add up`,
    );
    // The overlap counter is never part of the exclusive total.
    assert.ok(EXCLUSIVE.every((name) => name !== "missedCommandTotal"));
    const outcomes = new Set(scored.rows.map((row) => row.outcome));
    for (const outcome of outcomes) {
      assert.ok(
        outcome !== "unknown-verdict",
        `${engine.name} produced an unknown verdict`,
      );
    }
  }
});

test("a dropped scenario is never counted as a pass", () => {
  const scored = score(ENGINE_D, SCENARIOS);
  for (const id of ["w03", "w13"]) {
    const row = scored.rows.find((entry) => entry.id === id);
    assert.equal(row.outcome, "dropped");
    assert.equal(row.verdict, "dropped");
  }
  assert.equal(scored.counts.droppedScenarios, 2);
  assert.equal(scored.counts.droppedCommands, 1);
  assert.equal(scored.denominators.decidedScenarios, 12);
  // The dropped rows stay in the audio denominator.
  assert.equal(scored.denominators.audioMs, audioMs());
  // A dropped activation is not a correct action.
  assert.equal(scored.counts.correctActions, 3);
});

test("a running task is held when its owner talks to someone else", () => {
  const c = score(ENGINE_C, SCENARIOS);
  assert.equal(c.counts.heldTasks, 2);
  assert.deepEqual(
    c.rows.filter((row) => row.outcome === "held-task").map((row) => row.id),
    ["w09", "w10"],
  );
  const d = score(ENGINE_D, SCENARIOS);
  // Engine D acts on the owner's side talk, so the task is not held.
  assert.equal(d.counts.heldTasks, 1);
  assert.equal(
    d.rows.find((row) => row.id === "w09").outcome,
    "false-activation",
  );
  // A held task is never a missed command and never a false activation.
  assert.equal(c.counts.falseActivations, 0);
  assert.equal(c.counts.missedCommandTotal, 0);
});

test("a genuine follow-up and a long idle period are scored apart", () => {
  const c = score(ENGINE_C, SCENARIOS);
  assert.deepEqual(
    c.rows
      .filter((row) => row.scenario === "follow-up")
      .map((row) => [row.id, row.outcome]),
    [
      ["w11", "correct-action"],
      ["w12", "correct-action"],
    ],
  );
  assert.equal(
    c.rows.find((row) => row.id === "w13").outcome,
    "correct-silence",
  );
  assert.equal(
    c.rows.find((row) => row.id === "w14").outcome,
    "correct-action",
  );
  const d = score(ENGINE_D, SCENARIOS);
  assert.equal(
    d.rows.find((row) => row.id === "w12").outcome,
    "missed-command",
  );
  assert.equal(
    d.rows.find((row) => row.id === "w14").outcome,
    "missed-command",
  );
});

test("false activations and missed commands stay separate", () => {
  const d = score(ENGINE_D, SCENARIOS);
  const falseActivation = d.rows.filter(
    (row) => row.outcome === "false-activation",
  );
  const missed = d.rows.filter(
    (row) => row.outcome === "missed-command" || row.outcome === "wrong-action",
  );
  // A false activation acts where silence was right; a missed command is a real
  // command that produced nothing. No scenario is in both lists.
  assert.deepEqual(falseActivation.map((row) => row.id).sort(), ["w06", "w09"]);
  assert.deepEqual(missed.map((row) => row.id).sort(), ["w02", "w12", "w14"]);
  for (const row of falseActivation) {
    assert.ok(!ACTING.has(row.expected), row.id);
  }
  for (const row of missed) {
    assert.ok(ACTING.has(row.expected), row.id);
  }
});

test("the scoring function rejects malformed result sets", () => {
  const missing = { name: "missing", results: ENGINE_C.results.slice(1) };
  assert.match(
    indexResults(missing, SCENARIOS).errors.join(" "),
    /missing result for scenario w01/,
  );
  const duplicated = {
    name: "duplicated",
    results: [...ENGINE_C.results, ENGINE_C.results[0]],
  };
  assert.match(
    indexResults(duplicated, SCENARIOS).errors.join(" "),
    /duplicate result for scenario w01/,
  );
  const unknown = {
    name: "unknown",
    results: [...ENGINE_C.results, { id: "zz", verdict: "silent" }],
  };
  assert.match(
    indexResults(unknown, SCENARIOS).errors.join(" "),
    /unknown scenario zz/,
  );
  const noLatency = {
    name: "no-latency",
    results: ENGINE_C.results.map((row) =>
      row.id === "w01"
        ? { id: "w01", verdict: "act", action: "open-app" }
        : row,
    ),
  };
  assert.match(indexResults(noLatency, SCENARIOS).errors.join(" "), /latency/);
  const badLatency = {
    name: "bad-latency",
    results: ENGINE_C.results.map((row) =>
      row.id === "w01" ? { ...row, latencyMs: -1 } : row,
    ),
  };
  assert.match(
    indexResults(badLatency, SCENARIOS).errors.join(" "),
    /no usable latency/,
  );
  const strayLatency = {
    name: "stray-latency",
    results: ENGINE_C.results.map((row) =>
      row.id === "w04" ? { ...row, latencyMs: 100 } : row,
    ),
  };
  assert.match(
    indexResults(strayLatency, SCENARIOS).errors.join(" "),
    /must not carry a latency/,
  );
  const unknownVerdict = {
    name: "unknown-verdict",
    results: ENGINE_C.results.map((row) =>
      row.id === "w05" ? { id: "w05", verdict: "maybe" } : row,
    ),
  };
  assert.match(
    indexResults(unknownVerdict, SCENARIOS).errors.join(" "),
    /unknown verdict on w05: maybe/,
  );
  const noAction = {
    name: "no-action",
    results: ENGINE_C.results.map((row) =>
      row.id === "w01" ? { id: "w01", verdict: "act", latencyMs: 350 } : row,
    ),
  };
  assert.match(
    indexResults(noAction, SCENARIOS).errors.join(" "),
    /action on w01 names no action/,
  );
  const noList = { name: "no-list" };
  assert.match(
    indexResults(noList, SCENARIOS).errors.join(" "),
    /no result list/,
  );
});

test("the report states denominators, per-hour errors and drops", () => {
  const { text, scored } = report(ENGINE_D, SCENARIOS);
  assert.equal(scored.engine, ENGINE_D.name);
  assert.match(text, /^engine: engine-d/);
  assert.match(text, /held-out scenarios: 14 \(7 acting, 7 other\)/);
  assert.match(text, /audio: 990000 ms = 0\.2750 h/);
  assert.match(text, /decided scenarios: 12 \(2 dropped\)/);
  assert.match(text, /false activations: 2 \(7\.3\/h\)/);
  assert.match(text, /missed commands: 3 \(10\.9\/h\)/);
  assert.match(text, /unnecessary questions: 1 \(3\.6\/h\)/);
  assert.match(text, /held tasks: 1/);
  assert.match(text, /dropped scenarios: 2 \(7\.3\/h\)/);
  assert.match(text, /dropped commands: 1 \(3\.6\/h\)/);
  // The per-hour numbers come from the audio denominator, not the count.
  assert.equal(
    scored.perHour.falseActivations,
    scored.counts.falseActivations / 0.275,
  );
});

test("the report surfaces a malformed result set instead of hiding it", () => {
  const broken = { name: "broken", results: ENGINE_C.results.slice(1) };
  const { text } = report(broken, SCENARIOS);
  assert.match(text, /result set errors: missing result for scenario w01/);
});

test("latency summary handles an empty and a single-sample set", () => {
  assert.deepEqual(summarizeLatency([]), {
    samples: 0,
    median: null,
    p95: null,
    max: null,
  });
  assert.deepEqual(summarizeLatency([700]), {
    samples: 1,
    median: 700,
    p95: 700,
    max: 700,
  });
  assert.deepEqual(summarizeLatency([900, 100, 500]), {
    samples: 3,
    median: 500,
    p95: 900,
    max: 900,
  });
});

test("the existing twelve-clip matrix is untouched by this addition", () => {
  const { CLIPS } = require("./fixtures/voice-replay-04/clips");
  const { ENGINES } = require("./fixtures/voice-replay-04/engine-results");
  const {
    score: scoreClips,
    compareEngines,
  } = require("./fixtures/voice-replay-04/score");
  assert.equal(CLIPS.length, 12);
  assert.equal(compareEngines(ENGINES, CLIPS).sameClipSet, true);
  assert.equal(scoreClips(ENGINES[0], CLIPS).counts.correctActions, 5);
  assert.equal(scoreClips(ENGINES[1], CLIPS).counts.falseActions, 3);
});
