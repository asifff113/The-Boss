// Synthetic, content-free request spans for TB-07.
// No transcript, prompt, screen text, credential or provider payload exists
// in this fixture. Every row carries durations and counts only.
const { type, routes, phases } = require("../../scripts/request-span-summary");

function buildRow(route, run, index) {
  const base = route === "local-command" ? 40 : 180;
  const drift = run === "cold" ? 60 : 0;
  const totalMs = base + drift + (index % 7) * 5;
  const row = {
    type,
    route,
    run,
    // Content-free trial label that pairs a cold run with its warm run.
    trialId: route + "-" + String(index).padStart(4, "0"),
    outcome: index % 20 === 19 ? "failed" : "finished",
    totalMs,
    userWaitMs: route === "model-request" ? 10 : 0,
    machineWaitMs: route === "model-request" ? totalMs - 20 : totalMs,
    costUsd: route === "model-request" ? 0.001 : 0,
    wrongAction: index % 11 === 10,
  };
  const skipped = [];
  const stages = {
    transcriptMs: 5,
    intentMs: 9,
    firstFeedbackMs: 14,
    screenMs: 20,
    verifiedEffectMs: 30,
    finalResultMs: totalMs,
  };
  for (const phase of phases) {
    // A local shortcut never needs a screen phase.
    if (route === "local-command" && phase === "screenMs") {
      skipped.push(phase);
      continue;
    }
    // Synthetic routes without a visible effect mark it skipped.
    if (route === "preview" && phase === "verifiedEffectMs") {
      skipped.push(phase);
      continue;
    }
    row[phase] = Math.min(stages[phase], totalMs);
  }
  row.skipped = skipped;
  return row;
}

function buildRows(perRoute = 30) {
  const rows = [];
  for (const route of routes) {
    for (const run of ["cold", "warm"]) {
      for (let index = 0; index < perRoute; index += 1) {
        rows.push(buildRow(route, run, index));
      }
    }
  }
  return rows;
}

module.exports = { buildRow, buildRows };
