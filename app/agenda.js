// Work that isn't finished. Someone can ask for something else meanwhile, and TB
// offers to go back to it afterwards. It only remembers what they asked for, in
// memory, and never starts paused work without being told to.
const most = 5;
// Nobody expects an old task to come back.
const lasts = 10 * 60 * 1000;

class Agenda {
  constructor(now = () => performance.now()) {
    this.now = now;
    this.clear();
  }
  clear() {
    this.paused = [];
    this.next = [];
  }
  pause(text) {
    // Asking for the same thing again doesn't make it two tasks.
    this.paused = this.paused.filter((task) => task.text !== text);
    this.paused.push({ text, at: this.now() });
    this.paused = this.paused.slice(-most);
  }
  // The latest comes back first.
  get last() {
    this.paused = this.paused.filter(({ at }) => this.now() - at < lasts);
    return this.paused.at(-1)?.text;
  }
  // Reminding someone after every request would be a nuisance. “Carry on” works
  // for as long as the task is kept.
  offer() {
    const text = this.last;
    const task = this.paused.at(-1);
    if (!task || task.offered) return;
    task.offered = true;
    return text;
  }
  resume() {
    const { last } = this;
    this.paused.pop();
    return last;
  }
  queue(text) {
    if (this.next.length < most) this.next.push(text);
  }
  following() {
    return this.next.shift();
  }
}

const plain = (text) =>
  text
    .trim()
    .replaceAll("’", "'")
    .replace(/\s+/g, " ")
    .replace(/^(?:ok(?:ay)?|please|now)[, ]+/i, "")
    .replace(/(?:,? please)?[.!]*$/i, "");
const after =
  /^(?:and )?(?:(?:after (?:that|this)|(?:when|once) (?:you're|you are|that's|that is|it's|it is) (?:done|finished))(?:,| then)* |then,? |next, )(\S.*)$/i;
const resume =
  /^(?:carry on|continue|resume|keep going|go on|(?:carry on|continue) with (?:it|that)|(?:go back|return) to (?:it|that|what you were doing|the (?:last|previous|other|first) (?:task|one)))$/i;
const drop =
  /^(?:scratch that|never ?mind|forget (?:it|that|about (?:it|that)|the (?:last|previous|other) (?:task|one))|(?:don't|do not) (?:do|finish) (?:it|that|the (?:last|previous|other) (?:task|one)))$/i;
// What someone wants to happen with the work itself. Only whole sentences count,
// so “Continue to the next page” is still a request.
function taskCommand(text) {
  if (typeof text !== "string") return;
  const words = plain(text);
  const [, following] = after.exec(words) ?? [];
  if (following) return { kind: "after", text: following };
  if (resume.test(words)) return { kind: "resume" };
  if (drop.test(words)) return { kind: "drop" };
}
// “No, make it green” changes the work that's under way. It isn't another task.
const correction =
  /^(?:no|nope|not|actually|wait|sorry|but|and|also|plus|rather|i (?:mean|meant|said)|(?:make|change|do|put|move|turn) (?:it|that|them|this)|use)\b|\b(?:instead|not that)\b/i;
const corrects = (text) => correction.test(plain(text));

module.exports = { Agenda, taskCommand, corrects };
