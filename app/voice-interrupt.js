// TB-11: Prototype echo-aware interruption and stop-command state machine.
// Pure, zero-dependency module distinguishing:
//   - "stop_talking"   -> stop TB playback only (keep mic & task intact)
//   - "pause_task"     -> pause active task & stop playback (keep mic open)
//   - "stop_listening" -> close mic only (keep active & unrelated tasks intact)
//   - physical Stop    -> immediate stop regardless of echo filter or state
//
// Nothing in app/main.js wires this module yet; VoiceSession defaults to
// echoAware: false so existing playback suppression remains unchanged.

const STOP_TALKING_PHRASES = new Set([
  "stop talking",
  "stop speaking",
  "be quiet",
  "quiet",
  "mute",
  "shh",
  "that's enough",
  "okay enough",
]);

const PAUSE_TASK_PHRASES = new Set([
  "pause task",
  "pause this",
  "pause the task",
  "pause research",
  "pause that",
  "hold on",
]);

const STOP_LISTENING_PHRASES = new Set([
  "stop listening",
  "turn off mic",
  "turn off the mic",
  "mic off",
  "close the mic",
  "close mic",
]);

const FALSE_INTERRUPTION_FILLERS = new Set([
  "uh",
  "um",
  "hmm",
  "hm",
  "mm",
  "uh-huh",
  "uh huh",
  "mhm",
  "yeah",
  "ok",
  "okay",
  "right",
]);

const AUDIO_PROFILES = {
  headphones: {
    echoCorrThreshold: 0.78,
    speechRmsThreshold: 350,
    doubleTalkResidualThreshold: 0.35,
    minResidualRms: 220,
    maxEchoGainRatio: Infinity,
    bargeInFramesRequired: 1,
  },
  loudspeakers: {
    echoCorrThreshold: 0.62,
    speechRmsThreshold: 600,
    doubleTalkResidualThreshold: 0.45,
    minResidualRms: 350,
    maxEchoGainRatio: 1.15,
    bargeInFramesRequired: 2,
  },
};

function normalizeTranscript(text) {
  if (typeof text !== "string") return "";
  return text
    .toLowerCase()
    .replaceAll("\u2019", "'")
    .replace(/[.!?,;:]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function stripLeadingWake(normalized) {
  return normalized
    .replace(/^(?:hey\s+t\.?\s*[bv]\.?|t\.?\s*[bv]\.?)\s+/i, "")
    .trim();
}

function classifyStopIntent(text) {
  const normalized = stripLeadingWake(normalizeTranscript(text));
  if (!normalized) return { kind: null, normalized: "" };
  if (STOP_TALKING_PHRASES.has(normalized)) {
    return { kind: "stop_talking", normalized };
  }
  if (PAUSE_TASK_PHRASES.has(normalized)) {
    return { kind: "pause_task", normalized };
  }
  if (STOP_LISTENING_PHRASES.has(normalized)) {
    return { kind: "stop_listening", normalized };
  }
  return { kind: null, normalized };
}

function toInt16View(input) {
  if (!input) return new Int16Array(0);
  if (input instanceof Int16Array) return input;
  const view =
    input instanceof ArrayBuffer
      ? new Uint8Array(input)
      : new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  const count = Math.floor(view.byteLength / 2);
  const out = new Int16Array(count);
  for (let i = 0; i < count; i += 1) {
    const lo = view[i * 2];
    const hi = view[i * 2 + 1];
    let val = lo | (hi << 8);
    if (val >= 0x8000) val -= 0x10000;
    out[i] = val;
  }
  return out;
}

function rmsOf(samples) {
  if (!samples.length) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i += 1) {
    sum += samples[i] * samples[i];
  }
  return Math.sqrt(sum / samples.length);
}

function computeEchoCorrelation(micPcm16, refPcm16, options = {}) {
  const audioMode =
    options.audioMode === "headphones" ? "headphones" : "loudspeakers";
  const profile = AUDIO_PROFILES[audioMode];
  const echoCorrThreshold =
    options.echoCorrThreshold ?? profile.echoCorrThreshold;
  const speechRmsThreshold =
    options.speechRmsThreshold ?? profile.speechRmsThreshold;
  const doubleTalkResidualThreshold =
    options.doubleTalkResidualThreshold ?? profile.doubleTalkResidualThreshold;
  const minResidualRms = options.minResidualRms ?? profile.minResidualRms;
  const maxEchoGainRatio = options.maxEchoGainRatio ?? profile.maxEchoGainRatio;

  const mic = toInt16View(micPcm16);
  const ref = toInt16View(refPcm16);
  const micRms = rmsOf(mic);
  const refRms = rmsOf(ref);

  if (mic.length === 0) {
    return {
      isEcho: false,
      bargeIn: false,
      correlation: 0,
      residualRatio: 0,
      micRms: 0,
      refRms,
      bestLag: 0,
      audioMode,
    };
  }

  if (ref.length === 0 || refRms < 1) {
    const bargeIn = micRms >= speechRmsThreshold;
    return {
      isEcho: false,
      bargeIn,
      correlation: 0,
      residualRatio: 1,
      micRms,
      refRms,
      bestLag: 0,
      audioMode,
    };
  }

  const len = Math.min(mic.length, ref.length);
  const maxLag = Math.min(options.maxLagSamples ?? 160, Math.floor(len / 2));
  const step = Math.max(1, options.lagStep ?? 2);

  let bestCorr = 0;
  let bestLag = 0;
  let bestResidualRatio = 1;
  let bestResidualRms = micRms;

  for (let lag = 0; lag <= maxLag; lag += step) {
    const count = len - lag;
    if (count < 16) break;
    let dot = 0;
    let micEnergy = 0;
    let refEnergy = 0;
    for (let i = 0; i < count; i += 1) {
      const m = mic[i + lag];
      const r = ref[i];
      dot += m * r;
      micEnergy += m * m;
      refEnergy += r * r;
    }
    const denom = Math.sqrt(Math.max(micEnergy * refEnergy, 1e-9));
    const corr = Math.abs(dot) / denom;
    if (corr > bestCorr) {
      bestCorr = corr;
      bestLag = lag;
      const alpha = dot / Math.max(refEnergy, 1e-9);
      const residualEnergy = Math.max(0, micEnergy - alpha * dot);
      bestResidualRms = Math.sqrt(residualEnergy / count);
      bestResidualRatio = bestResidualRms / Math.max(micRms, 1);
    }
  }

  const isEcho =
    bestCorr >= echoCorrThreshold &&
    bestResidualRatio < doubleTalkResidualThreshold &&
    micRms <= refRms * maxEchoGainRatio;
  const bargeIn =
    !isEcho &&
    micRms >= speechRmsThreshold &&
    bestResidualRms >= minResidualRms;

  return {
    isEcho,
    bargeIn,
    correlation: Math.round(bestCorr * 10000) / 10000,
    residualRatio: Math.round(bestResidualRatio * 10000) / 10000,
    micRms: Math.round(micRms * 10) / 10,
    refRms: Math.round(refRms * 10) / 10,
    bestLag,
    audioMode,
  };
}

function tokenize(text) {
  return normalizeTranscript(text)
    .split(" ")
    .filter((token) => token.length > 0);
}

function isPlaybackTranscriptEcho(transcript, spokenText) {
  const normHeard = normalizeTranscript(transcript);
  const normSpoken = normalizeTranscript(spokenText);
  if (!normHeard || !normSpoken) return { isEcho: false, overlap: 0 };

  if (classifyStopIntent(transcript).kind !== null) {
    return { isEcho: false, overlap: 0 };
  }

  const heardTokens = tokenize(transcript);
  const spokenSet = new Set(tokenize(spokenText));
  if (heardTokens.length === 0 || spokenSet.size === 0) {
    return { isEcho: false, overlap: 0 };
  }

  let matched = 0;
  for (const token of heardTokens) {
    if (spokenSet.has(token)) matched += 1;
  }
  const overlap = matched / heardTokens.length;
  const isSubstring =
    (heardTokens.length >= 2 || normHeard.length >= 6) &&
    normSpoken.includes(normHeard);

  return {
    isEcho: isSubstring || overlap >= 0.7,
    overlap: Math.round(overlap * 1000) / 1000,
  };
}

function isFalseInterruptionTranscript(transcript) {
  if (typeof transcript !== "string") return true;
  const trimmed = transcript.trim().toLowerCase();
  if (!trimmed) return true;
  if (/^\[(?:cough|noise|click|silence|breath)\]$/.test(trimmed)) return true;
  const normalized = normalizeTranscript(trimmed);
  return !normalized || FALSE_INTERRUPTION_FILLERS.has(normalized);
}

function cloneTask(task) {
  return task ? { ...task } : null;
}

class InterruptionController {
  constructor({
    now = Date.now,
    audioMode = "loudspeakers",
    maxRestoreDelayMs = 2500,
    bargeInFramesRequired,
  } = {}) {
    this.now = now;
    this.audioMode = audioMode === "headphones" ? "headphones" : "loudspeakers";
    this.maxRestoreDelayMs = maxRestoreDelayMs;
    this.bargeInFramesRequired =
      bargeInFramesRequired ??
      AUDIO_PROFILES[this.audioMode].bargeInFramesRequired;

    this.state = "idle";
    this.micOpen = true;
    this.playback = null;
    this.activeTask = null;
    this.unrelatedTasks = [];
    this.bargeInStreak = 0;
    this.history = [];
  }

  _record(event, detail = {}) {
    this.history.push({ event, state: this.state, ...detail });
  }

  setAudioMode(mode) {
    const next = mode === "headphones" ? "headphones" : "loudspeakers";
    this.audioMode = next;
    this.bargeInFramesRequired = AUDIO_PROFILES[next].bargeInFramesRequired;
    this.bargeInStreak = 0;
    return this.audioMode;
  }

  setTasks({ activeTask = null, unrelatedTasks = [] } = {}) {
    this.activeTask = cloneTask(activeTask);
    this.unrelatedTasks = Array.isArray(unrelatedTasks)
      ? unrelatedTasks.map(cloneTask)
      : [];
  }

  startPlayback({
    responseId = "resp-1",
    text = "",
    durationMs = 0,
    offsetMs = 0,
    canResume = true,
  } = {}) {
    this.playback = {
      active: true,
      responseId,
      text,
      durationMs,
      offsetMs,
      pausedAtMs: null,
      canResume: Boolean(canResume),
    };
    this.bargeInStreak = 0;
    this.state = "speaking";
    this._record("start_playback", { responseId });
    return { action: "start_playback", state: this.state };
  }

  onAudioFrame({ micPcm16, refPcm16, atMs = this.now() } = {}) {
    if (
      !this.micOpen ||
      (this.state !== "speaking" && this.state !== "ducked")
    ) {
      return { action: "noop", triggeredAction: false };
    }
    const analysis = computeEchoCorrelation(micPcm16, refPcm16, {
      audioMode: this.audioMode,
    });
    if (analysis.isEcho || !analysis.bargeIn) {
      this.bargeInStreak = 0;
      return { action: "ignore_echo", triggeredAction: false, analysis };
    }
    this.bargeInStreak += 1;
    if (
      this.state === "speaking" &&
      this.bargeInStreak >= this.bargeInFramesRequired
    ) {
      this.state = "ducked";
      if (this.playback) {
        this.playback.pausedAtMs = atMs;
      }
      this._record("duck_playback", { atMs, audioMode: this.audioMode });
      return {
        action: "duck_playback",
        pausedAtMs: atMs,
        triggeredAction: false,
        analysis,
      };
    }
    return { action: "barge_in_pending", triggeredAction: false, analysis };
  }

  onTranscript({ text, atMs = this.now() } = {}) {
    if (!this.micOpen) {
      return { action: "noop", micClosed: true };
    }
    const duringPlayback = this.state === "speaking" || this.state === "ducked";
    if (duringPlayback && this.playback?.text) {
      const echoCheck = isPlaybackTranscriptEcho(text, this.playback.text);
      if (echoCheck.isEcho) {
        this._record("ignore_transcript_echo", {
          overlap: echoCheck.overlap,
        });
        return {
          action: "ignore_echo",
          reason: "transcript_echo",
          overlap: echoCheck.overlap,
          triggeredAction: false,
        };
      }
    }

    const intent = classifyStopIntent(text);
    if (intent.kind === "stop_talking") {
      if (this.playback) {
        this.playback.active = false;
        this.playback.canResume = false;
      }
      this.bargeInStreak = 0;
      this.state = "idle";
      this._record("stop_talking");
      return {
        action: "stop_talking",
        playbackStopped: true,
        taskChanged: false,
        micClosed: false,
      };
    }

    if (intent.kind === "pause_task") {
      if (this.playback) {
        this.playback.active = false;
        this.playback.canResume = false;
      }
      if (this.activeTask && this.activeTask.state === "running") {
        this.activeTask.state = "paused";
      }
      this.bargeInStreak = 0;
      this.state = "idle";
      this._record("pause_task", { pausedTaskId: this.activeTask?.id ?? null });
      return {
        action: "pause_task",
        playbackStopped: true,
        pausedTaskId: this.activeTask?.id ?? null,
        micClosed: false,
      };
    }

    if (intent.kind === "stop_listening") {
      this.micOpen = false;
      this.bargeInStreak = 0;
      this._record("stop_listening");
      return {
        action: "stop_listening",
        micClosed: true,
        taskChanged: false,
      };
    }

    if (this.state === "ducked" && isFalseInterruptionTranscript(text)) {
      return this._resolveFalseInterruption(atMs);
    }

    if (duringPlayback) {
      if (this.playback) {
        this.playback.active = false;
        this.playback.canResume = false;
      }
      this.bargeInStreak = 0;
      this.state = "interrupted";
      this._record("route_correction", {
        targetTaskId: this.activeTask?.id ?? null,
      });
      return {
        action: "route_correction",
        text: typeof text === "string" ? text.trim() : "",
        targetTaskId: this.activeTask?.id ?? null,
        unrelatedTasksUnchanged: true,
      };
    }

    return {
      action: "pass_through",
      text: typeof text === "string" ? text.trim() : "",
    };
  }

  onFalseInterruptionTimeout({ atMs = this.now() } = {}) {
    if (this.state !== "ducked") return { action: "noop" };
    return this._resolveFalseInterruption(atMs);
  }

  _resolveFalseInterruption(atMs) {
    this.bargeInStreak = 0;
    const pausedAt = this.playback?.pausedAtMs ?? atMs;
    const canRestore =
      Boolean(this.playback?.canResume) &&
      atMs - pausedAt <= this.maxRestoreDelayMs;
    if (canRestore) {
      this.state = "speaking";
      this.playback.active = true;
      this._record("restore_playback", { resumeFromMs: pausedAt });
      return {
        action: "restore_playback",
        restored: true,
        resumeFromMs: pausedAt,
      };
    }
    if (this.playback) {
      this.playback.active = false;
      this.playback.canResume = false;
    }
    this.state = "idle";
    this._record("discard_stale_playback", { atMs });
    return { action: "discard_stale_playback", restored: false };
  }

  physicalStop({ atMs = this.now() } = {}) {
    if (this.playback) {
      this.playback.active = false;
      this.playback.canResume = false;
    }
    if (this.activeTask) {
      this.activeTask.state = "stopped";
    }
    this.bargeInStreak = 0;
    this.state = "stopped";
    this._record("physical_stop", { atMs });
    return {
      action: "physical_stop",
      immediate: true,
      playbackStopped: true,
      unrelatedTasksUnchanged: true,
    };
  }
}

module.exports = {
  AUDIO_PROFILES,
  InterruptionController,
  classifyStopIntent,
  computeEchoCorrelation,
  isFalseInterruptionTranscript,
  isPlaybackTranscriptEcho,
};
