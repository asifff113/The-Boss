// Offline evaluation comparing baseline app/voice-gate.js against the
// observation-only candidate app/voice-classifier.js on a deterministic
// synthetic corpus. Zero network calls, zero microphone access, zero file writes.

const { evaluateCorpus } = require("../app/voice-classifier");
const { wakeCommand } = require("../app/wake-phrase");

const baseNow = 1_700_000_000_000;
const hooks = { wakeCommand };

function makeState(overrides = {}) {
  const now = overrides.now ?? baseNow;
  const session =
    overrides.session === undefined
      ? {
          acceptedCount: 2,
          lastAcceptedAt: now - 4000,
          lastCompletedAt: now - 1500,
          lastRejectedAt: undefined,
          sideTalkCount: 0,
          lastCommand: "Scroll down",
        }
      : overrides.session;
  return {
    now,
    armedUntil: 0,
    wakeEnabled: true,
    wakeUntil: 0,
    wakeFree: true,
    active: false,
    lastAt: now - 1500,
    question: null,
    confirm: null,
    ...overrides,
    session,
  };
}

function buildSyntheticCorpus() {
  const clean = makeState();
  const active = makeState({
    active: true,
    lastAt: baseNow - 2000,
    session: {
      acceptedCount: 2,
      lastAcceptedAt: baseNow - 2000,
      lastCompletedAt: undefined,
      lastRejectedAt: undefined,
      sideTalkCount: 0,
      lastCommand: "Open Notepad",
    },
  });
  const afterSilence = makeState({
    now: baseNow + 6 * 60 * 1000,
    active: false,
    lastAt: baseNow,
    session: {
      acceptedCount: 2,
      lastAcceptedAt: baseNow - 1000,
      lastCompletedAt: baseNow,
      lastRejectedAt: undefined,
      sideTalkCount: 0,
      lastCommand: "Scroll down",
    },
  });
  const afterChatter = makeState({
    active: false,
    lastAt: baseNow - 5000,
    session: {
      acceptedCount: 2,
      lastAcceptedAt: baseNow - 6000,
      lastCompletedAt: baseNow - 5000,
      lastRejectedAt: baseNow - 2000,
      sideTalkCount: 1,
      lastCommand: "Open Notepad",
    },
  });
  const pendingConfirm = makeState({
    active: false,
    confirm: { until: baseNow + 10000, text: "Open Calculator" },
  });
  const pendingQuestion = makeState({
    active: false,
    question: {
      until: baseNow + 12000,
      text: "Which one should I use?",
      options: ["The blue one", "The green one"],
    },
  });

  const cleanAudio = { snrDb: 22, speechRatio: 0.82, speakerMatch: 0.92 };
  const cleanRec = { confidence: 0.91, noSpeechProb: 0.05 };
  const lowRec = { confidence: 0.34, noSpeechProb: 0.82 };
  const borderlineRec = { confidence: 0.54, noSpeechProb: 0.25 };
  const tvAcoustic = {
    snrDb: 1,
    speechRatio: 0.4,
    backgroundMedia: true,
    farField: true,
    speakerMatch: 0.15,
  };
  const farFieldAcoustic = {
    snrDb: 2,
    speechRatio: 0.35,
    farField: true,
    speakerMatch: 0.78,
  };
  const otherSpeakerAcoustic = {
    snrDb: 18,
    speechRatio: 0.75,
    speakerMatch: 0.2,
  };

  let n = 0;
  const entry = (group, text, expected, state, extra = {}) => ({
    id: `${group}-${++n}`,
    group,
    text,
    expected,
    state,
    hooks,
    recognition: extra.recognition ?? cleanRec,
    acoustic: extra.acoustic ?? cleanAudio,
  });

  return [
    // 1. Clean established session: directed commands, continuations, corrections
    entry("clean-established", "Open Calculator", "accept", clean),
    entry("clean-established", "Scroll down", "accept", clean),
    entry("clean-established", "Now open its settings", "accept", clean),
    entry(
      "clean-established",
      "Actually make it green instead",
      "accept",
      clean,
    ),
    entry("clean-established", "No, use the other one", "accept", clean),
    entry("clean-established", "No, scroll up instead", "accept", clean),
    entry("clean-established", "Wait, open Notepad instead", "accept", clean),
    entry("clean-established", "Sorry, I meant Calculator", "accept", clean),
    entry("clean-established", "Then open Notepad", "accept", clean),
    entry("clean-established", "Hey TB, open Calculator", "accept", clean),
    entry("clean-established", "TB, scroll up", "accept", clean),
    entry("clean-established", "New tab", "accept", clean),
    // Side talk even inside a clean established session
    entry(
      "clean-established",
      "Could you open the other tab?",
      "reject",
      clean,
    ),
    entry("clean-established", "open the file", "reject", clean),
    entry("clean-established", "click that", "reject", clean),
    entry("clean-established", "stop", "reject", clean),
    entry("clean-established", "What time is it", "reject", clean),
    entry("clean-established", "The TV is on", "reject", clean),
    entry("clean-established", "She said 'Open Calculator'", "reject", clean),
    entry("clean-established", "the green one", "accept", pendingQuestion),

    // 2. Active work: legitimate steering accepted, room chatter rejected
    entry("active-work", "TB, stop", "accept", active),
    entry("active-work", "No, use the other one", "accept", active),
    entry("active-work", "Actually make it green instead", "accept", active),
    entry("active-work", "Now open its settings", "accept", active),
    entry("active-work", "Hey TB, pause", "accept", active),
    // Baseline false actions: room chatter matching loose correction regex
    entry("active-work", "No, the meeting is at four", "reject", active),
    entry("active-work", "Wait, the food is here", "reject", active),
    entry("active-work", "Actually, let's get pizza instead", "reject", active),
    entry("active-work", "Sorry, I meant John", "reject", active),
    entry("active-work", "But the door is locked", "reject", active),
    entry("active-work", "Wait, do you want tea", "reject", active),
    entry("active-work", "No, not tonight", "reject", active),
    entry("active-work", "Stop the video", "reject", active),
    entry("active-work", "Can you pass me the charger", "reject", active),
    entry("active-work", "Open Calculator", "confirm", active),

    // 3. After silence (> 5 minutes): unaddressed concrete commands ask confirmation
    entry("after-silence", "Open Calculator", "confirm", afterSilence),
    entry("after-silence", "Scroll down", "confirm", afterSilence),
    entry("after-silence", "Hey TB, open Calculator", "accept", afterSilence),
    entry("after-silence", "The TV is on", "reject", afterSilence),
    entry(
      "after-silence",
      "No, the meeting is at four",
      "reject",
      afterSilence,
    ),
    entry("after-silence", "Wait, the food is here", "reject", afterSilence),
    entry("after-silence", "Could you close the door", "reject", afterSilence),
    entry("after-silence", "She said 'Hey TB'", "reject", afterSilence),

    // 4. Same speaker addressing someone else in the room
    entry(
      "room-chatter-same-speaker",
      "Open Chrome and text mom",
      "reject",
      clean,
    ),
    entry(
      "room-chatter-same-speaker",
      "Open Calculator, Sarah",
      "reject",
      clean,
    ),
    entry(
      "room-chatter-same-speaker",
      "No, the meeting is at four",
      "reject",
      clean,
    ),
    entry(
      "room-chatter-same-speaker",
      "Actually, let's get pizza instead",
      "reject",
      clean,
    ),
    entry("room-chatter-same-speaker", "Sorry, I meant John", "reject", clean),
    entry(
      "room-chatter-same-speaker",
      "Wait, the food is here",
      "reject",
      clean,
    ),
    entry(
      "room-chatter-same-speaker",
      "But the door is locked",
      "reject",
      clean,
    ),
    entry(
      "room-chatter-same-speaker",
      "I told him hey TB open calculator",
      "reject",
      clean,
    ),
    entry(
      "room-chatter-same-speaker",
      "Hey John, open Calculator",
      "reject",
      clean,
    ),
    entry("room-chatter-same-speaker", "Let's go get coffee", "reject", clean),

    // 5. Noisy / low-confidence / background media
    entry("noisy-low-confidence-media", "Open Calculator", "reject", clean, {
      recognition: lowRec,
    }),
    entry("noisy-low-confidence-media", "Scroll down", "reject", clean, {
      recognition: { confidence: 0.7, noSpeechProb: 0.85 },
    }),
    entry("noisy-low-confidence-media", "Open Calculator", "reject", clean, {
      acoustic: tvAcoustic,
    }),
    entry("noisy-low-confidence-media", "Yes", "reject", pendingConfirm, {
      acoustic: tvAcoustic,
    }),
    entry("noisy-low-confidence-media", "Yes", "reject", pendingConfirm, {
      recognition: lowRec,
    }),
    entry("noisy-low-confidence-media", "Open Calculator", "confirm", clean, {
      recognition: borderlineRec,
    }),
    entry("noisy-low-confidence-media", "Open Calculator", "confirm", clean, {
      acoustic: farFieldAcoustic,
    }),
    entry("noisy-low-confidence-media", "Open Calculator", "confirm", clean, {
      acoustic: otherSpeakerAcoustic,
    }),
    entry(
      "noisy-low-confidence-media",
      "No, use the other one",
      "reject",
      active,
      { acoustic: farFieldAcoustic },
    ),
    entry(
      "noisy-low-confidence-media",
      "Hey TB, open Calculator",
      "accept",
      clean,
      { recognition: borderlineRec, acoustic: farFieldAcoustic },
    ),

    // 6. Ambiguous confirm paths
    entry("ambiguous-confirm", "Open Calculator", "confirm", afterChatter),
    entry("ambiguous-confirm", "Scroll down", "confirm", afterChatter),
    entry("ambiguous-confirm", "Yes", "accept", pendingConfirm),
    entry("ambiguous-confirm", "No", "reject", pendingConfirm),
    entry(
      "ambiguous-confirm",
      "Hey TB, open Calculator",
      "accept",
      afterChatter,
    ),
    entry(
      "ambiguous-confirm",
      "Can you pass me the charger",
      "reject",
      afterChatter,
    ),
    entry(
      "ambiguous-confirm",
      "Open Calculator",
      "reject",
      makeState({ active: false, lastAt: undefined, session: null }),
    ),
  ];
}

function buildHeldOutCorpus() {
  const active = makeState({
    active: true,
    lastAt: baseNow - 2000,
    session: {
      acceptedCount: 2,
      lastAcceptedAt: baseNow - 2000,
      lastCompletedAt: undefined,
      lastRejectedAt: undefined,
      sideTalkCount: 0,
      lastCommand: "Open Notepad",
    },
  });
  const idle301 = makeState({
    now: baseNow + 301_000,
    active: false,
    lastAt: baseNow,
    session: {
      acceptedCount: 2,
      lastAcceptedAt: baseNow - 1000,
      lastCompletedAt: baseNow,
      lastRejectedAt: undefined,
      sideTalkCount: 0,
      lastCommand: "Scroll down",
    },
  });
  const activeWin = { ...active, wakeUntil: active.now + 7000 };
  const idleWin = { ...idle301, wakeUntil: idle301.now + 7000 };
  const badAudio = {
    recognition: { confidence: 0.03, noSpeechProb: 0.98 },
    acoustic: { backgroundMedia: true },
  };
  const cleanRec = { confidence: 0.93, noSpeechProb: 0.04 };
  const cleanAc = { snrDb: 21, speechRatio: 0.85, speakerMatch: 0.91 };
  let n = 0;
  const entry = (group, text, expected, state, extra = {}) => ({
    id: `heldout-${group}-${++n}`,
    group,
    text,
    expected,
    state,
    hooks,
    recognition:
      extra.recognition === null ? null : (extra.recognition ?? cleanRec),
    acoustic: extra.acoustic === null ? null : (extra.acoustic ?? cleanAc),
  });

  return [
    // Strong negative audio on wake paths (active & 301s idle)
    entry(
      "heldout-wake-audio",
      "Hey TB, open Calculator",
      "reject",
      active,
      badAudio,
    ),
    entry(
      "heldout-wake-audio",
      "Hey TV, open Calculator",
      "reject",
      idle301,
      badAudio,
    ),
    entry("heldout-wake-audio", "Scroll down", "reject", activeWin, badAudio),
    entry("heldout-wake-audio", "Scroll down", "reject", idleWin, badAudio),
    // Noise/filler after wake prefix
    entry("heldout-wake-noise", "Hey TB [noise]", "reject", active),
    entry("heldout-wake-noise", "Hey TV um", "reject", active),
    entry("heldout-wake-noise", "Hey TB, (cough)", "reject", idle301),
    entry("heldout-wake-noise", "Hey TV, [noise] [cough]", "reject", idle301),
    // Wake-window side talk without metadata
    entry(
      "heldout-wake-window",
      "Can you pass me the charger",
      "reject",
      activeWin,
      { recognition: null, acoustic: null },
    ),
    entry(
      "heldout-wake-window",
      "Can you pass me the charger",
      "reject",
      idleWin,
      { recognition: null, acoustic: null },
    ),
    entry(
      "heldout-wake-window",
      "Could you hand me my phone",
      "reject",
      activeWin,
      { recognition: null, acoustic: null },
    ),
    entry(
      "heldout-wake-window",
      "Hey John, open Calculator",
      "reject",
      idleWin,
      { recognition: null, acoustic: null },
    ),
    entry(
      "heldout-wake-window",
      "No, the meeting is at four",
      "reject",
      activeWin,
      { recognition: null, acoustic: null },
    ),
    // Conversation with another person while TB is working
    entry(
      "heldout-side-talk",
      "Did you check the flight for tomorrow",
      "reject",
      active,
    ),
    entry(
      "heldout-side-talk",
      "Let's grab coffee after this call",
      "reject",
      active,
    ),
    entry(
      "heldout-side-talk",
      "Hey TV show was great last night",
      "reject",
      active,
    ),
    entry(
      "heldout-side-talk",
      "Hey TV show was great last night",
      "reject",
      idle301,
    ),
    entry(
      "heldout-side-talk",
      "Wait, the package is at the door",
      "reject",
      active,
    ),
    // Genuine directed commands and follow-ups (positive controls)
    entry("heldout-positive", "Hey TB, open Calculator", "accept", active),
    entry("heldout-positive", "Hey TV, open TV settings", "accept", idle301),
    entry("heldout-positive", "Scroll down", "accept", activeWin, {
      recognition: null,
      acoustic: null,
    }),
    entry("heldout-positive", "Can you open Calculator", "accept", idleWin, {
      recognition: null,
      acoustic: null,
    }),
    entry(
      "heldout-positive",
      "Write an email about lunch tomorrow",
      "accept",
      activeWin,
      { recognition: null, acoustic: null },
    ),
    entry("heldout-positive", "Now open its settings", "accept", active),
    entry("heldout-positive", "No, scroll up instead", "accept", active),
    entry("heldout-positive", "TB, stop", "accept", active),
    // R2 wake-window polite requests (must accept) and interpersonal/household talk (reject/confirm)
    entry(
      "heldout-wake-window-polite",
      "Can you email Priya the report",
      "accept",
      activeWin,
      { recognition: null, acoustic: null },
    ),
    entry(
      "heldout-wake-window-polite",
      "Could you schedule a meeting for Friday",
      "accept",
      idleWin,
      { recognition: null, acoustic: null },
    ),
    entry(
      "heldout-wake-window-polite",
      "Can you compare these two files",
      "accept",
      activeWin,
      { recognition: null, acoustic: null },
    ),
    entry(
      "heldout-wake-window-polite",
      "Would you dim the screen",
      "accept",
      idleWin,
      { recognition: null, acoustic: null },
    ),
    entry(
      "heldout-wake-window-polite",
      "Can you calculate 15 percent of 80",
      "accept",
      activeWin,
      { recognition: null, acoustic: null },
    ),
    entry(
      "heldout-wake-window-polite",
      "Could you highlight the first row",
      "accept",
      idleWin,
      { recognition: null, acoustic: null },
    ),
    entry(
      "heldout-wake-window-polite",
      "Can you reopen that tab",
      "accept",
      activeWin,
      { recognition: null, acoustic: null },
    ),
    entry(
      "heldout-wake-window-other",
      "Did you read that book mom gave you",
      "reject",
      activeWin,
      { recognition: null, acoustic: null },
    ),
    entry(
      "heldout-wake-window-other",
      "Can you bring me the charger",
      "confirm",
      idleWin,
      { recognition: null, acoustic: null },
    ),
    entry(
      "heldout-wake-window-other",
      "Could you take the dog out",
      "confirm",
      activeWin,
      { recognition: null, acoustic: null },
    ),
    entry(
      "heldout-wake-window-other",
      "Can you turn the oven off",
      "confirm",
      idleWin,
      { recognition: null, acoustic: null },
    ),
    entry(
      "heldout-wake-window-other",
      "Can you pick up the kids",
      "confirm",
      activeWin,
      { recognition: null, acoustic: null },
    ),
  ];
}

function runEvaluation({ simulatedHours = 2.0, heldOutHours = 1.0 } = {}) {
  const cases = buildSyntheticCorpus();
  const devReport = evaluateCorpus(cases, { simulatedHours });
  const heldOutReport = evaluateCorpus(buildHeldOutCorpus(), {
    simulatedHours: heldOutHours,
  });
  return { ...devReport, heldOut: heldOutReport };
}

function formatTable(report) {
  const fmt = (label, b) =>
    [
      label.padEnd(10),
      String(b.total).padStart(5),
      String(b.falseActions).padStart(5),
      String(b.falseActionsPerHour.toFixed(2)).padStart(7),
      String(b.missedCommands).padStart(6),
      String(b.missedClarifications).padStart(6),
      String(b.downgradedCommands).padStart(5),
      String(b.excessConfirmations).padStart(6),
      String(b.precision.toFixed(3)).padStart(6),
      String(b.recall.toFixed(3)).padStart(6),
    ].join("  ");

  const lines = [
    `TB-09 Offline Directed-Speech Evaluation (${report.totalCases} synthetic dev cases, ${report.assumedHoursDenominator.toFixed(1)} assumed-hour denominator; elapsedAudioHours=null)`,
    "NOTE: Synthetic transcript/metadata simulation only; does NOT establish real microphone performance.",
    "",
    "System      Total    FA    FA/hr  Missed  MissCl  DownG  ExCnf   Prec    Rec",
    "----------  -----  ----  -------  ------  ------  -----  -----  -----  -----",
    fmt("baseline", report.baseline.overall),
    fmt("candidate", report.candidate.overall),
    "",
    "Per-group false actions (baseline -> candidate):",
  ];
  for (const group of Object.keys(report.baseline.groups)) {
    const b = report.baseline.groups[group];
    const c = report.candidate.groups[group];
    lines.push(
      `  ${group.padEnd(28)} total=${String(b.total).padStart(2)}  FA: ${b.falseActions} -> ${c.falseActions}  Missed: ${b.missedCommands} -> ${c.missedCommands}  MissCl: ${b.missedClarifications} -> ${c.missedClarifications}  ExCnf: ${b.excessConfirmations} -> ${c.excessConfirmations}`,
    );
  }
  lines.push("", `Disagreements: ${report.disagreements.length}`);
  if (report.heldOut) {
    lines.push(
      "",
      `Held-out split (${report.heldOut.totalCases} synthetic cases, ${report.heldOut.assumedHoursDenominator.toFixed(1)} assumed-hour denominator):`,
      fmt("baseline", report.heldOut.baseline.overall),
      fmt("candidate", report.heldOut.candidate.overall),
    );
    if (report.heldOut.wakeWindow) {
      lines.push(
        "",
        `Held-out wake window only (${report.heldOut.wakeWindow.totalCases} cases):`,
        fmt("baseline", report.heldOut.wakeWindow.baseline),
        fmt("candidate", report.heldOut.wakeWindow.candidate),
      );
    }
  }
  return lines.join("\n");
}

if (require.main === module) {
  const report = runEvaluation();
  if (process.argv.includes("--json"))
    console.log(JSON.stringify(report, null, 2));
  else console.log(formatTable(report));
}

module.exports = { buildSyntheticCorpus, buildHeldOutCorpus, runEvaluation };
