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
  `^hey[\\s,]*(${target})${boundary}([\\s.,!?;:—:-]*)`,
  "i",
);
const mentionsWake = new RegExp(`\\bhey[\\s,]*${target}${boundary}`, "i");
// When "Hey TV" appears without separating punctuation, reject TV-topic noun
// talk ("Hey TV show was great last night") and require either noise/filler
// (so the caller rejects it cleanly instead of routing it as an explicit
// command) or a clear command/request starter.
const tvTalkNoun =
  /^(?:shows?|series|channels?|guides?|remotes?|screens?|volume|news|stations?|networks?|commercials?|ads?|programs?|schedules?|sets?|stands?|mounts?|rooms?|episodes?|movies?|broadcasts?|cable|antennas?|signals?|hosts?|stars?|actors?|ratings?|reviews?|clips?|studios?|monitors?|displays?|dinners?)\b/i;
const tvShowCommand =
  /^show\s+(?:me|numbers|tasks|all|the|my|window|windows|desktop|help|settings|history|preview)\b/i;
const tvCommandStart =
  /^(?:open|close|click|press|select|scroll|type|copy|paste|move|drag|search|point|read|write|draft|reply|send|save|delete|run|play|pause|resume|stop|start|launch|switch|find|go|make|change|turn|set|put|use|fill|choose|pick|bring|navigate|zoom|minimize|maximize|undo|redo|refresh|reload|print|download|upload|install|remove|add|create|rename|sort|filter|take|clear|hide|mute|unmute|cancel|list|check|preview|summarize|explain|translate|remind|help|please|can\s+you|could\s+you|would\s+you|what|how|who|where|when)\b/i;
const wakeNoiseOrFiller =
  /^(?:(?:u+[hm]+|a+h+|o+h+|e+h+|e+r+m?|h+m+|m+(?:-?h+m+)?|\[[^\]]+\]|\([^)]+\)|♪[\s♪]*)[\s.,!?…]*)+$/i;

function isSeparatedByPunctuation(token, separator) {
  if (/[,!?;:—:-]/.test(separator)) return true;
  if (separator.includes(".") && !token.endsWith(".")) return true;
  return false;
}

function wakeCommand(text) {
  const words = text.trim();
  const first = prefix.exec(words);
  if (!first) return undefined;
  let lastToken = first[1];
  let lastSeparator = first[2];
  let rest = words.slice(first[0].length).trim();
  // Repeated arming: "Hey TB, Hey TB" / "Hey TB, Hey TV" -> "" (re-arm);
  // "Hey TB, Hey TV, pause" -> "pause".
  for (;;) {
    const again = prefix.exec(rest);
    if (!again) break;
    lastToken = again[1];
    lastSeparator = again[2];
    rest = rest.slice(again[0].length).trim();
  }
  if (rest === "") return "";
  const lastWasTv = /v\.?$/i.test(lastToken);
  if (lastWasTv && !isSeparatedByPunctuation(lastToken, lastSeparator)) {
    if (wakeNoiseOrFiller.test(rest)) return rest;
    if (tvTalkNoun.test(rest) && !tvShowCommand.test(rest)) return undefined;
    if (!tvShowCommand.test(rest) && !tvCommandStart.test(rest))
      return undefined;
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
    const { disqualified } = require("./voice-gate");
    if (disqualified(text)) return;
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
    if (addressed !== undefined && disqualified(addressed)) return;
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
