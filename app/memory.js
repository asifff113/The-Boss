// What was asked and answered, for the next connection to the same AI. A
// connection closes after a pause, Stop or an error. People still mean the same
// conversation then. It's never written to disk, and goes only to the AI and
// model that it was with.
const lasts = 30 * 60000;
const interrupted =
  "The user interrupted this before it was finished. Some of it may be done. Continue it only if the next request is about it.";
const failed =
  "This stopped before it was finished, because something went wrong. Some of it may be done. Continue it only if the next request is about it.";

class Memory {
  constructor(which, { now = Date.now, timer = setTimeout } = {}) {
    Object.assign(this, { which, now, timer });
  }
  save({ history, thinks }) {
    this.kept = { which: this.which(), at: this.now(), history, thinks };
    clearTimeout(this.over);
    this.over = this.timer(() => this.forget(), lasts);
    this.over?.unref?.();
  }
  load() {
    const { kept } = this;
    if (!kept) return {};
    if (kept.which !== this.which() || this.now() - kept.at >= lasts) {
      this.forget();
      return {};
    }
    const { history, thinks } = kept;
    return { history, ...(thinks && { thinks }) };
  }
  forget() {
    clearTimeout(this.over);
    this.kept = null;
  }
}
// “New chat” isn't here. That's also a button in many apps.
const forgetsAll = (words) =>
  /^(?:forget (?:everything|all of (?:it|that)|(?:our|the|this|the whole) conversation)|(?:clear|erase|delete) your memory)$/.test(
    words,
  );
module.exports = { Memory, failed, forgetsAll, interrupted };
