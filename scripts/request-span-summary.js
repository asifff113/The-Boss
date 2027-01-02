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
// A trial ID is a short, content-free label that links one cold observation
// with its warm observation. It must never carry a prompt, a transcript or a
// screen value, so it is limited to a bounded set of plain characters.
const trialIdPattern = /^[A-Za-z0-9_-]{1,32}$/;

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
  if (new Set(skipped).size !== skipped.length) {
    return { error: "duplicate-skipped-phase" };
  }
  if (typeof row.trialId !== "string" || !trialIdPattern.test(row.trialId)) {
    return { error: "invalid-trialId" };
  }
  if (typeof row.wrongAction !== "boolean") {
    return { error: "invalid-wrongAction" };
  }

  const times = {};
  for (const phase of phases) {
    const value = row[phase];
    if (value !== undefined && value !== null && skipped.includes(phase)) {
      return { error: "measured-and-skipped-" + phase };
    }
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
    trialId: row.trialId,
    outcome: row.outcome,
    totalMs: row.totalMs,
    userWaitMs: userWaitMs,
    machineWaitMs: machineWaitMs,
    costUsd: row.costUsd === undefined ? 0 : row.costUsd,
    wrongAction: row.wrongAction,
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

// Two observations of the same trial in the same run mode are the same
// measurement only when every reported value matches. Anything else is a
// conflict that must stay visible instead of being averaged away.
function measurementKey(row) {
  return JSON.stringify([
    row.outcome,
    row.totalMs,
    row.userWaitMs,
    row.machineWaitMs,
    row.costUsd,
    row.wrongAction,
    row.skipped,
    ...phases.map((phase) => (phase in row ? row[phase] : null)),
  ]);
}

function pairRoute(observed) {
  const first = { cold: new Map(), warm: new Map() };
  const counts = { cold: new Map(), warm: new Map() };
  const conflicting = { cold: new Set(), warm: new Set() };
  let duplicateObservations = 0;
  let conflictingObservations = 0;
  for (const run of runModes) {
    const group = observed[run];
    if (!group) continue;
    for (const row of group) {
      const key = measurementKey(row);
      const seenRow = first[run].get(row.trialId);
      counts[run].set(row.trialId, (counts[run].get(row.trialId) || 0) + 1);
      if (seenRow === undefined) {
        first[run].set(row.trialId, { row: row, key: key });
        continue;
      }
      duplicateObservations += 1;
      if (seenRow.key !== key) {
        conflictingObservations += 1;
        conflicting[run].add(row.trialId);
      }
    }
  }
  const coldIds = counts.cold;
  const warmIds = counts.warm;
  let pairs = 0;
  let unmatchedObservations = 0;
  // One observation per mode per matched ID: the first one recorded, so a
  // later repeat cannot move a reported statistic.
  const pairedRows = { cold: [], warm: [] };
  for (const id of new Set([...coldIds.keys(), ...warmIds.keys()])) {
    const inCold = coldIds.has(id);
    const inWarm = warmIds.has(id);
    if (inCold && inWarm) {
      pairs += 1;
      pairedRows.cold.push(first.cold.get(id).row);
      pairedRows.warm.push(first.warm.get(id).row);
      continue;
    }
    unmatchedObservations +=
      (inCold ? coldIds.get(id) : 0) + (inWarm ? warmIds.get(id) : 0);
  }
  return {
    pairs: pairs,
    duplicateObservations: duplicateObservations,
    conflictingObservations: conflictingObservations,
    conflictingTrialIds: {
      cold: [...conflicting.cold].sort(),
      warm: [...conflicting.warm].sort(),
    },
    unmatchedObservations: unmatchedObservations,
    pairedRows: pairedRows,
  };
}

function bucketFor(route, group) {
  const bucket = {
    samples: group.length,
    failures: group.filter((row) => row.outcome !== "finished").length,
    wrongActions: group.filter((row) => row.wrongAction).length,
    costUsd:
      Math.round(group.reduce((sum, row) => sum + row.costUsd, 0) * 1e6) / 1e6,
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
  return bucket;
}

function summarize(rows, options) {
  const minimumPairs = (options && options.minimumPairs) || 30;
  const rejected = {};
  let rejectedRows = 0;
  const groups = new Map();

  for (const raw of rows || []) {
    const result = normalize(raw);
    if (result.error) {
      rejected[result.error] = (rejected[result.error] || 0) + 1;
      rejectedRows += 1;
      continue;
    }
    const key = groupKey(result.row.route, result.row.run);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(result.row);
  }

  const summary = {
    routes: {},
    rejected: rejected,
    rejectedRows: rejectedRows,
    coverage: [],
  };

  for (const route of routes) {
    const entry = {};
    const observed = {};
    for (const run of runModes) {
      const group = groups.get(groupKey(route, run)) || [];
      if (!group.length) continue;
      observed[run] = group;
      entry[run] = bucketFor(route, group);
    }
    const pairing = pairRoute(observed);
    const { pairedRows, ...pairingCounts } = pairing;
    if (Object.keys(entry).length) {
      summary.routes[route] = {
        ...entry,
        pairing: { ...pairingCounts, required: minimumPairs },
      };
      if (pairing.pairs) {
        summary.routes[route].paired = {
          pairs: pairing.pairs,
          cold: bucketFor(route, pairedRows.cold),
          warm: bucketFor(route, pairedRows.warm),
        };
      }
    }
    if (pairing.pairs < minimumPairs) {
      summary.coverage.push({
        route: route,
        pairs: pairing.pairs,
        required: minimumPairs,
        duplicateObservations: pairing.duplicateObservations,
        conflictingObservations: pairing.conflictingObservations,
        unmatchedObservations: pairing.unmatchedObservations,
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
