const { createInterface } = require("node:readline");
// Standalone, content-free timing summary for TB-07.
// Rows carry durations only. No transcript, prompt, screen text, credential
// or provider payload is read here. Collection hooks belong to the
// integration owner; this module only normalizes and summarizes rows.

const type = "tb-request-span";
const routes = ["local-command", "model-request", "workflow-replay", "preview"];
const phases = [
  "transcriptMs",
  "intentMs",
  "firstFeedbackMs",
  "screenMs",
  "verifiedEffectMs",
  "finalResultMs",
];
const runModes = ["cold", "warm"];
const outcomes = ["finished", "paused", "failed", "stopped"];
const screenRequired = { "local-command": false };

function isTime(value) {
  return Number.isFinite(value) && value >= 0;
}

function percentile(sorted, fraction) {
  if (!sorted.length) return undefined;
  return sorted[Math.ceil(sorted.length * fraction) - 1];
}

function stats(times) {
  const sorted = [...times].sort((a, b) => a - b);
  if (!sorted.length) return undefined;
  return {
    samples: sorted.length,
    p50: percentile(sorted, 0.5),
    p95: percentile(sorted, 0.95),
  };
}

function normalize(row) {
  if (!row || typeof row !== "object") return { error: "not-an-object" };
  if (row.type !== type) return { error: "wrong-type" };
  if (!routes.includes(row.route)) return { error: "unknown-route" };
  if (!runModes.includes(row.run)) return { error: "unknown-run-mode" };
  if (!outcomes.includes(row.outcome)) return { error: "unknown-outcome" };
  if (!isTime(row.totalMs)) return { error: "invalid-total" };

  const skipped = Array.isArray(row.skipped) ? row.skipped : [];
  if (skipped.some((phase) => !phases.includes(phase))) {
    return { error: "unknown-skipped-phase" };
  }

  const times = {};
  for (const phase of phases) {
    const value = row[phase];
    if (value === undefined || value === null) {
      if (!skipped.includes(phase)) return { error: "missing-" + phase };
      continue;
    }
    if (!isTime(value) || value > row.totalMs) {
      return { error: "invalid-" + phase };
    }
    times[phase] = value;
  }

  const userWaitMs = row.userWaitMs === undefined ? 0 : row.userWaitMs;
  const machineWaitMs = row.machineWaitMs === undefined ? 0 : row.machineWaitMs;
  if (!isTime(userWaitMs) || !isTime(machineWaitMs)) {
    return { error: "invalid-wait" };
  }
  if (userWaitMs + machineWaitMs > row.totalMs) {
    return { error: "wait-exceeds-total" };
  }
  if (
    row.costUsd !== undefined &&
    !(Number.isFinite(row.costUsd) && row.costUsd >= 0)
  ) {
    return { error: "invalid-cost" };
  }

  const normalized = {
    type: type,
    route: row.route,
    run: row.run,
    outcome: row.outcome,
    totalMs: row.totalMs,
    userWaitMs: userWaitMs,
    machineWaitMs: machineWaitMs,
    costUsd: row.costUsd === undefined ? 0 : row.costUsd,
    wrongAction: row.wrongAction === true,
    skipped: phases.filter((phase) => !(phase in times)),
  };
  for (const phase of phases) {
    if (phase in times) normalized[phase] = times[phase];
  }
  return { row: normalized };
}

function groupKey(route, run) {
  return route + " " + run;
}

function summarize(rows, options) {
  const minimumPairs = (options && options.minimumPairs) || 30;
  const rejected = {};
  const groups = new Map();

  for (const raw of rows || []) {
    const result = normalize(raw);
    if (result.error) {
      rejected[result.error] = (rejected[result.error] || 0) + 1;
      continue;
    }
    const key = groupKey(result.row.route, result.row.run);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(result.row);
  }

  const summary = { routes: {}, rejected: rejected, coverage: [] };

  for (const route of routes) {
    const entry = {};
    for (const run of runModes) {
      const group = groups.get(groupKey(route, run)) || [];
      if (!group.length) continue;
      const bucket = {
        samples: group.length,
        failures: group.filter((row) => row.outcome !== "finished").length,
        wrongActions: group.filter((row) => row.wrongAction).length,
        costUsd:
          Math.round(group.reduce((sum, row) => sum + row.costUsd, 0) * 1e6) /
          1e6,
        totalMs: stats(group.map((row) => row.totalMs)),
        userWaitMs: stats(group.map((row) => row.userWaitMs)),
        machineWaitMs: stats(group.map((row) => row.machineWaitMs)),
      };
      for (const phase of phases) {
        const phaseStats = stats(
          group.filter((row) => phase in row).map((row) => row[phase]),
        );
        if (phaseStats) bucket[phase] = phaseStats;
      }
      const skippedCounts = {};
      for (const phase of phases) {
        const count = group.filter((row) => row.skipped.includes(phase)).length;
        if (count) skippedCounts[phase] = count;
      }
      if (Object.keys(skippedCounts).length) bucket.skipped = skippedCounts;
      if (screenRequired[route] !== true) bucket.screenOptional = true;
      entry[run] = bucket;
    }
    if (Object.keys(entry).length) summary.routes[route] = entry;
    const pairs = Math.min(
      entry.cold ? entry.cold.samples : 0,
      entry.warm ? entry.warm.samples : 0,
    );
    if (pairs < minimumPairs) {
      summary.coverage.push({
        route: route,
        pairs: pairs,
        required: minimumPairs,
      });
    }
  }
  summary.complete = summary.coverage.length === 0;
  return summary;
}

async function main() {
  const rows = [];
  const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
  for await (const line of lines) {
    try {
      rows.push(JSON.parse(line));
    } catch {
      // The same terminal can carry Electron logs and build messages.
    }
  }
  console.log(JSON.stringify(summarize(rows), null, 2));
}

if (require.main === module) void main();

module.exports = {
  type: type,
  routes: routes,
  phases: phases,
  runModes: runModes,
  outcomes: outcomes,
  screenRequired: screenRequired,
  normalize: normalize,
  summarize: summarize,
  stats: stats,
};
