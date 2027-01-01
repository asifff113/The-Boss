// Work that isn't finished. Someone can ask for something else meanwhile, and TB
// goes back to it afterwards. Progress stays with the task across pauses and restarts.
const { randomUUID } = require("node:crypto");
const most = 20;
const recent = 12;
const continuationTime = 2 * 60 * 60 * 1000;
const recentProgress = 2 * 60 * 1000;

class Task {
  constructor(text, connection, options = {}) {
    this.id = options.id || randomUUID();
    this.text = text;
    this.connection = connection;
    this.window = null;
    this.target = options.target ?? null;
    this.since = Array.isArray(options.since) ? [...options.since] : [];
    this.steps = Array.isArray(options.steps)
      ? options.steps.map((step) => ({ ...step }))
      : [];
    this.pending = Array.isArray(options.pending)
      ? options.pending.map((item) => ({ ...item }))
      : [];
    this.unverified = Math.max(this.pending.length, options.unverified ?? 0);
    this.completed = options.completed ?? 0;
    this.segments = options.segments ?? 0;
    this.savedElapsedMs = Math.max(
      0,
      Math.min(continuationTime, options.elapsedMs ?? 0),
    );
    this.sessionStarted = undefined;
    this.offered = options.offered === true;
    this.recovered = options.recovered === true;
  }
  begin(now = performance.now()) {
    this.started ??= now;
    this.sessionStarted ??= now;
    this.segmentStart = this.completed;
    this.segments++;
  }
  totalElapsed(now = performance.now()) {
    const current =
      this.sessionStarted !== undefined
        ? Math.max(0, now - this.sessionStarted)
        : 0;
    return Math.min(
      continuationTime,
      Math.round(this.savedElapsedMs + current),
    );
  }
  canContinue(now = performance.now()) {
    return (
      this.segments > 0 &&
      this.segments < 180 &&
      this.lastVerified !== undefined &&
      this.totalElapsed(now) < continuationTime &&
      now - this.lastVerified < recentProgress &&
      this.completed - this.segmentStart >= 2 &&
      this.unverified === 0
    );
  }
  noteStep(step) {
    this.steps.push(step);
    if (this.steps.length > recent) this.steps.shift();
  }
  // A sensitive action can reach an app before its outcome is observable.
  // Keep that uncertainty even if later steps fill the recent history.
  dispatch(action, effect, nowMs = Date.now()) {
    const step = {
      id: randomUUID(),
      action,
      effect,
      observed: false,
      at: nowMs,
    };
    this.noteStep(step);
    if (this.pending.length < recent) this.pending.push(step);
    this.unverified++;
    return step;
  }
  rollbackDispatch(dispatch) {
    if (!dispatch || dispatch.observed) return;
    const stepIndex = this.steps.indexOf(dispatch);
    if (stepIndex >= 0) this.steps.splice(stepIndex, 1);
    const pendingIndex = this.pending.findIndex(
      (item) => item === dispatch || (dispatch.id && item.id === dispatch.id),
    );
    if (pendingIndex >= 0) this.pending.splice(pendingIndex, 1);
    if (this.unverified > this.pending.length) this.unverified--;
  }
  verify(action, dispatch, now = performance.now()) {
    if (dispatch) {
      if (dispatch.observed) return;
      dispatch.observed = true;
      const pendingIndex = this.pending.findIndex(
        (item) => item === dispatch || (dispatch.id && item.id === dispatch.id),
      );
      if (pendingIndex >= 0) this.pending.splice(pendingIndex, 1);
      if (this.unverified > this.pending.length) this.unverified--;
    } else this.noteStep({ action, observed: true });
    this.completed++;
    this.lastVerified = now;
  }
  snapshot() {
    return {
      steps: this.steps.map((step) => ({ ...step })),
      pending: this.pending.map((item) => ({ ...item })),
      unverified: this.unverified,
      completed: this.completed,
      lastVerified: this.lastVerified,
    };
  }
  restore(snap) {
    if (!snap) return;
    this.steps = snap.steps.map((step) => ({ ...step }));
    this.pending = snap.pending.map((item) => ({ ...item }));
    this.unverified = snap.unverified;
    this.completed = snap.completed;
    this.lastVerified = snap.lastVerified;
  }
  toJSON(now = performance.now()) {
    return {
      id: this.id,
      text: this.text,
      connection: this.connection ?? "",
      target: this.target ?? null,
      since: this.since.slice(-10),
      steps: this.steps.slice(-recent).map(({ action, effect, observed }) => ({
        action,
        ...(effect ? { effect } : {}),
        observed: observed === true,
      })),
      pending: this.pending
        .slice(-recent)
        .map(({ id, action, effect, at }) => ({
          id,
          action,
          ...(effect ? { effect } : {}),
          observed: false,
          at: at ?? 0,
        })),
      unverified: Math.max(this.pending.length, this.unverified),
      completed: this.completed,
      segments: this.segments,
      elapsedMs: this.totalElapsed(now),
      offered: this.offered === true,
    };
  }
  static fromJSON(data) {
    return new Task(data.text, data.connection, {
      id: data.id,
      target: data.target ?? null,
      since: data.since,
      steps: data.steps,
      pending: data.pending,
      unverified: data.unverified,
      completed: data.completed,
      segments: data.segments,
      elapsedMs: data.elapsedMs,
      offered: data.offered,
      recovered: true,
    });
  }
}

class Agenda {
  constructor() {
    this.clear();
  }
  clear() {
    this.paused = [];
    this.next = [];
  }
  pause(task) {
    this.paused = this.paused.filter((other) => other !== task);
    task.offered = false;
    this.paused.push(task);
    this.paused = this.paused.slice(-most);
  }
  note(text) {
    for (const task of this.paused)
      task.since = [...task.since, text].slice(-10);
  }
  // The latest comes back first.
  get last() {
    return this.paused.at(-1);
  }
  // Reminding someone after every request would be a nuisance. “Carry on” works
  // for as long as the task is kept.
  offer() {
    const task = this.last;
    if (!task || task.offered) return;
    task.offered = true;
    return task;
  }
  resume(task = this.last) {
    if (task === this.last) return this.paused.pop();
  }
  queue(text) {
    if (this.next.length < most) this.next.push({ text });
  }
  get upcoming() {
    return this.next[0];
  }
  following(task) {
    if (task === this.upcoming) return this.next.shift();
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
const pause = /^pause(?: (?:this|the|current|the current) task)?$/i;
const drop =
  /^(?:scratch that|never ?mind|forget (?:it|that|about (?:it|that)|the (?:last|previous|other) (?:task|one))|(?:don't|do not) (?:do|finish) (?:it|that|the (?:last|previous|other) (?:task|one)))$/i;
// What someone wants to happen with the work itself. Only whole sentences count,
// so “Continue to the next page” is still a request.
function taskCommand(text) {
  if (typeof text !== "string") return;
  const words = plain(text);
  const [, following] = after.exec(words) ?? [];
  if (following) return { kind: "after", text: following };
  if (pause.test(words)) return { kind: "pause" };
  if (resume.test(words)) return { kind: "resume" };
  if (drop.test(words)) return { kind: "drop" };
}
// “No, make it green” changes the work that's under way. It isn't another task.
const correction =
  /^(?:no|nope|not|actually|wait|sorry|but|and|also|plus|rather|i (?:mean|meant|said)|(?:make|change|do|put|move|turn) (?:it|that|them|this)|use)\b|\b(?:instead|not that)\b/i;
const sideRequest =
  /^(?:and|also|plus)\s+(?:open|start|launch|show|record|find|play|pause|stop)\b/i;
const corrects = (text) => {
  const words = plain(text);
  return correction.test(words) && !sideRequest.test(words);
};

// Only the AI can tell from the words and the screen whether a later request
// changed the earlier one, as “now bend it” does, or was something else.
const over = "Nothing left";
const stepText = ({ action, effect, observed }) =>
  [action, effect, observed ? "visible change" : "result unconfirmed"]
    .filter(Boolean)
    .join(" / ");
const pendingOutsideSteps = (steps, pending) => {
  const seen = new Set(steps.map((step) => step.id).filter(Boolean));
  return pending.filter((item) => !item.id || !seen.has(item.id));
};
const goBackTo = (
  text,
  { since = [], steps = [], pending = [], unverified = 0 } = {},
  automatic = false,
) => {
  const unresolved = pendingOutsideSteps(steps, pending);
  return (
    "Carry on with this request. Part of it may already be done, so look at the screen first" +
    (automatic
      ? ". This is the same task. Don’t start over or repeat work the screen or the kept results show is already finished. If you can’t tell whether an important step happened, stop and ask"
      : "") +
    (since.length
      ? `. After it, the person asked for ${since.map((text) => "“" + text + "”").join(", then ")}. Those instructions may have changed this task. First decide whether the request below still counts. It doesn’t if a later one corrected, changed, replaced or built on it or on its result, such as “bend the line” or “draw a circle” after “draw a straight line”, or if it’s finished. Then do nothing, and answer only “${over}”. If it’s separate work that isn’t finished, go on with it`
      : "") +
    (steps.length
      ? `. Recent steps reported by TB in order: ${steps.map(stepText).join("; ")}. A visible change after a sensitive action doesn’t prove its final result. Check the current screen and continue from the first unfinished step. Never resend or repeat a sensitive step if you can’t establish that it did not happen; ask the person what happened`
      : "") +
    (unresolved.length
      ? `. Unconfirmed sensitive actions: ${unresolved.map(stepText).join("; ")}`
      : "") +
    (unverified
      ? ". An earlier sensitive action may have reached the app"
      : "") +
    ": " +
    text
  );
};
const inspectUncertain = (text, { steps = [], pending = [] } = {}) => {
  const unresolved = pending.length
    ? pending
    : steps.filter((step) => !step.observed);
  const summary = unresolved.length
    ? ` Unconfirmed actions: ${unresolved.map(stepText).join("; ")}.`
    : "";
  return (
    "Check the visible result of this request without taking any action." +
    " TB restarted before confirming whether an earlier sensitive action finished." +
    summary +
    " Do not send, purchase, delete, or repeat any action. Describe what you can verify on the current screen: " +
    text
  );
};
const isOver = (answer) =>
  answer
    .replace(/[“”".!\s]+/g, " ")
    .trim()
    .toLowerCase() === over.toLowerCase();

module.exports = {
  goBackTo,
  inspectUncertain,
  isOver,
  Agenda,
  Task,
  taskCommand,
  corrects,
};
