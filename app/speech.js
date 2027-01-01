const {
  canPreviewSpeech,
  finishesOnline,
  previewsElsewhere,
} = require("./local-services");

// The renderer sends 20 ms mono PCM16 blocks at the provider’s native rate.
function wave(data, rate = 24000) {
  const h = Buffer.alloc(44);
  h.write("RIFF");
  h.writeUInt32LE(data.length + 36, 4);
  h.write("WAVEfmt ", 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write("data", 36);
  h.writeUInt32LE(data.length, 40);
  return "data:audio/wav;base64," + Buffer.concat([h, data]).toString("base64");
}
const audible = 380 ** 2;
function power(data, ceiling = Infinity) {
  let sum = 0;
  for (let i = 0; i < data.length; i += 2)
    sum += Math.min(data.readInt16LE(i) ** 2, ceiling);
  return sum / (data.length / 2);
}
function isLoud(data) {
  return power(data) > audible;
}
// A fan or a hissing headset can stay above the fixed limit all day, and then
// no request ever seems to end. Speech always has gaps, so the quietest moments
// of the last three seconds are the room itself.
class Room {
  levels = [];
  floor = 0;
  limit = audible;
  // A single hit on a key can carry more energy than a whole vowel. When
  // waiting for speech to begin, cap what its peak counts for. The audio itself
  // stays the same.
  loud(data, limitPeaks) {
    const level = power(data);
    this.levels.push(level);
    if (this.levels.length > 150) {
      this.levels.shift();
      this.floor = this.levels.toSorted((a, b) => a - b)[7];
      // Three times the room, but never more than clear speech, or nobody
      // could make a spoken “stop” heard. A room that is about as loud as
      // clear speech needs a little more than itself, or no request would end.
      this.limit = Math.max(
        audible,
        Math.min(
          this.floor * 3 ** 2,
          Math.max(4096 ** 2, this.floor * 1.7 ** 2),
        ),
      );
    }
    const { limit } = this;
    return (limitPeaks ? power(data, limit * 4 ** 2) : level) > limit;
  }
}
function noTranscript(client, pending) {
  // Clear any provisional words so they don't look like an accepted command.
  client.partial?.("");
  if (client.missed) return client.missed(!!pending?.brief);
  const message = "Whisper didn’t recognize a command. Try again or type it.";
  client.done(client.tr?.(message) ?? message);
}
// How long somebody can think in the middle of a sentence, in 20 ms blocks.
// Give a speaker a full second to pick up the sentence, plus a little room
// for the beginning of the next word to register.
const thinkingBlocks = 60;
// What people choose between in Settings. Whoever says nothing gets the middle
// one: 1.2 seconds turned out to cut people off.
const pauses = { short: thinkingBlocks, "": 100, long: 175 };
// “Open the file and …” isn't over yet, so its speaker gets this much more.
const unfinishedBlocks = 75;
const unfinished =
  /(?:,|…|\.{3}|\b(?:and|or|but|so|then|because|the|an?|my|your|to|of|with|for|from|into|if|when|where|which|also|like|u[mh]+|er+m?|hmm+))[.,…]*$/i;
// Who goes on this soon after that still means the same request, as long as
// nothing was done for it.
const joinBlocks = 200;
// Stands for words that nobody read yet.
const unread = "…";
const onsetBlocks = 4;
// What's kept from before a clip begins.
const leadBlocks = 14;
// In loud noise it takes up to a second to be sure that somebody speaks, and
// what they said by then belongs to the request.
const heardBlocks = 45;
// The voice and the loud sound that starts a clip have to be this close.
const nearBlocks = 10;
const previewBlocks = 15;
// Nearly every built-in command is over by now. In anything longer, people see
// their words while they talk, also on a computer that needs a second for that.
const liveBlocks = 100;
// Another model shows the words here, so the one for the request stays free.
const liveElsewhere = 50;
const tooSlow = 5000;
// A preview only reads the end of a very long request.
const liveWindow = 1200;
// Early guesses read a clip again after each short gap. Past half a minute,
// wait for the end instead. A room that never goes quiet can't record forever.
const guessBlocks = 1500;
const longestBlocks = 6000;
// Less sound than this, without any words in it, wasn't somebody speaking.
const briefBlocks = 15;
// A computer that needs this many milliseconds for a clip has none to spare for
// guesses that the next word throws away.
const slow = 600;
// Longer than a loud key. A sound like this needs an answer of its own, because
// “no words” was only about what had been read by then: the noise before “stop”,
// or the first half of it.
const wordBlocks = 8;
// After this many answers without words, it's a noise that goes on.
const noiseAnswers = 3;
// What belongs to the clip being spoken now.
const clipState = [
  ...["parts", "active", "loud", "quiet", "attempts", "partialBlocks", "sound"],
  ...["limit", "overflow"],
  ...["pending", "partialRequest", "held", "late", "skipPreviews"],
  ...["blocks", "steady", "checked", "noises"],
  ...["follows", "before"],
];
// What a voice model writes for a breath or a knock. Nobody asks for that.
const filler =
  /^(?:(?:u+[hm]+|a+h+|o+h+|e+h+|e+r+m?|h+m+|m+(?:-?h+m+)?)[\s.,!?…]*)+$/i;
class Speech {
  // Tells voices from other sounds, where TB has a model for that. See ear.js.
  static ear = null;
  // `working` says whether an earlier request is still under way.
  constructor(start, submit, prepare, rate = 24000, working = () => false) {
    this.working = working;
    this.room = new Room();
    this.rate = rate;
    // With direct audio there are no words yet to tell if this is a whole
    // command. Only a known local shortcut can take the shorter path.
    this.pauseBlocks = thinkingBlocks;
    this.prepare = prepare;
    this.start = start;
    this.submit = submit;
    this.late = [];
    this.clock = 0;
    this.reset();
  }
  // `complete` says whether these words are a whole built-in command. It must
  // not act on them. `pause` is one of the pauses above. `joins` says whether
  // nothing was done yet for the request under way, and `alone` whether some
  // words are an instruction of their own, like “stop”.
  useLocalTranscription(
    recognize,
    onPartial,
    complete = () => false,
    { pause, joins, alone } = {},
  ) {
    this.pauseBlocks = 13;
    this.recognize = async (...clip) => {
      const text = await recognize(...clip);
      return text && filler.test(text.trim()) ? "" : text;
    };
    this.onPartial = onPartial;
    this.complete = complete;
    Object.assign(this, { pause, joins, alone });
  }
  // How much quiet ends this request.
  get patience() {
    if (!this.recognize) return this.pauseBlocks;
    const text = this.pending?.text ?? "";
    // “Stop” never waits longer than it has to.
    if (text && this.alone?.(text)) return thinkingBlocks;
    const usual = this.pause
      ? (pauses[this.pause()] ?? pauses[""])
      : thinkingBlocks;
    return this.pause && text !== unread && unfinished.test(text)
      ? usual + unfinishedBlocks
      : usual;
  }
  // The words of a request together with what they carry on.
  whole(text, before) {
    return !before || !text || this.complete(text) || this.alone?.(text)
      ? text
      : before + " " + text;
  }
  // The request before this one, if what's being said now belongs to it.
  get carriesOn() {
    return this.follows && this.joins?.() ? this.sent : null;
  }
  show(text) {
    if (text !== unread) this.onPartial?.(this.whole(text, this.before));
  }
  discardTranscript() {
    this.pending?.controller.abort();
    this.pending = null;
  }
  discardPartial() {
    if (!this.partialRequest) return;
    // Cancelling the response doesn't guarantee the server stopped working.
    // Give the rest of this utterance to the final transcript.
    this.skipPreviews = true;
    this.partialRequest.controller.abort();
    this.partialRequest = null;
  }
  // Turn what was said so far into text, and note how long that took.
  async read(signal, blocks = Infinity, options) {
    // Whisper can make up words for a clip that is only the room.
    if (!this.sound) return "";
    const started = performance.now();
    const cut = this.parts.length > blocks;
    const parts = cut ? this.parts.slice(-blocks) : this.parts;
    const audio = wave(Buffer.concat(parts), this.rate);
    const text = (await this.recognize(audio, signal, options))?.trim();
    const took = performance.now() - started;
    if (options?.preview && previewsElsewhere()) this.glance = took;
    else this.took = took;
    return cut && text ? "… " + text : text;
  }
  // Whether there's time to transcribe words while they're still being said.
  get quick() {
    const every = previewBlocks * 20;
    return !(this.previewTook >= every) && canPreviewSpeech(every);
  }
  get previewTook() {
    return previewsElsewhere() ? this.glance : this.took;
  }
  get long() {
    return (
      this.parts.length > (previewsElsewhere() ? liveElsewhere : liveBlocks)
    );
  }
  // `pause` is for a model that shows the words while a slower one reads them.
  startPartial(pause = false) {
    if (!this.onPartial || this.parts.length < 12) return;
    // The work under way waits for this one, so it's worth the time anywhere.
    const live = pause || this.long;
    if (
      !this.undecided &&
      (live
        ? this.previewTook >= tooSlow || !canPreviewSpeech(tooSlow)
        : this.skipPreviews || !this.quick)
    )
      return;
    const controller = new AbortController();
    const request = { controller, live };
    const { blocks } = this;
    this.partialRequest = request;
    this.read(controller.signal, liveWindow, { preview: true })
      .then((text) => {
        if (this.partialRequest !== request) return;
        this.heard(text, blocks);
        if (text && !this.held) this.show(text);
      })
      .catch(() => {})
      .finally(() => {
        if (this.partialRequest === request) this.partialRequest = null;
      });
  }
  // Somebody goes on after a pause. What was being read of it can't be the whole
  // request any more, but they still want to see it.
  showLate() {
    const { pending } = this;
    if (
      !this.onPartial ||
      !pending ||
      pending.settled ||
      this.held ||
      this.partialRequest ||
      !this.long
    )
      return this.discardTranscript();
    const request = { controller: pending.controller, live: true };
    this.partialRequest = request;
    this.pending = null;
    pending.result.then(() => {
      if (this.partialRequest !== request) return;
      this.partialRequest = null;
      if (pending.text) this.show(pending.text);
    });
  }
  async transcript(audio, signal, pending) {
    const text = await this.words(audio, signal, pending);
    return this.whole(text, pending?.before);
  }
  async words(audio, signal, pending) {
    if (signal.aborted) {
      pending?.controller.abort(signal.reason);
      signal.throwIfAborted();
    }
    if (pending) {
      // A voice trial owns its own signal. Once end() hands off the clip,
      // reset() can no longer stop that local request.
      const caller = signal === pending.controller.signal ? null : signal;
      const cancel = () => pending.controller.abort(signal.reason);
      caller?.addEventListener("abort", cancel, { once: true });
      let text;
      try {
        text = await pending.result;
      } finally {
        caller?.removeEventListener("abort", cancel);
      }
      signal.throwIfAborted();
      const { error, last } = pending;
      // A timed-out clip already used the full Whisper budget. Other failures
      // get one more try.
      if (error && (last || error.cause?.name === "TimeoutError")) throw error;
      if (pending.draft && text && !this.complete(text) && !this.alone?.(text))
        return (pending.text = await this.recognize(audio, signal));
      if (text || last) return text;
    }
    return this.recognize(audio, signal);
  }
  // Turn what was said so far into text, on this computer only.
  hear(last) {
    // What a service will read in the end is followed on this computer.
    const draft = finishesOnline();
    if (this.pause && previewsElsewhere() && !draft && !this.partialRequest)
      this.startPartial(true);
    const controller = new AbortController();
    const pending = { controller, last, draft };
    const { blocks } = this;
    this.pending = pending;
    pending.result = this.read(
      controller.signal,
      Infinity,
      draft ? { preview: true } : undefined,
    )
      .then(
        // Without a model here, nobody knows the words before the end.
        (text) =>
          (pending.text = draft && !canPreviewSpeech(Infinity) ? unread : text),
        (error) => (pending.error = error),
      )
      .then(() => {
        pending.settled = true;
        if (this.pending === pending) {
          if (!pending.error) this.heard(pending.text, blocks);
          // These are the better words. Don't replace them any more.
          if (pending.text && previewsElsewhere()) this.discardPartial();
          // While TB waits, people see what it has. A whole command is over
          // right away.
          if (
            pending.text &&
            (this.long || (this.pause && !this.complete(pending.text)))
          )
            this.show(pending.text);
          this.decide();
        }
        const clip = this.late.find((late) => late.pending === pending);
        if (clip) this.arrive(clip);
        return pending.text;
      });
  }
  // A sound during a request could be a door or a new instruction. The work
  // goes on until there are words, but no new step starts before that.
  get unclear() {
    return this.undecided || this.late.some(({ wordless }) => !wordless);
  }
  get undecided() {
    return this.held && !this.wordless;
  }
  // No words in it so far, and nothing since then that could be one.
  get wordless() {
    return (
      this.noises >= noiseAnswers ||
      (this.noises > 0 && this.steady < this.checked)
    );
  }
  // `blocks` is how much of the clip was read.
  heard(text, blocks) {
    if (!this.held) return;
    if (!text) {
      if (this.undecided) this.noises++;
      this.checked = Math.max(this.checked, blocks);
      return;
    }
    const { carriesOn } = this;
    // A quicker model can show new words before the ones they carry on are read.
    if (carriesOn && !carriesOn.settled) return this.after(carriesOn);
    this.held = false;
    this.interject(this.joined(carriesOn));
  }
  // Decide again once those are read.
  after(sent) {
    if (this.awaiting === sent) return;
    this.awaiting = sent;
    sent.result.then(() => {
      if (this.awaiting !== sent) return;
      this.awaiting = null;
      if (this.held) this.heard(unread, this.checked);
    });
  }
  joined(sent) {
    return sent?.text && sent.text !== unread
      ? this.whole(sent.text, sent.before)
      : "";
  }
  // The new instruction takes over. start() forgets every clip, and the person
  // may still be speaking.
  interject(before = "") {
    const { ...clip } = this;
    this.pending = this.partialRequest = null;
    this.late = [];
    this.start();
    for (const name of clipState) this[name] = clip[name];
    this.before = before;
    // The words so far stay where they are.
    if (before) this.onPartial?.(before);
  }
  // A clip that ended before it was turned into text. If that failed, nobody
  // knows what was said. It could have been “stop”.
  arrive(clip) {
    const sent = clip.follows && this.joins?.() ? this.sent : null;
    if (sent && !sent.settled) {
      sent.result.then(() => this.late.includes(clip) && this.arrive(clip));
      return;
    }
    this.late = this.late.filter((late) => late !== clip);
    if (!clip.pending.text && !clip.pending.error) return;
    clip.pending.before = this.joined(sent);
    this.interject();
    this.send(clip.audio, clip.pending);
  }
  send(audio, pending) {
    this.sent = pending;
    this.sentAt = this.clock;
    this.submit(audio, pending);
  }
  // The shortest pause is over. A whole command ends the request. Anything
  // else gives the speaker time to go on.
  decide() {
    if (this.pushToTalk || this.quiet < this.pauseBlocks || this.loud) return;
    const { pending } = this;
    if (!pending)
      return this.parts.length > guessBlocks ? undefined : this.hear(true);
    if (!pending.settled || pending.stale) return;
    const { text, error, last } = pending;
    if (text) {
      if (this.complete(text)) this.end();
    } else if (last || error?.cause?.name === "TimeoutError") this.end();
    else this.hear(true);
  }
  end() {
    this.onEnd?.();
    if (this.pending?.stale) this.discardTranscript();
    const { held, wordless, follows, before } = this;
    if (held && !this.pending) this.hear(true);
    // The submitted turn now owns cancellation of the local request.
    const { pending } = this;
    this.pending = null;
    const audio = wave(Buffer.concat(this.parts), this.rate);
    if (pending)
      Object.assign(pending, { before, brief: this.sound < briefBlocks });
    this.clear();
    if (held) {
      const clip = { audio, pending, wordless, follows };
      this.late.push(clip);
      if (pending.settled) this.arrive(clip);
      return;
    }
    // Local transcription may still be running and may never need a picture.
    // Leave Stop in reach until the request actually asks for the screen.
    if (!this.recognize) this.prepare?.();
    this.send(audio, pending);
  }
  reset() {
    this.clear();
    for (const { pending } of this.late) pending.controller.abort();
    this.late = [];
    // Set when the longest clip was sent while somebody was still talking. What
    // they say until they pause belongs to it, so it can't replace it.
    this.overflow = false;
    // The last request, for whoever carries it on.
    this.sent = this.awaiting = null;
  }
  clear() {
    this.discardTranscript();
    this.discardPartial();
    this.held = false;
    // Whether this began right after a request, and the words that go before it.
    this.follows = false;
    this.before = "";
    // How long this clip is, where its last long sound was, how much of it was
    // read without finding words, and how often.
    this.blocks = this.steady = this.checked = this.noises = 0;
    this.partialBlocks = 0;
    this.sound = 0;
    this.skipPreviews = false;
    this.attempts = 0;
    this.parts = [];
    this.loud = 0;
    this.struck = 0;
    this.quiet = 0;
    this.active = false;
  }
  // The noise of a room starts a clip before anyone knows that it's the room.
  // Then keep only what stands out from it, and a moment before that. Twice the
  // level of the room is enough here, so that a soft first word stays.
  settle() {
    this.limit = this.room.limit;
    const clear = this.parts.map((data) => power(data) > this.room.floor * 4);
    const first = clear.findIndex((loud, i) => loud && clear[i + 1]);
    this.parts = this.parts.slice(first < 0 ? -14 : Math.max(0, first - 14));
    this.sound = first < 0 ? 0 : clear.filter(Boolean).length;
  }
  push(bytes) {
    const data = Buffer.from(bytes);
    if (data.length !== this.rate / 25) return;
    this.clock++;
    const strong = this.room.loud(data, !this.active && !!this.recognize);
    const { ear } = Speech;
    ear?.push(data, this.rate);
    // A hammer is loud, but it's not a voice. It can't begin a request, stop the
    // work under way or keep a request from ending.
    const voice = !ear?.trusted || ear.speaking;
    const loud = strong && voice;
    this.parts.push(data);
    if (this.overflow) {
      this.parts = this.parts.slice(-14);
      this.quiet = loud ? 0 : this.quiet + 1;
      if (this.quiet < thinkingBlocks) return;
      this.overflow = false;
      this.quiet = 0;
    } else if (!this.active) {
      while (this.parts.length > (ear?.trusted ? heardBlocks : leadBlocks))
        this.parts.shift();
      this.loud = strong ? this.loud + 1 : 0;
      if (this.loud >= onsetBlocks) this.struck = this.clock;
      if (voice && this.struck && this.clock - this.struck <= nearBlocks) {
        const prefix = this.parts;
        // The work can end while its last interruption is still being read.
        this.held =
          !!this.recognize && (this.working() || this.late.length > 0);
        this.follows =
          this.held && !!this.sent && this.clock - this.sentAt <= joinBlocks;
        if (!this.held) this.start();
        this.parts = prefix;
        this.active = true;
        this.blocks = onsetBlocks;
        this.partialBlocks = 0;
        this.sound = onsetBlocks;
        this.limit = this.room.limit;
      }
    } else {
      if (this.room.limit > 2 * this.limit) this.settle();
      this.loud = loud ? this.loud + 1 : 0;
      this.blocks++;
      if (this.loud >= wordBlocks) this.steady = this.blocks;
      if (loud) this.sound++;
      const limit = this.patience;
      // Ignore brief noises in the middle of a pause. Near the end there
      // isn't time to distinguish a noise from the start of the next word,
      // so give the speaker the full pause again.
      const talking =
        loud &&
        (this.quiet < this.pauseBlocks ||
          this.loud >= onsetBlocks ||
          this.quiet >= limit - onsetBlocks);
      if (talking) this.showLate();
      else if (loud && this.pending) this.pending.stale = true;
      // The gaps between words are no reason to stop showing them.
      const pausing =
        !this.partialRequest?.live ||
        (this.quiet + 1 >= this.pauseBlocks && !previewsElsewhere());
      if (!loud && !this.undecided && pausing) this.discardPartial();
      if (talking && !this.partialRequest) {
        this.partialBlocks++;
        // Find out sooner whether to stop the work under way.
        const enough = this.undecided && this.quick ? 8 : previewBlocks;
        // Half a word often reads as none. A slow computer has no time for
        // that, and hears the whole sound sooner if it waits for its end.
        const cut = this.loud >= wordBlocks && this.took > slow;
        if (this.partialBlocks >= enough && !cut) {
          this.partialBlocks = 0;
          this.startPartial();
        }
      }
      this.quiet = talking ? 0 : this.quiet + 1;
      // Only Whisper can start early. Keep every action, screenshot and remote
      // request behind the end of speech. Limit repeat work on the local
      // server during longer dictation.
      if (
        this.recognize &&
        this.quiet === this.pauseBlocks - 7 &&
        // A slow model can't drop what it began, and the words show anyway.
        !previewsElsewhere() &&
        !(this.partialRequest?.live && !this.undecided) &&
        (this.undecided || this.parts.length <= 150) &&
        this.attempts < (this.took > slow ? 1 : this.undecided ? Infinity : 2)
      ) {
        this.attempts++;
        this.hear(false);
      }
      const paused = !this.pushToTalk && !loud && this.quiet >= limit;
      if (paused || this.parts.length >= (this.maxBlocks ?? longestBlocks)) {
        this.end();
        this.overflow = !paused;
      } else if (this.recognize) this.decide();
    }
  }
}
module.exports = { Speech, wave, isLoud, noTranscript, pauses };
