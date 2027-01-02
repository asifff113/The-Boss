const test = require("node:test");
const assert = require("node:assert/strict");
const {
  InterruptionController,
  classifyStopIntent,
  computeEchoCorrelation,
  isFalseInterruptionTranscript,
  isPlaybackTranscriptEcho,
} = require("../app/voice-interrupt");
const { VoiceSession } = require("../app/voice-session");
const {
  mixDelayed,
  simulate,
  synthSpeech,
  toBuffer,
} = require("../scripts/eval-voice-interrupt");

const RATE = 16000;
const SAMPLES = RATE / 50; // 320 samples = 640 bytes PCM16

test("classifyStopIntent strictly distinguishes the three stop commands and rejects incidental mentions", () => {
  assert.equal(classifyStopIntent("Stop talking").kind, "stop_talking");
  assert.equal(classifyStopIntent("Hey TB, be quiet.").kind, "stop_talking");
  assert.equal(
    classifyStopIntent("Hey TV, stop speaking").kind,
    "stop_talking",
  );

  assert.equal(classifyStopIntent("pause task").kind, "pause_task");
  assert.equal(classifyStopIntent("pause research").kind, "pause_task");
  assert.equal(classifyStopIntent("hold on").kind, "pause_task");

  assert.equal(classifyStopIntent("stop listening").kind, "stop_listening");
  assert.equal(classifyStopIntent("turn off the mic").kind, "stop_listening");
  assert.equal(classifyStopIntent("mic off").kind, "stop_listening");

  // Incidental mentions must never trigger stop commands.
  for (const phrase of [
    "he told me to stop talking",
    "she asked to pause the task later",
    "why did it stop listening yesterday",
    "open chrome and pause task",
    "explain what quiet mode does",
  ]) {
    assert.equal(classifyStopIntent(phrase).kind, null, phrase);
  }
});

test("echo correlation and transcript echo block pure TB playback echo in both modes", () => {
  const ref = synthSpeech(SAMPLES, 190, 4.2, 7000, 0);
  const user = synthSpeech(SAMPLES, 310, 6.7, 5200, 0.013);

  for (const audioMode of ["headphones", "loudspeakers"]) {
    const pureEcho = mixDelayed(ref, 20, 0.6, null);
    const echoAnalysis = computeEchoCorrelation(
      toBuffer(pureEcho),
      toBuffer(ref),
      { audioMode },
    );
    assert.equal(echoAnalysis.isEcho, true, `${audioMode} pure echo`);
    assert.equal(echoAnalysis.bargeIn, false, `${audioMode} no barge-in`);

    const doubleTalk = mixDelayed(
      ref,
      20,
      audioMode === "headphones" ? 0.1 : 0.6,
      user,
    );
    const dtAnalysis = computeEchoCorrelation(
      toBuffer(doubleTalk),
      toBuffer(ref),
      { audioMode },
    );
    assert.equal(
      dtAnalysis.isEcho,
      false,
      `${audioMode} double-talk not pure echo`,
    );
    assert.equal(
      dtAnalysis.bargeIn,
      true,
      `${audioMode} double-talk triggers barge-in`,
    );
  }

  assert.equal(
    isPlaybackTranscriptEcho(
      "Your monthly budget spreadsheet is ready",
      "Your monthly budget spreadsheet is ready to review.",
    ).isEcho,
    true,
  );
  assert.equal(
    isPlaybackTranscriptEcho(
      "Actually switch to January instead",
      "Your monthly budget spreadsheet is ready to review.",
    ).isEcho,
    false,
  );
  assert.equal(
    isPlaybackTranscriptEcho(
      "stop talking",
      "I will stop talking once you confirm.",
    ).isEcho,
    false,
  );
});

test("InterruptionController handles stop commands, user corrections, false interruptions, and physical Stop", () => {
  const ref = synthSpeech(SAMPLES, 190, 4.2, 7000, 0);
  const user = synthSpeech(SAMPLES, 310, 6.7, 5200, 0.013);
  const doubleTalk = toBuffer(mixDelayed(ref, 20, 0.6, user));
  const refBuf = toBuffer(ref);

  // 1. "stop talking" halts playback only; task and mic stay active.
  const c1 = new InterruptionController({ audioMode: "loudspeakers" });
  c1.setTasks({
    activeTask: { id: "a", name: "Report", state: "running" },
    unrelatedTasks: [{ id: "b", name: "Email", state: "queued" }],
  });
  c1.startPlayback({
    responseId: "r1",
    text: "Reading report...",
    durationMs: 5000,
  });
  const r1 = c1.onTranscript({ text: "stop talking", atMs: 100 });
  assert.equal(r1.action, "stop_talking");
  assert.equal(c1.playback.active, false);
  assert.equal(c1.micOpen, true);
  assert.equal(c1.activeTask.state, "running");
  assert.equal(c1.unrelatedTasks[0].state, "queued");

  // 2. "pause task" pauses active task & halts playback; mic stays open, unrelated untouched.
  const c2 = new InterruptionController({ audioMode: "loudspeakers" });
  c2.setTasks({
    activeTask: { id: "a", name: "Report", state: "running" },
    unrelatedTasks: [{ id: "b", name: "Email", state: "queued" }],
  });
  c2.startPlayback({
    responseId: "r2",
    text: "Reading report...",
    durationMs: 5000,
  });
  const r2 = c2.onTranscript({ text: "pause task", atMs: 200 });
  assert.equal(r2.action, "pause_task");
  assert.equal(c2.activeTask.state, "paused");
  assert.equal(c2.playback.active, false);
  assert.equal(c2.micOpen, true);
  assert.equal(c2.unrelatedTasks[0].state, "queued");

  // 3. "stop listening" closes mic only; tasks remain untouched.
  const c3 = new InterruptionController({ audioMode: "headphones" });
  c3.setTasks({
    activeTask: { id: "a", name: "Report", state: "running" },
    unrelatedTasks: [{ id: "b", name: "Email", state: "queued" }],
  });
  c3.startPlayback({
    responseId: "r3",
    text: "Reading report...",
    durationMs: 5000,
  });
  const r3 = c3.onTranscript({ text: "stop listening", atMs: 300 });
  assert.equal(r3.action, "stop_listening");
  assert.equal(c3.micOpen, false);
  assert.equal(c3.activeTask.state, "running");
  assert.equal(c3.unrelatedTasks[0].state, "queued");

  // 4. False interruption restores playback within restore window, discards when stale.
  const c4 = new InterruptionController({
    audioMode: "loudspeakers",
    maxRestoreDelayMs: 2500,
  });
  c4.startPlayback({
    responseId: "r4",
    text: "Long answer.",
    durationMs: 5000,
  });
  assert.equal(
    c4.onAudioFrame({ micPcm16: doubleTalk, refPcm16: refBuf, atMs: 1000 })
      .action,
    "barge_in_pending",
  );
  assert.equal(
    c4.onAudioFrame({ micPcm16: doubleTalk, refPcm16: refBuf, atMs: 1020 })
      .action,
    "duck_playback",
  );
  assert.equal(isFalseInterruptionTranscript("um"), true);
  const restored = c4.onTranscript({ text: "um", atMs: 1500 });
  assert.equal(restored.action, "restore_playback");
  assert.equal(restored.restored, true);
  assert.equal(c4.state, "speaking");

  // Duck again and let restore window expire -> discard stale playback.
  c4.onAudioFrame({ micPcm16: doubleTalk, refPcm16: refBuf, atMs: 2000 });
  c4.onAudioFrame({ micPcm16: doubleTalk, refPcm16: refBuf, atMs: 2020 });
  const discarded = c4.onFalseInterruptionTimeout({ atMs: 6000 });
  assert.equal(discarded.action, "discard_stale_playback");
  assert.equal(discarded.restored, false);
  assert.equal(c4.state, "idle");

  // 5. Physical Stop is always immediate from every state.
  const c5 = new InterruptionController({ audioMode: "loudspeakers" });
  c5.setTasks({
    activeTask: { id: "a", name: "Report", state: "running" },
    unrelatedTasks: [{ id: "b", name: "Email", state: "queued" }],
  });
  c5.startPlayback({ responseId: "r5", text: "Speaking...", durationMs: 5000 });
  const stopped = c5.physicalStop({ atMs: 250 });
  assert.equal(stopped.action, "physical_stop");
  assert.equal(stopped.immediate, true);
  assert.equal(c5.state, "stopped");
  assert.equal(c5.activeTask.state, "stopped");
  assert.equal(c5.unrelatedTasks[0].state, "queued");
});

test("VoiceSession default suppresses playback; echoAware filters echo and allows double-talk barge-in", async () => {
  const ref = synthSpeech(SAMPLES, 190, 4.2, 7000, 0);
  const user = synthSpeech(SAMPLES, 310, 6.7, 5200, 0.013);
  const refBuf = toBuffer(ref);
  const pureEchoBuf = toBuffer(mixDelayed(ref, 20, 0.6, null));
  const doubleTalkBuf = toBuffer(mixDelayed(ref, 20, 0.6, user));
  const quiet = Buffer.alloc(refBuf.byteLength);
  const settle = () => new Promise((r) => setImmediate(r));

  // Default (echoAware: false): drops all frames during suppress(true).
  const defaultHeard = [];
  const defaultSession = new VoiceSession({
    transcribe: async () => "Should not arrive",
    onUtterance: (u) => defaultHeard.push(u),
    rate: RATE,
  });
  const dId = defaultSession.start(1);
  defaultSession.suppress(true);
  for (let i = 0; i < 30; i += 1) defaultSession.audio(dId, doubleTalkBuf);
  for (let i = 0; i < 90; i += 1) defaultSession.audio(dId, quiet);
  await settle();
  await settle();
  assert.deepEqual(defaultHeard, []);

  // Opt-in echoAware: true: drops pure echo, passes double-talk barge-in.
  const echoHeard = [];
  let bargeIns = 0;
  const echoSession = new VoiceSession({
    transcribe: async () => "Actually check February",
    onUtterance: (u) => echoHeard.push(u),
    rate: RATE,
    echoAware: true,
    echoOptions: { audioMode: "loudspeakers" },
    onBargeIn: () => {
      bargeIns += 1;
    },
  });
  const eId = echoSession.start(1);
  echoSession.setPlaybackReference(refBuf);
  echoSession.suppress(true);

  // Pure echo must never trigger barge-in or utterance.
  for (let i = 0; i < 30; i += 1) echoSession.audio(eId, pureEchoBuf);
  await settle();
  assert.equal(bargeIns, 0);
  assert.deepEqual(echoHeard, []);

  // Double-talk frames pass through echo gate and notify onBargeIn.
  for (let i = 0; i < 30; i += 1) echoSession.audio(eId, doubleTalkBuf);
  echoSession.suppress(false);
  for (let i = 0; i < 90; i += 1) echoSession.audio(eId, quiet);
  await settle();
  await settle();
  assert.ok(bargeIns > 0, "expected onBargeIn during double-talk");
  assert.deepEqual(
    echoHeard.map((u) => u.text),
    ["Actually check February"],
  );
});

test("echo simulator passes zero false echo actions across both modes", () => {
  const report = simulate();
  assert.equal(report.echoTotal, 18);
  assert.equal(report.falseInterruptions, 0);
  assert.equal(report.falseEchoActions, 0);
  assert.equal(report.replayEchoIgnored, true);
  assert.equal(report.doubleTalk.headphones.bargeIn, true);
  assert.equal(report.doubleTalk.headphones.unrelatedUnchanged, true);
  assert.equal(report.doubleTalk.loudspeakers.bargeIn, true);
  assert.equal(report.doubleTalk.loudspeakers.unrelatedUnchanged, true);
  assert.deepEqual(report.stopChecks, {
    stopTalking: "stop_talking",
    pauseTask: "pause_task",
    stopListening: "stop_listening",
    incidental: null,
  });
});
