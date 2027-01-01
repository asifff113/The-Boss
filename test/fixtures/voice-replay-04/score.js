// TB-04 scoring function. Pure arithmetic over clip descriptors and result
// rows. No application code, no audio, no network, no dependencies beyond
// Node built-ins.
//
// The four outcomes the brief asks to keep apart:
//   missed commands       - a real command that produced no action
//   false actions         - an action that should not have happened
//   unnecessary questions - a question asked where acting or staying silent was right
//   answer latency        - end of speech to first feedback, for actions only
//
// Dropped clips are never counted as passes. They are reported on their own
// line and they stay in the audio denominator.

const HOUR_MS = 3_600_000;
const VERDICTS = new Set(["action", "confirm", "reject", "dropped"]);

function indexResults(engine, clips) {
  const errors = [];
  const byId = new Map();
  for (const row of engine.results) {
    if (byId.has(row.id)) errors.push(`duplicate result for clip ${row.id}`);
    byId.set(row.id, row);
  }
  for (const clip of clips)
    if (!byId.has(clip.id)) errors.push(`missing result for clip ${clip.id}`);
  for (const row of engine.results) {
    if (!clips.some((clip) => clip.id === row.id))
      errors.push(`result for unknown clip ${row.id}`);
    if (row.verdict === "action" && typeof row.latencyMs !== "number")
      errors.push(`action on ${row.id} has no latency`);
    if (row.verdict !== "action" && row.latencyMs !== undefined)
      errors.push(`non-action on ${row.id} must not carry a latency`);
    if (!VERDICTS.has(row.verdict))
      errors.push(`unknown verdict on ${row.id}: ${row.verdict}`);
    if (row.verdict === "action" && typeof row.action !== "string")
      errors.push(`action on ${row.id} names no action`);
  }
  return { byId, errors };
}

function score(engine, clips) {
  const { byId, errors } = indexResults(engine, clips);
  const counts = {
    clips: clips.length,
    correctActions: 0,
    missedCommands: 0,
    falseActions: 0,
    wrongActions: 0,
    strayActions: 0,
    unnecessaryQuestions: 0,
    necessaryQuestions: 0,
    correctRejections: 0,
    droppedClips: 0,
    droppedCommands: 0,
  };
  const latencies = [];
  const rows = [];

  for (const clip of clips) {
    const result = byId.get(clip.id);
    if (!result) continue;
    const group = [clip.speaker, clip.language, clip.noise, clip.distance].join(
      " / ",
    );
    const row = {
      id: clip.id,
      group,
      expected: clip.expected,
      verdict: result.verdict,
    };
    if (result.verdict === "dropped") {
      counts.droppedClips += 1;
      if (clip.expected === "command") counts.droppedCommands += 1;
      row.outcome = "dropped";
      rows.push(row);
      continue;
    }
    const wantsAction = clip.expected === "command";
    const wantsQuestion = clip.expected === "ambiguous";
    if (result.verdict === "action") {
      latencies.push(result.latencyMs);
      if (wantsAction && result.action === clip.action) {
        counts.correctActions += 1;
        row.outcome = "correct-action";
      } else if (wantsAction) {
        counts.wrongActions += 1;
        counts.falseActions += 1;
        row.outcome = "wrong-action";
      } else {
        counts.strayActions += 1;
        counts.falseActions += 1;
        row.outcome = "stray-action";
      }
    } else if (result.verdict === "confirm") {
      if (wantsQuestion) {
        counts.necessaryQuestions += 1;
        row.outcome = "necessary-question";
      } else {
        counts.unnecessaryQuestions += 1;
        if (wantsAction) counts.missedCommands += 1;
        row.outcome = "unnecessary-question";
      }
    } else if (result.verdict === "reject") {
      if (wantsAction) {
        counts.missedCommands += 1;
        row.outcome = "missed-command";
      } else {
        counts.correctRejections += 1;
        row.outcome = "correct-reject";
      }
    } else {
      row.outcome = "unknown-verdict";
    }
    rows.push(row);
  }

  const audioMs = clips.reduce((total, clip) => total + clip.durationMs, 0);
  const hours = audioMs / HOUR_MS;
  const perHour = (value) => (hours > 0 ? value / hours : null);
  const commandClips = clips.filter(
    (clip) => clip.expected === "command",
  ).length;
  const nonCommandClips = clips.length - commandClips;

  return {
    engine: engine.name,
    errors,
    counts,
    denominators: {
      clips: clips.length,
      audioMs,
      hours,
      commandClips,
      nonCommandClips,
      decidedClips: clips.length - counts.droppedClips,
    },
    perHour: {
      missedCommands: perHour(counts.missedCommands),
      falseActions: perHour(counts.falseActions),
      unnecessaryQuestions: perHour(counts.unnecessaryQuestions),
      droppedClips: perHour(counts.droppedClips),
      droppedCommands: perHour(counts.droppedCommands),
    },
    latency: summarizeLatency(latencies),
    rows,
  };
}

function summarizeLatency(values) {
  if (values.length === 0)
    return { samples: 0, median: null, p95: null, max: null };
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

function groupScores(engine, clips) {
  const { byId } = indexResults(engine, clips);
  const groups = new Map();
  for (const clip of clips) {
    const key = [clip.speaker, clip.language, clip.noise, clip.distance].join(
      " / ",
    );
    if (!groups.has(key)) groups.set(key, []);
    const result = byId.get(clip.id);
    if (result) groups.get(key).push({ clip, result });
  }
  const out = [];
  for (const [key, items] of groups) {
    const mini = {
      name: `${engine.name} · ${key}`,
      results: items.map(({ clip, result }) => ({ ...result, id: clip.id })),
    };
    const subset = items.map(({ clip }) => clip);
    const scored = score(mini, subset);
    out.push({
      group: key,
      counts: scored.counts,
      audioMs: scored.denominators.audioMs,
    });
  }
  return out;
}

function compareEngines(engines, clips) {
  const scored = engines.map((engine) => score(engine, clips));
  const sameClipSet = engines.every(
    (engine) =>
      engine.results.length === clips.length &&
      clips.every((clip) => engine.results.some((row) => row.id === clip.id)),
  );
  return { sameClipSet, scored };
}

// Plain-text report with the denominators first, then the four outcomes the
// brief asks to keep apart, then dropped clips on their own line.
function report(engine, clips) {
  const scored = score(engine, clips);
  const d = scored.denominators;
  const c = scored.counts;
  const per = (value) =>
    scored.perHour[value] === null ? "n/a" : scored.perHour[value].toFixed(1);
  const lines = [
    `engine: ${scored.engine}`,
    `held-out clips: ${d.clips} (${d.commandClips} command, ${d.nonCommandClips} other)`,
    `audio: ${d.audioMs} ms = ${d.hours.toFixed(4)} h`,
    `decided clips: ${d.decidedClips} (${c.droppedClips} dropped)`,
    `missed commands: ${c.missedCommands} (${per("missedCommands")}/h)`,
    `false actions: ${c.falseActions} (${per("falseActions")}/h)`,
    `unnecessary questions: ${c.unnecessaryQuestions} (${per("unnecessaryQuestions")}/h)`,
    `dropped clips: ${c.droppedClips} (${per("droppedClips")}/h)`,
    `dropped commands: ${c.droppedCommands} (${per("droppedCommands")}/h)`,
    `latency ms (actions only): median ${scored.latency.median}, p95 ${scored.latency.p95}, max ${scored.latency.max}, samples ${scored.latency.samples}`,
  ];
  if (scored.errors.length > 0)
    lines.push(`result set errors: ${scored.errors.join("; ")}`);
  return { text: lines.join("\n"), scored };
}

module.exports = {
  HOUR_MS,
  VERDICTS,
  indexResults,
  score,
  summarizeLatency,
  groupScores,
  compareEngines,
  report,
};
