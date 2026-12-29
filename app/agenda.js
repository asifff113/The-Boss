// Work that isn't finished. Someone can ask for something else meanwhile, and TB
// goes back to it afterwards. It only remembers what they asked for, in memory,
// until that's finished or they say stop.
const most = 20;

class Agenda {
  constructor() {
    this.clear();
  }
  clear() {
    this.paused = [];
    this.next = [];
  }
  // `window` is where that work was, if somebody knows.
  // `since` has what they asked for after it, which can have changed it.
  pause(text, window, since = []) {
    // Asking for the same thing again doesn't make it two tasks.
    this.paused = this.paused.filter((task) => task.text !== text);
    this.paused.push({ text, window, since: [...since] });
    this.paused = this.paused.slice(-most);
  }
  note(text) {
    for (const task of this.paused)
      task.since = [...task.since, text].slice(-10);
  }
  // The latest comes back first.
  get last() {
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
    const task = this.paused.pop();
    this.window = task?.window;
    this.since = task?.since ?? [];
    return task?.text;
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
  /^(?:carry on|continue|resume|keep going|go on|(?:carry on|continue) with (?:it|that)|(?:go back|get back|return) to (?:it|that|what you were doing|work)|(?:(?:go back|get back|return) to|finish|complete|continue|continue with|carry on with|resume) (?:the|your|its|it's|my|that) (?:(?:last|previous|other|first|earlier|old|unfinished|same) )?(?:tasks?|one|work|job|thing|steps?))$/i;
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

// Only the AI can tell from the words and the screen whether a later request
// changed the earlier one, as “now bend it” does, or was something else.
const over = "Nothing left";
const goBackTo = (task, since = []) =>
  "Carry on with this request. Part of it may already be done, so look at the screen first" +
  (since.length
    ? `. After it, the person asked for ${since.map((text) => "“" + text + "”").join(", then ")}. That is done. First decide whether the request below still counts. It doesn’t if a later one corrected, changed, replaced or built on it or on its result, such as “bend the line” or “draw a circle” after “draw a straight line”, or if it’s finished. Then do nothing, and answer only “${over}”. If it’s separate work that isn’t finished, go on with it`
    : "") +
  ": " +
  task;
const isOver = (answer) =>
  answer
    .replace(/[“”".!\s]+/g, " ")
    .trim()
    .toLowerCase() === over.toLowerCase();

module.exports = {
  goBackTo,
  isOver,
  Agenda,
  taskCommand,
  corrects,
};
