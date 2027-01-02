// TB-04 wake and session scoring. Pure arithmetic over the scenario
// descriptors in wake-scenarios.js and hand-written engine results. No
// application code, no audio, no microphone, no speech engine, no network and
// no dependency beyond Node built-ins.
//
// Every decided scenario lands in exactly one exclusive bucket:
//   correct-action      an activation or follow-up ran the right action
//   wrong-action        an activation or follow-up ran a different action
//   missed-command      an activation or follow-up produced no action
//   false-activation    the gate acted when it had to stay silent
//   unnecessary-question the gate asked where acting or silence was right
//   correct-silence     the gate stayed silent on filler, noise or media
//   held-task           a running task was left alone while its owner talked
//   dropped             the scenario never reached the gate
//
// `missedCommands` is an overlap counter on top of those buckets: a wrong
// action, a missed command and an unnecessary question on an acting scenario
// all count once there, so it is never added to the exclusive total.
//
// Answer latency is end of speech to first feedback and is recorded for actions
// only.

const HOUR_MS = 3_600_000;
const VERDICTS = new Set(["act", "silent", "ask", "dropped"]);
const ACTING = new Set(["activate", "follow-up"]);
const EXPECTED = new Set([
  "activate",
  "silent",
  "follow-up",
  "continue",
  "hold",
]);

function indexResults(engine, scenarios) {
  const errors = [];
  const byId = new Map();
  if (!engine || !Array.isArray(engine.results)) {
    return { byId, errors: ["the engine has no result list"] };
  }
  for (const row of engine.results) {
    if (!row || typeof row !== "object") {
      errors.push("a result is not a record");
      continue;
    }
    if (byId.has(row.id))
      errors.push(`duplicate result for scenario ${row.id}`);
    byId.set(row.id, row);
  }
  for (const scenario of scenarios) {
    if (!byId.has(scenario.id))
      errors.push(`missing result for scenario ${scenario.id}`);
  }
  for (const row of engine.results) {
    if (!row || typeof row !== "object") continue;
    if (!scenarios.some((scenario) => scenario.id === row.id))
      errors.push(`result for unknown scenario ${row.id}`);
    if (!VERDICTS.has(row.verdict))
      errors.push(`unknown verdict on ${row.id}: ${row.verdict}`);
    if (row.verdict === "act") {
      if (typeof row.action !== "string")
        errors.push(`action on ${row.id} names no action`);
      if (!Number.isFinite(row.latencyMs) || row.latencyMs < 0)
        errors.push(`action on ${row.id} has no usable latency`);
    } else if (row.latencyMs !== undefined) {
      errors.push(`non-action on ${row.id} must not carry a latency`);
    }
  }
  return { byId, errors };
}

function score(engine, scenarios) {
  const { byId, errors } = indexResults(engine, scenarios);
  const counts = {
    scenarios: scenarios.length,
    correctActions: 0,
    wrongActions: 0,
    missedCommands: 0,
    falseActivations: 0,
    unnecessaryQuestions: 0,
    correctSilences: 0,
    heldTasks: 0,
    droppedScenarios: 0,
    droppedCommands: 0,
    // Overlap counter, never part of the exclusive total.
    missedCommandTotal: 0,
  };
  const latencies = [];
  const rows = [];

  for (const scenario of scenarios) {
    const result = byId.get(scenario.id);
    if (!result) continue;
    const row = {
      id: scenario.id,
      scenario: scenario.scenario,
      expected: scenario.expected,
      verdict: result.verdict,
    };
    if (result.verdict === "dropped") {
      counts.droppedScenarios += 1;
      if (ACTING.has(scenario.expected)) counts.droppedCommands += 1;
      row.outcome = "dropped";
      rows.push(row);
      continue;
    }
    const wantsAction = ACTING.has(scenario.expected);
    if (result.verdict === "act") {
      latencies.push(result.latencyMs);
      if (wantsAction && result.action === scenario.action) {
        counts.correctActions += 1;
        row.outcome = "correct-action";
      } else if (wantsAction) {
        counts.wrongActions += 1;
        counts.missedCommandTotal += 1;
        row.outcome = "wrong-action";
      } else {
        counts.falseActivations += 1;
        row.outcome = "false-activation";
      }
    } else if (result.verdict === "ask") {
      counts.unnecessaryQuestions += 1;
      if (wantsAction) counts.missedCommandTotal += 1;
      row.outcome = "unnecessary-question";
    } else if (result.verdict === "silent") {
      if (wantsAction) {
        counts.missedCommands += 1;
        counts.missedCommandTotal += 1;
        row.outcome = "missed-command";
      } else if (scenario.expected === "continue" && scenario.taskRunning) {
        counts.heldTasks += 1;
        row.outcome = "held-task";
      } else {
        counts.correctSilences += 1;
        row.outcome = "correct-silence";
      }
    } else {
      row.outcome = "unknown-verdict";
    }
    rows.push(row);
  }

  const audioMs = scenarios.reduce(
    (total, scenario) => total + scenario.durationMs,
    0,
  );
  const hours = audioMs / HOUR_MS;
  const perHour = (value) => (hours > 0 ? value / hours : null);
  const commandScenarios = scenarios.filter((scenario) =>
    ACTING.has(scenario.expected),
  ).length;

  return {
    engine: engine && engine.name,
    errors,
    counts,
    denominators: {
      scenarios: scenarios.length,
      audioMs,
      hours,
      commandScenarios,
      otherScenarios: scenarios.length - commandScenarios,
      decidedScenarios: scenarios.length - counts.droppedScenarios,
    },
    perHour: {
      falseActivations: perHour(counts.falseActivations),
      missedCommands: perHour(counts.missedCommandTotal),
      unnecessaryQuestions: perHour(counts.unnecessaryQuestions),
      droppedScenarios: perHour(counts.droppedScenarios),
      droppedCommands: perHour(counts.droppedCommands),
    },
    latency: summarizeLatency(latencies),
    rows,
  };
}

// The exclusive buckets, in the order a report lists them.
const EXCLUSIVE = [
  "correctActions",
  "wrongActions",
  "missedCommands",
  "falseActivations",
  "unnecessaryQuestions",
  "correctSilences",
  "heldTasks",
  "droppedScenarios",
];

function exclusiveTotal(counts) {
  return EXCLUSIVE.reduce((total, name) => total + counts[name], 0);
}

function summarizeLatency(values) {
  if (!values.length) return { samples: 0, median: null, p95: null, max: null };
  const sorted = [...values].sort((a, b) => a - b);
  const at = (fraction) =>
    sorted[
      Math.min(
        sorted.length - 1,
        Math.max(0, Math.ceil(fraction * sorted.length) - 1),
      )
    ];
  return {
    samples: sorted.length,
    median: at(0.5),
    p95: at(0.95),
    max: sorted[sorted.length - 1],
  };
}

function report(engine, scenarios) {
  const scored = score(engine, scenarios);
  const d = scored.denominators;
  const c = scored.counts;
  const per = (name) =>
    scored.perHour[name] === null ? "n/a" : scored.perHour[name].toFixed(1);
  const lines = [
    `engine: ${scored.engine}`,
    `held-out scenarios: ${d.scenarios} (${d.commandScenarios} acting, ${d.otherScenarios} other)`,
    `audio: ${d.audioMs} ms = ${d.hours.toFixed(4)} h`,
    `decided scenarios: ${d.decidedScenarios} (${c.droppedScenarios} dropped)`,
    `false activations: ${c.falseActivations} (${per("falseActivations")}/h)`,
    `missed commands: ${c.missedCommandTotal} (${per("missedCommands")}/h)`,
    `unnecessary questions: ${c.unnecessaryQuestions} (${per("unnecessaryQuestions")}/h)`,
    `held tasks: ${c.heldTasks}`,
    `dropped scenarios: ${c.droppedScenarios} (${per("droppedScenarios")}/h)`,
    `dropped commands: ${c.droppedCommands} (${per("droppedCommands")}/h)`,
    `latency ms (actions only): median ${scored.latency.median}, p95 ${scored.latency.p95}, max ${scored.latency.max}, samples ${scored.latency.samples}`,
  ];
  if (scored.errors.length)
    lines.push(`result set errors: ${scored.errors.join("; ")}`);
  return { text: lines.join("\n"), scored };
}

module.exports = {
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
};
