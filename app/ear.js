// Tells a voice from other sounds while somebody talks to TB. A hammer or a drill
// is as loud as a voice, and a voice model makes up words for it. Silero VAD, a
// small model that comes with TB, only knows whether a sound is a voice. It runs
// on this computer, in a process of its own, and keeps nothing.
const idleTime = 60000;
// Answers come within a few milliseconds. When none came for this long, loudness
// has to do. A busy computer can hold up a few.
const latest = 1500;
const mostFailures = 3;
const model = "silero_vad.onnx";
const modelDigest =
  "9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6";

class Ear {
  constructor({
    engine,
    folder,
    fork,
    idle = idleTime,
    now = () => performance.now(),
  }) {
    Object.assign(this, { engine, folder, fork, idle, now });
    this.failures = 0;
    this.forget();
  }
  forget() {
    this.opened?.resolve();
    this.opened = null;
    clearTimeout(this.timer);
    this.child = this.timer = null;
    this.ready = this.speaking = false;
    this.sent = this.answered = 0;
    // Since when it owes an answer.
    this.waiting = null;
  }
  start() {
    if (this.child || this.closed || this.failures >= mostFailures) return;
    let child;
    try {
      child = this.child = this.fork(this.folder);
    } catch {
      this.failures = mostFailures;
      return this.forget();
    }
    this.opened = Promise.withResolvers();
    child.on("message", (message) => {
      if (this.child !== child) return;
      if (message.error) {
        this.failures++;
        this.stop();
      } else if (message.ready) {
        this.ready = true;
        this.opened.resolve();
      } else {
        this.answered = message.id;
        this.waiting = this.sent > message.id ? this.now() : null;
        this.speaking = message.speaking;
      }
    });
    child.on("error", () => {});
    child.once("exit", () => {
      if (this.child !== child) return;
      this.failures++;
      this.forget();
    });
    child.postMessage({ load: this.engine });
    // It isn't needed while nobody can talk to TB.
    this.timer = setTimeout(() => this.stop(), this.idle);
    this.timer.unref?.();
  }
  // Resolves once it can tell, or when it can't. Without it, the first noise
  // would count as speech.
  async listen(patience = 4000) {
    this.start();
    if (this.ready || !this.opened) return;
    let timer;
    const late = new Promise((resolve) => {
      timer = setTimeout(resolve, patience);
    });
    await Promise.race([this.opened.promise, late]);
    clearTimeout(timer);
  }
  // One block of mono PCM16.
  push(data, rate) {
    this.start();
    this.timer?.refresh();
    if (!this.ready) return;
    this.waiting ??= this.now();
    // A copy of its own. A small buffer would take its whole pool along.
    this.child.postMessage({
      id: ++this.sent,
      rate,
      audio: Uint8Array.from(data),
    });
  }
  // Whether its answers are about what's being said now.
  get trusted() {
    return (
      this.ready &&
      (this.waiting === null || this.now() - this.waiting < latest)
    );
  }
  stop() {
    const { child } = this;
    this.forget();
    child?.kill();
  }
  close() {
    this.closed = true;
    this.stop();
  }
}
module.exports = { Ear, model, modelDigest };
