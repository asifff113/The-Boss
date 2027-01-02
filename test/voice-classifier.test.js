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
  assert.equal(parsed.assumedHoursDenominator, 2);
  assert.equal(parsed.elapsedAudioHours, null);
  assert.ok(parsed.baseline.overall.falseActions > 0);
  assert.equal(parsed.candidate.overall.falseActions, 0);
});

test("TB-09 regressions: strong negative audio and wake-window side talk rejected in both active work and 301s idle", () => {
  const { evaluateCorpus } = require("../app/voice-classifier");
  const { buildHeldOutCorpus } = require("../scripts/eval-voice-classifier");
  const idle301 = {
    now: now + 301_000,
    armedUntil: 0,
    wakeEnabled: true,
    wakeUntil: 0,
    wakeFree: true,
    active: false,
    lastAt: now,
    question: null,
    confirm: null,
    session: {
      acceptedCount: 2,
      lastAcceptedAt: now - 1000,
      lastCompletedAt: now,
      lastRejectedAt: undefined,
      sideTalkCount: 0,
      lastCommand: "Scroll down",
    },
  };
  const states = { activeWork, idle301 };
  const badAudio = {
    recognition: { confidence: 0.03, noSpeechProb: 0.98 },
    acoustic: { backgroundMedia: true },
  };

  for (const [name, st] of Object.entries(states)) {
    const windowState = { ...st, wakeUntil: st.now + 7000 };

    // 1. Background media / low confidence / high noSpeechProb on both wake paths.
    for (const wakeText of [
      "Hey TB, open Calculator",
      "Hey TV, open Calculator",
    ]) {
      const res = classifyDirectedSpeech({
        text: wakeText,
        state: st,
        hooks,
        ...badAudio,
      });
      assert.equal(res.accept, false, `${name} bad audio: ${wakeText}`);
      assert.notEqual(res.wake, true, `${name} bad audio wake: ${wakeText}`);
    }
    assert.equal(
      classifyDirectedSpeech({
        text: "Scroll down",
        state: windowState,
        hooks,
        ...badAudio,
      }).accept,
      false,
      `${name}: wake window bad audio`,
    );

    // Individual negative signals also reject on both wake paths.
    for (const meta of [
      { recognition: { confidence: 0.03, noSpeechProb: 0.2 } },
      { recognition: { confidence: 0.9, noSpeechProb: 0.98 } },
      { acoustic: { backgroundMedia: true } },
    ]) {
      assert.equal(
        classifyDirectedSpeech({
          text: "Hey TB, open Calculator",
          state: st,
          hooks,
          ...meta,
        }).accept,
        false,
        `${name} single negative inline`,
      );
      assert.equal(
        classifyDirectedSpeech({
          text: "Scroll down",
          state: windowState,
          hooks,
          ...meta,
        }).accept,
        false,
        `${name} single negative window`,
      );
    }

    // 2. Room side talk inside wake window without metadata.
    for (const sideTalk of [
      "Can you pass me the charger",
      "Could you hand me my phone",
      "Hey John, open Calculator",
      "No, the meeting is at four",
    ]) {
      const res = classifyDirectedSpeech({
        text: sideTalk,
        state: windowState,
        hooks,
        recognition: null,
        acoustic: null,
      });
      assert.equal(res.accept, false, `${name} window side talk: ${sideTalk}`);
    }

    // 3. Noise / filler after removing wake prefix.
    for (const noiseWake of [
      "Hey TB [noise]",
      "Hey TV um",
      "Hey TB, (cough)",
      "Hey TV, [noise] [cough]",
      "Hey TB, uh...",
    ]) {
      const res = classifyDirectedSpeech({
        text: noiseWake,
        state: st,
        hooks,
      });
      assert.equal(res.accept, false, `${name} wake noise: ${noiseWake}`);
      assert.notEqual(res.wake, true, `${name} wake noise flag: ${noiseWake}`);
    }

    // 4. TV conversation without command.
    assert.equal(
      classifyDirectedSpeech({
        text: "Hey TV show was great last night",
        state: st,
        hooks,
      }).accept,
      false,
      `${name}: TV conversation`,
    );

    // 5. Positive controls: clean wake (both spellings), wake-window commands, clicks.
    for (const good of [
      "Hey TB, open Calculator",
      "Hey TV, open Calculator",
      "Hey TV, open TV settings",
    ]) {
      const res = classifyDirectedSpeech({
        text: good,
        state: st,
        hooks,
        recognition: { confidence: 0.92, noSpeechProb: 0.04 },
        acoustic: { snrDb: 20, speechRatio: 0.85, speakerMatch: 0.9 },
      });
      assert.equal(res.accept, true, `${name} positive: ${good}`);
      assert.equal(res.method, "wake");
    }
    for (const winGood of [
      "Scroll down",
      "Can you open Calculator",
      "Write an email about lunch tomorrow",
      "Stop",
      "Can you email Priya the report",
      "Could you schedule a meeting for Friday",
      "Can you compare these two files",
      "Would you dim the screen",
      "Can you calculate 15 percent of 80",
      "Could you highlight the first row",
      "Can you reopen that tab",
    ]) {
      const res = classifyDirectedSpeech({
        text: winGood,
        state: windowState,
        hooks,
        recognition: null,
        acoustic: null,
      });
      assert.equal(res.accept, true, `${name} window positive: ${winGood}`);
      assert.equal(res.method, "wake", `${name} window method: ${winGood}`);
    }
    // R2 follow-up: interpersonal/household talk in the wake window must never auto-execute.
    assert.equal(
      classifyDirectedSpeech({
        text: "Did you read that book mom gave you",
        state: windowState,
        hooks,
        recognition: null,
        acoustic: null,
      }).accept,
      false,
      `${name}: Did you read that book mom gave you`,
    );
    for (const household of [
      "Can you bring me the charger",
      "Could you take the dog out",
      "Can you turn the oven off",
      "Can you pick up the kids",
    ]) {
      const res = classifyDirectedSpeech({
        text: household,
        state: windowState,
        hooks,
        recognition: null,
        acoustic: null,
      });
      assert.equal(
        res.accept,
        false,
        `${name} household must not run: ${household}`,
      );
    }
    const clicked = classifyDirectedSpeech({
      text: "Open Calculator",
      state: { ...st, armedUntil: st.now + 10000 },
      hooks,
    });
    assert.equal(clicked.accept, true, `${name}: clicked mic`);
    assert.equal(clicked.method, "explicit");
  }

  // Invalid simulatedHours denominators must throw.
  for (const badHours of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.throws(
      () => evaluateCorpus([], { simulatedHours: badHours }),
      RangeError,
      `bad simulatedHours=${badHours}`,
    );
  }

  // Missed clarifications are tracked explicitly (confirm -> reject).
  const clarifReport = evaluateCorpus(
    [
      {
        id: "miss-clarif-1",
        group: "clarification",
        text: "The TV is on",
        expected: "confirm",
        state: established,
        hooks,
      },
    ],
    { simulatedHours: 1 },
  );
  assert.equal(clarifReport.candidate.overall.missedClarifications, 1);
  assert.equal(clarifReport.candidate.overall.missedClarificationRate, 1);

  // Held-out corpus evaluates independently and honestly with zero false actions,
  // including separate wake-window missed-command and false-action reporting.
  const heldOut = buildHeldOutCorpus();
  assert.ok(heldOut.length >= 20);
  const heldOutReport = evaluateCorpus(heldOut, { simulatedHours: 1 });
  assert.equal(heldOutReport.candidate.overall.falseActions, 0);
  assert.equal(heldOutReport.candidate.overall.missedCommands, 0);
  assert.ok(heldOutReport.wakeWindow.totalCases > 0);
  assert.equal(heldOutReport.wakeWindow.candidate.falseActions, 0);
  assert.equal(heldOutReport.wakeWindow.candidate.missedCommands, 0);
  assert.equal(heldOutReport.assumedHoursDenominator, 1);
  assert.equal(heldOutReport.elapsedAudioHours, null);
});

test("independent mock routing boundary proves rejected speech causes zero jobs, planner calls, writes, and interruptions", () => {
  const { buildHeldOutCorpus } = require("../scripts/eval-voice-classifier");
  const createIndependentRouter = () => {
    const jobQueue = [];
    const plannerCalls = [];
    const checkpointWrites = [];
    const confirmations = [];
    let interrupted = false;
    const activeTask = {
      id: "task-1",
      interrupt(reason) {
        interrupted = true;
        return reason;
      },
    };
    return {
      route(verdict, utterance) {
        if (verdict.accept) {
          jobQueue.push(verdict.text);
          plannerCalls.push({ text: verdict.text, method: verdict.method });
          checkpointWrites.push({ event: "queued", text: verdict.text });
          if (/^stop$/i.test(verdict.text) || /\bstop\b/i.test(verdict.text)) {
            activeTask.interrupt(utterance);
          }
          return "accepted";
        }
        if (verdict.confirm) {
          confirmations.push(verdict.prompt);
          return "confirmed-prompt";
        }
        return "dropped";
      },
      snapshot: () => ({
        jobs: jobQueue.length,
        plannerCalls: plannerCalls.length,
        writes: checkpointWrites.length,
        confirmations: confirmations.length,
        interrupted,
      }),
    };
  };

  // All rejected held-out cases produce zero side effects.
  const rejectRouter = createIndependentRouter();
  for (const item of buildHeldOutCorpus().filter(
    (c) => c.expected === "reject",
  )) {
    const res = classifyDirectedSpeech({
      text: item.text,
      state: item.state,
      hooks: item.hooks,
      recognition: item.recognition,
      acoustic: item.acoustic,
    });
    assert.equal(rejectRouter.route(res, item.text), "dropped", item.text);
  }
  assert.deepEqual(rejectRouter.snapshot(), {
    jobs: 0,
    plannerCalls: 0,
    writes: 0,
    confirmations: 0,
    interrupted: false,
  });

  // Positive control: accepted command hits job queue, planner, and checkpoint store.
  const acceptRouter = createIndependentRouter();
  const ok = classifyDirectedSpeech({
    text: "Hey TB, open Calculator",
    state: activeWork,
    hooks,
  });
  assert.equal(acceptRouter.route(ok, "Hey TB, open Calculator"), "accepted");
  assert.deepEqual(acceptRouter.snapshot(), {
    jobs: 1,
    plannerCalls: 1,
    writes: 1,
    confirmations: 0,
    interrupted: false,
  });

  // Confirm control: ambiguous command hits ONLY confirmUi.
  const confirmRouter = createIndependentRouter();
  const ambig = classifyDirectedSpeech({
    text: "Open Calculator",
    state: activeWork,
    hooks,
  });
  assert.equal(
    confirmRouter.route(ambig, "Open Calculator"),
    "confirmed-prompt",
  );
  assert.deepEqual(confirmRouter.snapshot(), {
    jobs: 0,
    plannerCalls: 0,
    writes: 0,
    confirmations: 1,
    interrupted: false,
  });
});
