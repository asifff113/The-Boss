// One microphone opening that stays open for as long as the person wants it.
// Capture, utterance segmentation and task execution are separate here:
//
//   capture      - one MediaStream and AudioContext in the bar, opened once.
//   segmentation - one Speech instance in this file. It notices where a
//                  sentence starts and ends, and keeps the clip for that
//                  sentence only. After each utterance the buffer is reset;
//                  the capture is not reopened.
//   execution    - nothing here. A final transcript is handed to onUtterance,
//                  which gates it and, only if the gate accepts, routes it
//                  through the normal request path.
//
// Three numbers are tracked apart, because a late message must never act on a
// newer session:
//   session id   - which capture opening the bytes and results belong to
//   utterance id - which sentence inside that opening a result belongs to
//   task epoch   - which piece of work was current when the sentence was heard
//
// Unaccepted audio and transcripts stay in this process, in memory, for as long
// as it takes to decide, and are then dropped. Nothing is written anywhere.

const { Speech } = require("./speech");
const { computeEchoCorrelation } = require("./voice-interrupt");

// 20 ms blocks. Thirty seconds of one utterance is more than enough.
const mostBlocks = 1500;
// A clip that sat in the buffer longer than this is stale. Nobody said it to TB.
const oldest = 15000;

class VoiceSession {
  constructor({
    transcribe,
    onUtterance,
    onFailure = () => {},
    rate = 16000,
    now = Date.now,
    echoAware = false,
    echoOptions = {},
    onBargeIn = null,
  }) {
    Object.assign(this, {
      transcribe,
      onUtterance,
      onFailure,
      rate,
      now,
      echoAware: Boolean(echoAware),
      echoOptions,
      onBargeIn,
    });
    this.sessions = 0;
    this.utterances = 0;
    this.turns = 0;
    this.id = undefined;
    this.epoch = 0;
    this.speaking = false;
    this.playbackRef = null;
    this.since = null;
    this.controller = new AbortController();
    this.reading = Promise.resolve();
    this.speech = new Speech(
      () => this.begin(),
      (audio, pending) => this.finish(audio, pending),
      null,
      rate,
    );
    this.speech.maxBlocks = mostBlocks;
    // Segmentation and final transcripts, both on this computer. No preview
    // words are shown for a persistent session, so nothing leaves while
    // somebody is still talking.
    this.speech.useLocalTranscription(
      (audio, signal) => this.transcribe(audio, signal),
      undefined,
      () => false,
      { pause: () => "short" },
    );
  }

  get open() {
    return this.id !== undefined;
  }

  // A new capture opening. Anything left from an older one is dropped.
  start(epoch = 0) {
    this.stop();
    this.id = ++this.sessions;
    this.turns = 0;
    this.epoch = epoch;
    this.since = null;
    this.speech.reset();
    return this.id;
  }

  // Ends capture. A result that arrives after this belongs to a closed session
  // and is dropped without touching the task.
  stop(id = this.id) {
    if (id === undefined || this.id !== id) return false;
    this.id = undefined;
    this.turns++;
    this.since = null;
    this.playbackRef = null;
    this.controller.abort();
    this.controller = new AbortController();
    this.speech.reset();
    return true;
  }

  // Work moved on, or a privacy-sensitive state began or ended. Anything still
  // being read can no longer act.
  flush() {
    this.turns++;
    this.since = null;
    this.playbackRef = null;
    this.controller.abort();
    this.controller = new AbortController();
    if (this.id !== undefined) this.speech.reset();
  }

  // The task moved on. Results heard before this may no longer act.
  retime(epoch) {
    this.epoch = epoch;
  }

  setPlaybackReference(bytes) {
    this.playbackRef = bytes ?? null;
  }

  // While TB plays its own answer, nothing it hears can become a command unless
  // opt-in echoAware mode detects genuine double-talk user speech.
  suppress(on) {
    if (this.speaking === on) return;
    this.speaking = on;
    if (!on) {
      this.playbackRef = null;
      return;
    }
    if (!this.echoAware) this.flush();
  }

  begin() {
    if (this.id === undefined) return;
    if (this.since === null) this.since = this.now();
  }

  audio(id, bytes) {
    if (this.id === undefined || this.id !== id) return;
    if (
      !(bytes instanceof ArrayBuffer || ArrayBuffer.isView(bytes)) ||
      bytes.byteLength !== this.rate / 25
    )
      return;
    if (this.speaking) {
      if (!this.echoAware) return;
      const analysis = computeEchoCorrelation(
        bytes,
        this.playbackRef,
        this.echoOptions,
      );
      if (analysis.isEcho || !analysis.bargeIn) return;
      this.onBargeIn?.(analysis);
    }
    this.speech.push(bytes);
  }

  finish(audio, pending) {
    const id = this.id;
    if (id === undefined) return;
    const utterance = ++this.utterances;
    const epoch = this.epoch;
    const turn = this.turns;
    const heard = this.since === null ? this.now() : this.since;
    this.since = null;
    if (this.now() - heard > oldest || (this.speaking && !this.echoAware))
      return;
    // One transcription in flight. A second sentence waits for the first.
    const run = () => this.deliver(id, utterance, epoch, turn, audio, pending);
    this.reading = this.reading.then(run, run);
  }

  async deliver(id, utterance, epoch, turn, audio, pending) {
    if (this.id !== id || this.turns !== turn) {
      pending?.controller?.abort();
      return;
    }
    const signal = this.controller.signal;
    const cancel = () => pending?.controller?.abort();
    if (pending?.controller)
      signal.addEventListener("abort", cancel, { once: true });
    let text = "";
    try {
      // Speech has already asked for this clip. Its own result settles to
      // nothing when the recognizer failed, so wait for it and then check.
      const read = pending?.result ?? this.transcribe(audio, signal);
      text = (await read)?.trim() ?? "";
      if (pending?.error) throw pending.error;
    } catch (error) {
      if (this.id === id && this.turns === turn && !signal.aborted)
        this.onFailure(error);
      return;
    } finally {
      if (pending?.controller) signal.removeEventListener("abort", cancel);
    }
    // A newer opening, a closed one, a flush, or work that moved on since.
    if (this.id !== id || this.turns !== turn || !text) return;
    this.onUtterance({ text, session: id, utterance, epoch });
  }
}

module.exports = { VoiceSession, mostBlocks, oldest };
