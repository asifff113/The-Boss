const { Speech } = require("./speech");

const rate = 16000;
const replyFor = 8000;
// Local speech recognizers sometimes transcribe "Hey TB" as "Hey TV".
// Accept both leading wake forms (including compact/punctuated spellings such
// as "HeyTB", "HeyTV", "Hey, T.B.", and "Hey, T.V.") only at the start of an
// utterance with a clear word boundary, leaving the remainder intact.
const target = "t[.\\s-]*[bv]";
const boundary = "(?=$|[\\s,!?;:—:]|-(?!\\w)|\\.(?=$|[\\s.,!?;:—:]))";
const prefix = new RegExp(
  `^hey[\\s,]*${target}${boundary}[\\s.,!?;:—:-]*`,
  "i",
);
const mentionsWake = new RegExp(`\\bhey[\\s,]*${target}${boundary}`, "i");

function wakeCommand(text) {
  const words = text.trim();
  const first = prefix.exec(words);
  if (!first) return undefined;
  let rest = words.slice(first[0].length).trim();
  // Repeated arming: "Hey TB, Hey TB" / "Hey TB, Hey TV" -> "" (re-arm);
  // "Hey TB, Hey TV, pause" -> "pause".
  for (;;) {
    const again = prefix.exec(rest);
    if (!again) break;
    rest = rest.slice(again[0].length).trim();
  }
  return rest;
}

// Only a local transcript goes through this gate. Ordinary room speech has
// no effect on the current task, even while it is being transcribed.
class WakePhrase {
  constructor({
    transcribe,
    command,
    armed = () => {},
    failed = () => {},
    now = Date.now,
  }) {
    Object.assign(this, { transcribe, command, armed, failed, now });
    this.speech = new Speech(
      () => {},
      (audio) => this.queue(audio),
      null,
      rate,
    );
    this.speech.maxBlocks = 1000;
    this.reset();
  }
  audio(bytes) {
    if (
      (bytes instanceof ArrayBuffer || ArrayBuffer.isView(bytes)) &&
      bytes.byteLength === rate / 25
    )
      this.speech.push(bytes);
  }
  queue(audio) {
    this.next ??= { audio, at: this.now() };
    if (!this.reading) void this.read();
  }
  async read() {
    const signal = this.controller.signal;
    this.reading = true;
    try {
      while (this.next && !signal.aborted) {
        const { audio, at } = this.next;
        this.next = null;
        if (this.now() - at >= replyFor) continue;
        const text = (await this.transcribe(audio, signal)).trim();
        if (!signal.aborted && text && this.now() - at < replyFor)
          this.hear(text);
      }
    } catch (error) {
      if (!signal.aborted) this.failed(error);
    } finally {
      if (!signal.aborted) this.reading = false;
    }
  }
  hear(text) {
    if (require("./voice-gate").disqualified(text)) return;
    const addressed = wakeCommand(text);
    if (addressed === "") {
      if (!this.until) this.armed(true);
      this.until = this.now() + replyFor;
      this.speech.pauseBlocks = 60;
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.disarm(), replyFor);
      this.timer.unref?.();
      return;
    }
    if (
      addressed === undefined &&
      (mentionsWake.test(text) || !(this.until > this.now()))
    )
      return;
    this.reset();
    this.command(addressed ?? text);
  }
  disarm() {
    clearTimeout(this.timer);
    if (this.until) this.armed(false);
    this.until = 0;
    this.speech.pauseBlocks = 36;
  }
  reset() {
    this.controller?.abort();
    this.controller = new AbortController();
    this.next = null;
    this.reading = false;
    this.disarm();
    this.speech.reset();
  }
}

module.exports = { WakePhrase, wakeCommand, mentionsWake, rate };
