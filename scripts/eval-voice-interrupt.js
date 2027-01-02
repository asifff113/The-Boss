// TB-11 synthetic echo simulation harness.
// Generates deterministic 16 kHz PCM16 mono frames (320 samples / 640 bytes
// per 20 ms block) for TB playback, loudspeaker echo, headphone bleed, and
// double-talk user speech. No live microphone, speakers, or external services.
//
// Run from repo root with Node 24:
//   node scripts/eval-voice-interrupt.js
const {
  InterruptionController,
  classifyStopIntent,
  computeEchoCorrelation,
} = require("../app/voice-interrupt");

const RATE = 16000;
const SAMPLES = RATE / 50; // 320 samples = 20 ms = 640 bytes PCM16

function synthSpeech(length, baseFreq, modFreq, amp, phase = 0) {
  const out = new Int16Array(length);
  for (let i = 0; i < length; i += 1) {
    const t = i / RATE + phase;
    const carrier =
      0.55 * Math.sin(2 * Math.PI * baseFreq * t) +
      0.3 * Math.sin(2 * Math.PI * (baseFreq * 2.13) * t) +
      0.15 * Math.sin(2 * Math.PI * (baseFreq * 3.41) * t);
    const envelope = 0.65 + 0.35 * Math.sin(2 * Math.PI * modFreq * t);
    const sample = Math.max(
      -32767,
      Math.min(32767, Math.round(amp * carrier * envelope)),
    );
    out[i] = sample;
  }
  return out;
}

function mixDelayed(ref, delaySamples, gain, user = null) {
  const out = new Int16Array(ref.length);
  for (let i = 0; i < ref.length; i += 1) {
    const echoed = i >= delaySamples ? ref[i - delaySamples] * gain : 0;
    const spoken = user ? user[i] : 0;
    out[i] = Math.max(-32767, Math.min(32767, Math.round(echoed + spoken)));
  }
  return out;
}

function toBuffer(int16) {
  return Buffer.from(int16.buffer, int16.byteOffset, int16.byteLength);
}

function simulate() {
  const ref = synthSpeech(SAMPLES, 190, 4.2, 7000, 0);
  const user = synthSpeech(SAMPLES, 310, 6.7, 5200, 0.013);
  const delays = [0, 20, 40];
  const gains = [0.3, 0.6, 0.9];

  const echoCases = [];
  let falseEchoActions = 0;
  let falseInterruptions = 0;

  for (const audioMode of ["headphones", "loudspeakers"]) {
    for (const delay of delays) {
      for (const gain of gains) {
        const mic = mixDelayed(ref, delay, gain, null);
        const ctrl = new InterruptionController({ audioMode });
        ctrl.startPlayback({
          responseId: "sim-echo",
          text: "Your monthly budget spreadsheet is ready to review.",
          durationMs: 4000,
        });
        const frame1 = ctrl.onAudioFrame({
          micPcm16: toBuffer(mic),
          refPcm16: toBuffer(ref),
          atMs: 100,
        });
        const frame2 = ctrl.onAudioFrame({
          micPcm16: toBuffer(mic),
          refPcm16: toBuffer(ref),
          atMs: 120,
        });
        const triggered =
          frame1.action === "duck_playback" ||
          frame2.action === "duck_playback";
        if (triggered) falseInterruptions += 1;
        if (frame1.triggeredAction || frame2.triggeredAction) {
          falseEchoActions += 1;
        }
        echoCases.push({
          audioMode,
          delay,
          gain,
          correlation: frame1.analysis.correlation,
          residualRatio: frame1.analysis.residualRatio,
          isEcho: frame1.analysis.isEcho,
          ducked: triggered,
        });
      }
    }
  }

  // Transcript echo replay
  const ctrlReplay = new InterruptionController({ audioMode: "loudspeakers" });
  ctrlReplay.setTasks({
    activeTask: { id: "t1", name: "Budget report", state: "running" },
    unrelatedTasks: [{ id: "t2", name: "Inbox check", state: "queued" }],
  });
  ctrlReplay.startPlayback({
    responseId: "sim-replay",
    text: "Your monthly budget spreadsheet is ready to review in Chrome.",
    durationMs: 4000,
  });
  const replayResult = ctrlReplay.onTranscript({
    text: "Your monthly budget spreadsheet is ready to review",
    atMs: 500,
  });

  // Double-talk user correction detection across headphones & loudspeakers
  const doubleTalk = {};
  for (const audioMode of ["headphones", "loudspeakers"]) {
    const gain = audioMode === "headphones" ? 0.1 : 0.6;
    const mic = mixDelayed(ref, 20, gain, user);
    const analysis = computeEchoCorrelation(toBuffer(mic), toBuffer(ref), {
      audioMode,
    });
    const ctrl = new InterruptionController({ audioMode });
    ctrl.setTasks({
      activeTask: { id: "t1", name: "Budget report", state: "running" },
      unrelatedTasks: [{ id: "t2", name: "Inbox check", state: "queued" }],
    });
    ctrl.startPlayback({
      responseId: `sim-dt-${audioMode}`,
      text: "Your monthly budget spreadsheet is ready to review.",
      durationMs: 4000,
    });
    ctrl.onAudioFrame({
      micPcm16: toBuffer(mic),
      refPcm16: toBuffer(ref),
      atMs: 200,
    });
    ctrl.onAudioFrame({
      micPcm16: toBuffer(mic),
      refPcm16: toBuffer(ref),
      atMs: 220,
    });
    const correction = ctrl.onTranscript({
      text: "Actually compare January instead",
      atMs: 350,
    });
    doubleTalk[audioMode] = {
      bargeIn: analysis.bargeIn,
      correlation: analysis.correlation,
      residualRatio: analysis.residualRatio,
      ducked: ctrl.history.some((h) => h.event === "duck_playback"),
      correctionAction: correction.action,
      unrelatedUnchanged:
        ctrl.unrelatedTasks[0].state === "queued" &&
        correction.unrelatedTasksUnchanged === true,
    };
  }

  // Stop command distinctions
  const stopChecks = {
    stopTalking: classifyStopIntent("stop talking").kind,
    pauseTask: classifyStopIntent("pause task").kind,
    stopListening: classifyStopIntent("stop listening").kind,
    incidental: classifyStopIntent("he told me to stop talking").kind,
  };

  return {
    echoTotal: echoCases.length,
    falseInterruptions,
    falseEchoActions,
    replayEchoIgnored: replayResult.action === "ignore_echo",
    doubleTalk,
    stopChecks,
    sampleEcho: echoCases.filter((c) => c.delay === 20 && c.gain === 0.6),
  };
}

if (require.main === module) {
  console.log(JSON.stringify(simulate(), null, 2));
}

module.exports = { mixDelayed, simulate, synthSpeech, toBuffer };
