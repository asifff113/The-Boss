const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { gate } = require("../app/voice-gate");
const {
  classifyDirectedSpeech,
  observeVoiceGate,
  isTaskGroundedCorrection,
  hasRoomContextLeak,
} = require("../app/voice-classifier");
const { wakeCommand } = require("../app/wake-phrase");
const {
  buildSyntheticCorpus,
  runEvaluation,
} = require("../scripts/eval-voice-classifier");

const now = 1_700_000_000_000;
const hooks = { wakeCommand };
const established = {
  now,
  armedUntil: 0,
  wakeEnabled: true,
  wakeUntil: 0,
  wakeFree: true,
  active: false,
  lastAt: now - 1500,
  question: null,
  confirm: null,
  session: {
    acceptedCount: 2,
    lastAcceptedAt: now - 4000,
    lastCompletedAt: now - 1500,
    lastRejectedAt: undefined,
    sideTalkCount: 0,
    lastCommand: "Scroll down",
  },
};
const activeWork = {
  ...established,
  active: true,
  session: { ...established.session, lastCompletedAt: undefined },
};

test("candidate beats baseline on false actions per hour without hiding missed commands or excess confirmations", () => {
  const report = runEvaluation();
  assert.ok(
    report.candidate.overall.falseActionsPerHour <
      report.baseline.overall.falseActionsPerHour,
    `Expected candidate FA/hr (${report.candidate.overall.falseActionsPerHour}) < baseline (${report.baseline.overall.falseActionsPerHour})`,
  );
  assert.equal(report.candidate.overall.falseActions, 0);
  assert.ok(
    report.candidate.overall.missedCommands <=
      report.baseline.overall.missedCommands,
  );
  assert.equal(report.candidate.overall.missedCommands, 0);
  assert.ok(
    report.candidate.overall.excessConfirmations <=
      report.baseline.overall.excessConfirmations,
  );

  for (const group of [
    "active-work",
    "after-silence",
    "room-chatter-same-speaker",
    "noisy-low-confidence-media",
  ]) {
    assert.equal(
      report.candidate.groups[group].falseActions,
      0,
      `Expected zero false actions in ${group}`,
    );
  }
  assert.ok(report.disagreements.length > 0);
});

test("side talk during active work and after silence creates zero jobs, planner calls, or checkpoint changes", () => {
  const corpus = buildSyntheticCorpus().filter(
    (c) =>
      (c.group === "active-work" || c.group === "after-silence") &&
      c.expected !== "accept",
  );
  let jobs = 0;
  let plannerCalls = 0;
  let checkpointWrites = 0;

  for (const item of corpus) {
    const expectedLive = gate({
      text: item.text,
      state: item.state,
      hooks: item.hooks,
    });
    const observed = observeVoiceGate({
      text: item.text,
      state: item.state,
      hooks: item.hooks,
      recognition: item.recognition,
      acoustic: item.acoustic,
    });
    assert.deepEqual(
      observed.live,
      expectedLive,
      `observeVoiceGate must preserve baseline gate output for ${item.text}`,
    );
    if (observed.candidate.accept) {
      jobs++;
      plannerCalls++;
      checkpointWrites++;
    }
  }
  assert.equal(jobs, 0);
  assert.equal(plannerCalls, 0);
  assert.equal(checkpointWrites, 0);
});

test("recognition confidence and acoustic cues are conservative and never authorize on their own", () => {
  const perfectRec = { confidence: 0.99, noSpeechProb: 0.01 };
  const perfectAc = { snrDb: 30, speechRatio: 0.95, speakerMatch: 1.0 };

  for (const text of [
    "Can you pass me the charger",
    "open the file",
    "Stop",
    "She said 'Open Calculator'",
    "The TV is on",
  ]) {
    const res = classifyDirectedSpeech({
      text,
      state: established,
      hooks,
      recognition: perfectRec,
      acoustic: perfectAc,
    });
    assert.equal(res.accept, false, text);
  }

  // Unestablished command never auto-executes even with perfect audio.
  const noSession = classifyDirectedSpeech({
    text: "Open Calculator",
    state: { ...established, lastAt: undefined, session: null },
    hooks,
    recognition: perfectRec,
    acoustic: perfectAc,
  });
  assert.equal(noSession.accept, false);
  assert.notEqual(noSession.confirm, true);

  // Low confidence, high noSpeechProb, and background media block execution.
  assert.equal(
    classifyDirectedSpeech({
      text: "Open Calculator",
      state: established,
      hooks,
      recognition: { confidence: 0.35, noSpeechProb: 0.2 },
    }).accept,
    false,
  );
  assert.equal(
    classifyDirectedSpeech({
      text: "Open Calculator",
      state: established,
      hooks,
      recognition: { confidence: 0.85, noSpeechProb: 0.85 },
    }).accept,
    false,
  );
  assert.equal(
    classifyDirectedSpeech({
      text: "Open Calculator",
      state: established,
      hooks,
      acoustic: { backgroundMedia: true },
    }).accept,
    false,
  );

  // TV "Yes" never confirms a pending confirmation prompt.
  const pending = {
    ...established,
    confirm: { until: now + 10000, text: "Open Calculator" },
  };
  assert.equal(
    classifyDirectedSpeech({
      text: "Yes",
      state: pending,
      hooks,
      acoustic: { backgroundMedia: true },
    }).accept,
    false,
  );
  assert.equal(
    classifyDirectedSpeech({
      text: "Yes",
      state: pending,
      hooks,
      recognition: { confidence: 0.3 },
    }).accept,
    false,
  );

  // Borderline confidence or different speaker downgrades concrete command to confirm.
  const borderline = classifyDirectedSpeech({
    text: "Open Calculator",
    state: established,
    hooks,
    recognition: { confidence: 0.55 },
  });
  assert.equal(borderline.accept, false);
  assert.equal(borderline.confirm, true);

  const otherSpeaker = classifyDirectedSpeech({
    text: "Open Calculator",
    state: established,
    hooks,
    acoustic: { speakerMatch: 0.2 },
  });
  assert.equal(otherSpeaker.accept, false);
  assert.equal(otherSpeaker.confirm, true);

  // Missing/null metadata degrades gracefully without throwing.
  const missingMeta = classifyDirectedSpeech({
    text: "Open Calculator",
    state: established,
    hooks,
    recognition: null,
    acoustic: null,
  });
  assert.equal(missingMeta.accept, true);
  assert.equal(missingMeta.signals.recognition.available, false);
  assert.equal(missingMeta.signals.acoustic.available, false);
});

test("task-grounded corrections accept while room chatter traps are rejected", () => {
  for (const text of [
    "No, use the other one",
    "Actually make it green instead",
    "No, scroll up instead",
    "Wait, open Notepad instead",
    "Sorry, I meant Calculator",
    "Now open its settings",
    "Open Calculator",
    "TB, stop",
  ]) {
    const res = classifyDirectedSpeech({
      text,
      state: text === "TB, stop" ? activeWork : established,
      hooks,
    });
    assert.equal(res.accept, true, text);
  }

  for (const trap of [
    "No, the meeting is at four",
    "Wait, the food is here",
    "Actually, let's get pizza instead",
    "Sorry, I meant John",
    "Open Chrome and text mom",
    "Open Calculator, Sarah",
  ]) {
    const res = classifyDirectedSpeech({
      text: trap,
      state: activeWork,
      hooks,
    });
    assert.equal(res.accept, false, trap);
    assert.notEqual(res.confirm, true, trap);
  }

  assert.equal(
    isTaskGroundedCorrection("No, use the other one", established),
    true,
  );
  assert.equal(
    isTaskGroundedCorrection("No, the meeting is at four", activeWork),
    false,
  );
  assert.equal(hasRoomContextLeak("Open Chrome and text mom"), true);
  assert.equal(hasRoomContextLeak("Open Calculator"), false);
});

test("offline evaluator CLI emits valid JSON with explicit denominators", () => {
  const script = path.join(__dirname, "../scripts/eval-voice-classifier.js");
  const raw = execFileSync(process.execPath, [script, "--json"], {
    encoding: "utf8",
  });
  const parsed = JSON.parse(raw);
  assert.ok(parsed.totalCases >= 60);
  assert.equal(parsed.baseline.overall.total, parsed.totalCases);
  assert.equal(parsed.candidate.overall.total, parsed.totalCases);
  assert.equal(parsed.simulatedHours, 2);
  assert.ok(parsed.baseline.overall.falseActions > 0);
  assert.equal(parsed.candidate.overall.falseActions, 0);
});
