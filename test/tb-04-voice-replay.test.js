// TB-04 replay matrix tests. They check the synthetic clip set, the two
// simulated engine result sets and the scoring function against hand-written
// expected numbers. Node built-ins only; no audio, microphone, speech engine,
// desktop input, network or provider call.
//
// A passing run shows that the matrix covers the required groups, that the
// scoring function keeps the four outcomes apart, and that dropped clips are
// never treated as passes. It does not measure anyone's real room, and it does
// not show how TB performs with a real microphone.
const test = require("node:test");
const assert = require("node:assert/strict");
const {
  CLIPS,
  AXES,
  groupKey,
  matrix,
  audioMs,
} = require("./fixtures/voice-replay-04/clips");
const {
  ENGINE_A,
  ENGINE_B,
  ENGINES,
} = require("./fixtures/voice-replay-04/engine-results");
const {
  HOUR_MS,
  VERDICTS,
  indexResults,
  score,
  summarizeLatency,
  groupScores,
  compareEngines,
  report,
} = require("./fixtures/voice-replay-04/score");

test("the clip set covers speaker, language, noise and distance groups", () => {
  assert.equal(CLIPS.length, 12);
  assert.deepEqual(AXES, ["speaker", "language", "noise", "distance"]);
  const ids = new Set(CLIPS.map((clip) => clip.id));
  assert.equal(ids.size, CLIPS.length, "clip ids are unique");
  for (const axis of AXES) {
    const values = new Set(CLIPS.map((clip) => clip[axis]));
    assert.ok(values.size >= 2, `${axis} has at least two groups`);
  }
  // The groups the acceptance test names by hand.
  const has = (filter) => CLIPS.some(filter);
  assert.ok(has((c) => c.speaker === "owner" && c.expected === "side-talk"));
  assert.ok(has((c) => c.speaker === "tv"));
  assert.ok(has((c) => c.noise === "fan" && c.expected === "command"));
  assert.ok(
    has((c) => c.transcript.endsWith("—")),
    "an interrupted command",
  );
  assert.ok(has((c) => c.language === "bn" && c.expected === "command"));
  assert.ok(has((c) => c.language === "mixed" && c.expected === "command"));
  // Bangla text is really present, not a placeholder.
  assert.ok(CLIPS.some((c) => /[\u0980-\u09FF]/.test(c.transcript)));
  // Every clip has a duration so the per-hour denominators are real.
  for (const clip of CLIPS) assert.ok(clip.durationMs > 0);
});

test("the matrix lists one group per clip and the audio denominator", () => {
  const rows = matrix();
  assert.equal(rows.length, CLIPS.length);
  for (const row of rows) {
    const clip = CLIPS.find((c) => c.id === row.id);
    assert.equal(row.group, groupKey(clip));
  }
  assert.equal(audioMs(), 12 * 30000);
  assert.equal(audioMs() / HOUR_MS, 0.1);
});

test("both engines cover exactly the same held-out clips", () => {
  const { sameClipSet } = compareEngines(ENGINES, CLIPS);
  assert.equal(sameClipSet, true);
  for (const engine of ENGINES) {
    const { errors } = indexResults(engine, CLIPS);
    assert.deepEqual(errors, []);
  }
});

test("engine A scores the hand-written expected numbers", () => {
  const scored = score(ENGINE_A, CLIPS);
  assert.deepEqual(scored.errors, []);
  assert.deepEqual(scored.counts, {
    clips: 12,
    correctActions: 5,
    missedCommands: 1,
    falseActions: 0,
    wrongActions: 0,
    strayActions: 0,
    unnecessaryQuestions: 1,
    necessaryQuestions: 1,
    correctRejections: 4,
    droppedClips: 1,
    droppedCommands: 1,
  });
  assert.deepEqual(scored.denominators, {
    clips: 12,
    audioMs: 360000,
    hours: 0.1,
    commandClips: 7,
    nonCommandClips: 5,
    decidedClips: 11,
  });
  assert.deepEqual(scored.latency, {
    samples: 5,
    median: 500,
    p95: 800,
    max: 800,
  });
  // Per-hour errors use the audio denominator, not the clip count.
  assert.equal(scored.perHour.missedCommands, 10);
  assert.equal(scored.perHour.falseActions, 0);
  assert.equal(scored.perHour.unnecessaryQuestions, 10);
  assert.equal(scored.perHour.droppedClips, 10);
  assert.equal(scored.perHour.droppedCommands, 10);
});

test("engine B scores the hand-written expected numbers", () => {
  const scored = score(ENGINE_B, CLIPS);
  assert.deepEqual(scored.errors, []);
  assert.deepEqual(scored.counts, {
    clips: 12,
    correctActions: 5,
    missedCommands: 1,
    falseActions: 3,
    wrongActions: 0,
    strayActions: 3,
    unnecessaryQuestions: 1,
    necessaryQuestions: 0,
    correctRejections: 2,
    droppedClips: 1,
    droppedCommands: 1,
  });
  assert.deepEqual(scored.latency, {
    samples: 8,
    median: 420,
    p95: 900,
    max: 900,
  });
  assert.equal(scored.perHour.falseActions, 30);
  assert.equal(scored.perHour.missedCommands, 10);
});

test("the two engines disagree, so the comparison is meaningful", () => {
  const { scored } = compareEngines(ENGINES, CLIPS);
  assert.equal(scored.length, 2);
  assert.notDeepEqual(scored[0].counts, scored[1].counts);
  assert.equal(scored[0].perHour.falseActions, 0);
  assert.equal(scored[1].perHour.falseActions, 30);
});

test("a dropped clip is never counted as a pass", () => {
  const scored = score(ENGINE_A, CLIPS);
  const dropped = scored.rows.find((row) => row.id === "c05");
  assert.equal(dropped.outcome, "dropped");
  assert.equal(dropped.verdict, "dropped");
  // c05 is a real command, so the drop also shows in the dropped-command count
  // and the decided denominator shrinks by one.
  assert.equal(scored.counts.droppedCommands, 1);
  assert.equal(scored.denominators.decidedClips, 11);
  // Exclusive buckets only. `missedCommands` and `falseActions` overlap other
  // buckets by design: an unnecessary question on a clear command is both a
  // missed command and an unnecessary question.
  const total =
    scored.counts.correctActions +
    scored.counts.wrongActions +
    scored.counts.strayActions +
    scored.counts.unnecessaryQuestions +
    scored.counts.necessaryQuestions +
    scored.counts.correctRejections +
    scored.counts.droppedClips;
  assert.equal(total, CLIPS.length, "every clip lands in exactly one bucket");
});

test("the four outcomes are tracked separately", () => {
  const scored = score(ENGINE_B, CLIPS);
  const byOutcome = (outcome) =>
    scored.rows.filter((row) => row.outcome === outcome);
  // An action on side talk is a false action, not a missed command.
  assert.deepEqual(
    byOutcome("stray-action").map((row) => row.id),
    ["c02", "c07", "c10"],
  );
  assert.equal(scored.counts.missedCommands, 1);
  assert.deepEqual(
    byOutcome("missed-command").map((row) => row.id),
    [],
  );
  // c09 asked a question where a command was clear: a missed command and an
  // unnecessary question, counted once in each.
  assert.deepEqual(
    byOutcome("unnecessary-question").map((row) => row.id),
    ["c09"],
  );
  assert.equal(
    scored.latency.samples,
    scored.counts.correctActions + scored.counts.falseActions,
  );
});

test("group scores keep the denominators per group", () => {
  const groups = groupScores(ENGINE_A, CLIPS);
  const totalAudio = groups.reduce((sum, group) => sum + group.audioMs, 0);
  assert.equal(totalAudio, audioMs());
  const totalClips = groups.reduce((sum, group) => sum + group.counts.clips, 0);
  assert.equal(totalClips, CLIPS.length);
  // c05 alone sits in the owner / en / fan / far group and was dropped.
  const droppedGroup = groups.find(
    (group) => group.group === "owner / en / fan / far",
  );
  assert.equal(droppedGroup.counts.droppedClips, 1);
});

test("the scoring function rejects malformed result sets", () => {
  const missing = { name: "missing", results: ENGINE_A.results.slice(1) };
  assert.match(
    indexResults(missing, CLIPS).errors.join(" "),
    /missing result for clip c01/,
  );
  const duplicated = {
    name: "duplicated",
    results: [...ENGINE_A.results, ENGINE_A.results[0]],
  };
  assert.match(
    indexResults(duplicated, CLIPS).errors.join(" "),
    /duplicate result for clip c01/,
  );
  const unknown = {
    name: "unknown",
    results: [...ENGINE_A.results, { id: "zz", verdict: "reject" }],
  };
  assert.match(
    indexResults(unknown, CLIPS).errors.join(" "),
    /unknown clip zz/,
  );
  const noLatency = {
    name: "no-latency",
    results: ENGINE_A.results.map((row) =>
      row.id === "c01" ? { id: "c01", verdict: "action" } : row,
    ),
  };
  assert.match(indexResults(noLatency, CLIPS).errors.join(" "), /no latency/);
  const strayLatency = {
    name: "stray-latency",
    results: ENGINE_A.results.map((row) =>
      row.id === "c02" ? { ...row, latencyMs: 100 } : row,
    ),
  };
  assert.match(
    indexResults(strayLatency, CLIPS).errors.join(" "),
    /must not carry a latency/,
  );
  const unknownVerdict = {
    name: "unknown-verdict",
    results: ENGINE_A.results.map((row) =>
      row.id === "c11" ? { id: "c11", verdict: "maybe" } : row,
    ),
  };
  assert.match(
    indexResults(unknownVerdict, CLIPS).errors.join(" "),
    /unknown verdict on c11: maybe/,
  );
  const noAction = {
    name: "no-action",
    results: ENGINE_A.results.map((row) =>
      row.id === "c01" ? { id: "c01", verdict: "action", latencyMs: 400 } : row,
    ),
  };
  assert.match(
    indexResults(noAction, CLIPS).errors.join(" "),
    /action on c01 names no action/,
  );
  assert.deepEqual([...VERDICTS].sort(), [
    "action",
    "confirm",
    "dropped",
    "reject",
  ]);
});

test("the report states denominators, per-hour errors and drops", () => {
  const { text, scored } = report(ENGINE_B, CLIPS);
  assert.equal(scored.engine, ENGINE_B.name);
  const lines = text.split("\n");
  assert.match(lines[0], /^engine: engine-b/);
  assert.match(text, /held-out clips: 12 \(7 command, 5 other\)/);
  assert.match(text, /audio: 360000 ms = 0\.1000 h/);
  assert.match(text, /decided clips: 11 \(1 dropped\)/);
  assert.match(text, /missed commands: 1 \(10\.0\/h\)/);
  assert.match(text, /false actions: 3 \(30\.0\/h\)/);
  assert.match(text, /unnecessary questions: 1 \(10\.0\/h\)/);
  assert.match(text, /dropped clips: 1 \(10\.0\/h\)/);
  assert.match(text, /dropped commands: 1 \(10\.0\/h\)/);
  assert.match(text, /latency ms \(actions only\): median 420, p95 900/);
  // The per-hour numbers come from the audio denominator, not the clip count.
  assert.equal(scored.perHour.falseActions, scored.counts.falseActions / 0.1);
});

test("the report surfaces a malformed result set instead of hiding it", () => {
  const broken = { name: "broken", results: ENGINE_A.results.slice(1) };
  const { text } = report(broken, CLIPS);
  assert.match(text, /result set errors: missing result for clip c01/);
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
