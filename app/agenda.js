// Work that isn't finished. Someone can ask for something else meanwhile, and TB
// goes back to it afterwards. Progress stays with the task across pauses and restarts.
const { randomUUID } = require("node:crypto");
const { withoutCommandPrefix } = require("./commands");
const most = 20;
const recent = 12;
const continuationTime = 2 * 60 * 60 * 1000;
const recentProgress = 2 * 60 * 1000;

class Task {
  constructor(text, connection, options = {}) {
    this.id = options.id || randomUUID();
    this.text = text;
    // The title the person gave it, only for TB's own list.
    if (options.name) this.name = options.name;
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
    // Sensitive actions that visibly changed the app. That counts as progress
    // here, but it doesn't prove that a message arrived or an order went through.
    this.sent = Array.isArray(options.sent)
      ? options.sent.map((item) => ({ ...item }))
      : [];
    this.completed = options.completed ?? 0;
    this.segments = options.segments ?? 0;
    this.savedElapsedMs = Math.max(
      0,
      Math.min(continuationTime, options.elapsedMs ?? 0),
    );
    this.sessionStarted = undefined;
    this.offered = options.offered === true;
    this.recovered = options.recovered === true;
    // After a restart nobody here saw what became of them.
    this.unsettled = this.recovered && this.sent.length > 0;
    // Whether the person was shown a read-only check of them since.
    this.inspected = false;
  }
  // Saved for its turn, but nothing of it reached an AI or an app.
  get unstarted() {
    return (
      !this.segments &&
      !this.completed &&
      !this.steps.length &&
      !this.target &&
      !this.unverified &&
      !this.needsCheck
    );
  }
  // Whether TB may only look until the person has settled an earlier action.
  get needsCheck() {
    return (
      this.recovered &&
      (this.unsettled || this.unverified > 0 || this.pending.length > 0)
    );
  }
  // Only for the person's own “carry on” after they saw the check. A model's
  // answer, a timer or a visible change must never call this.
  settle() {
    if (!this.needsCheck || !this.inspected) return false;
    for (const step of this.steps) if (step.effect) step.checked = true;
    this.pending = [];
    this.sent = [];
    this.unverified = 0;
    this.unsettled = this.inspected = false;
    return true;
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
    this.inspected = false;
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
      this.sent = [...this.sent, dispatch].slice(-recent);
    } else this.noteStep({ action, observed: true });
    this.completed++;
    this.lastVerified = now;
  }
  snapshot() {
    return {
      steps: this.steps.map((step) => ({ ...step })),
      pending: this.pending.map((item) => ({ ...item })),
      sent: this.sent.map((item) => ({ ...item })),
      unverified: this.unverified,
      completed: this.completed,
      lastVerified: this.lastVerified,
    };
  }
  restore(snap) {
    if (!snap) return;
    this.steps = snap.steps.map((step) => ({ ...step }));
    this.pending = snap.pending.map((item) => ({ ...item }));
    this.sent = snap.sent.map((item) => ({ ...item }));
    this.unverified = snap.unverified;
    this.completed = snap.completed;
    this.lastVerified = snap.lastVerified;
  }
  toJSON(now = performance.now()) {
    return {
      id: this.id,
      text: this.text,
      ...(this.name ? { name: this.name } : {}),
      connection: this.connection ?? "",
      target: this.target ?? null,
      since: this.since.slice(-10),
      steps: this.steps
        .slice(-recent)
        .map(({ action, effect, observed, checked }) => ({
          action,
          ...(effect ? { effect } : {}),
          observed: observed === true,
          ...(checked ? { checked: true } : {}),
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
      sent: this.sent.map(({ id, action, effect, at }) => ({
        id,
        action,
        ...(effect ? { effect } : {}),
        observed: true,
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
      name: data.name,
      target: data.target ?? null,
      since: data.since,
      steps: data.steps,
      pending: data.pending,
      sent: data.sent,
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
  // Whether there's a place for this one without dropping another.
  fits(task) {
    return this.paused.includes(task) || this.paused.length < most;
  }
  // Nothing is dropped to make room. Whoever adds a task checks `fits` first.
  pause(task) {
    this.paused = this.paused.filter((other) => other !== task);
    task.offered = false;
    this.paused.push(task);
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
  // Takes a paused task out from any place. The others keep their order.
  take(id) {
    const at = this.paused.findIndex((task) => task.id === id);
    if (at >= 0) return this.paused.splice(at, 1)[0];
  }
  // False when the queue is full. `after` is the ID of a task to wait for.
  queue(text, after) {
    if (this.next.length >= most) return false;
    const item = { id: randomUUID(), text, ...(after ? { after } : {}) };
    let at = this.next.length;
    // Right behind a queued task, and whatever already waits for it.
    if (this.next.some((other) => other.id === after))
      at =
        1 +
        this.next.findLastIndex(
          (other) => other.id === after || other.after === after,
        );
    this.next.splice(at, 0, item);
    return true;
  }
  waits(item) {
    return (
      !!item.after &&
      [...this.paused, ...this.next].some((other) => other.id === item.after)
    );
  }
  get upcoming() {
    return this.next.find((item) => !this.waits(item));
  }
  following(task) {
    if (task && task === this.upcoming)
      return this.next.splice(this.next.indexOf(task), 1)[0];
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
// Asking what is unfinished. “Show tasks in Jira” is still a request.
const list =
  /^(?:(?:show|list)(?: me)?(?: (?:all )?my| the)? (?:tasks|task list)|(?:what|which) tasks are (?:waiting|paused|queued|pending))(?:,? please)?\??$/i;
// What someone wants to happen with the work itself. Only whole sentences count,
// so “Continue to the next page” is still a request.
function taskCommand(text) {
  if (typeof text !== "string") return;
  const words = plain(text);
  const [, following] = after.exec(words) ?? [];
  // A list only reads, so it never waits in the queue.
  if (list.test(withoutCommandPrefix(following ?? words)))
    return { kind: "list" };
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
const stepText = ({ action, effect, observed, checked }) =>
  [
    action,
    effect,
    checked
      ? "checked by the person"
      : observed
        ? "visible change"
        : "result unconfirmed",
  ]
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
    (steps.some((step) => step.checked)
      ? ". The person looked at the steps marked as checked after a restart and chose to carry on. Treat them as done and never repeat them. If the screen shows otherwise, ask the person"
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
const inspectUncertain = (
  text,
  { steps = [], pending = [], sent = [] } = {},
) => {
  const known = [...sent, ...pending];
  const unresolved = known.length
    ? known
    : steps.filter((step) => !step.observed && !step.checked);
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

// A short name for a task, taken from what was asked.
const longestTitle = 48;
function taskTitle(text) {
  const words = withoutCommandPrefix(
    // No formatting, and no link that the cut could send elsewhere.
    String(text)
      .replaceAll("**", "")
      .replaceAll("https://", "")
      .replace(/\s+/g, " ")
      .trim(),
  ).replace(/[.!?…。]+$/u, "");
  // Whole characters, so that an emoji isn’t cut in half.
  let title = Array.from(words);
  if (title.length > longestTitle) {
    const cut = title.slice(0, longestTitle - 1);
    const space = cut.lastIndexOf(" ");
    title = [...(space >= longestTitle / 2 ? cut.slice(0, space) : cut), "…"];
  }
  return title.join("").replace(/^\p{Ll}/u, (letter) => letter.toUpperCase());
}

// A name for each task, in the order “show tasks” lists them: the current one,
// paused ones latest first, then the queue. Equal names get numbers.
function titledTasks({ active, paused = [], next = [] }) {
  const entries = [
    ...(active ? [{ item: active, where: "current" }] : []),
    ...[...paused].reverse().map((item) => ({ item, where: "paused" })),
    ...next.map((item) => ({ item, where: "queued" })),
  ];
  const names = entries.map(({ item }) => item.name ?? taskTitle(item.text));
  const total = new Map();
  for (const name of names) {
    const key = name.toLowerCase();
    total.set(key, (total.get(key) ?? 0) + 1);
  }
  const seen = new Map();
  return entries.map((entry, i) => {
    const key = names[i].toLowerCase();
    if (total.get(key) < 2) return { ...entry, title: names[i] };
    const number = (seen.get(key) ?? 0) + 1;
    seen.set(key, number);
    return { ...entry, title: names[i] + " (" + number + ")" };
  });
}

// A title someone typed, or nothing if there's nothing to read in it.
function givenTitle(text) {
  const title = taskTitle(text);
  return allWords(title).length ? title : undefined;
}

// Naming a task, as in “resume invoices” or “queue email Sam after reports”.
// Only whole sentences, and only the task list can say whether they mean one.
const verbs =
  "(?:resume|continue with|continue|carry on with|go back to|get back to|return to)";
const resumeNamed = new RegExp("^(" + verbs + ") (.+)$", "i");
const queueAfter = /^queue (.+) after (.+)$/i;
const afterNamed =
  /^(?:after|when|once) ((?:the|my) .*?\b(?:task|job))(?: is (?:done|finished))?,? (?:then )?(.+)$/i;
const renameNamed =
  /^(?:rename|retitle) (.+? (?:task|job)|(?:(?:the|my|this|that) )?(?:task|job) .+?) to (.+)$/i;
const thisOne =
  /^(?:this|that|it|(?:this|that|the|my) (?:current )?(?:task|job|one))$/i;
const article = /^(?:(?:the|my|that) )+/i;
const filler = new Set(
  (
    "a an the my your this that these those it its them there here me you " +
    "about for to with of on in at and or please task job one"
  ).split(" "),
);
const allWords = (text) =>
  text
    .normalize("NFKC")
    .toLowerCase()
    .match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
const nameWords = (text) => allWords(text).filter((word) => !filler.has(word));
const wholeName = (text) => allWords(text.replace(article, "")).join(" ");
const sameWord = (a, b) => a === b || a === b + "s" || b === a + "s";

// “The invoices task” and “the task about invoices” can only mean a task.
function spokenName(phrase) {
  let name = phrase;
  let explicit = false;
  const about =
    /^(?:(?:the|my|that) )?(?:task|job) (?:about|for|to|with) (.+)$/i;
  const suffix = /^(.+?) (task|job|one)$/i.exec(name);
  if (about.test(name)) {
    name = about.exec(name)[1];
    explicit = true;
  } else if (suffix) {
    name = suffix[1];
    explicit = suffix[2].toLowerCase() !== "one";
  }
  name = name.replace(article, "");
  if (nameWords(name).length) return { name, explicit };
}
function namedTask(text) {
  if (typeof text !== "string" || taskCommand(text)) return;
  const words = withoutCommandPrefix(plain(text));
  const resumed = resumeNamed.exec(words);
  if (resumed) {
    const named = spokenName(resumed[2]);
    const back = /^(?:go|get|return)/i.test(resumed[1]);
    return named && { kind: "resume", ...named, back };
  }
  const renamed = renameNamed.exec(words);
  if (renamed) {
    const [, phrase, title] = renamed;
    const command = { kind: "rename", title, explicit: true };
    if (thisOne.test(phrase))
      return { ...command, name: phrase, current: true };
    const named = spokenName(phrase);
    return (
      named && { ...command, name: named.name.replace(/^(?:task|job) /i, "") }
    );
  }
  const queued = queueAfter.exec(words);
  // “Queue … after this one” means the work under way.
  const current = !!queued && thisOne.test(queued[2]);
  const behind = !queued && afterNamed.exec(words);
  if (!queued && !behind) return;
  const phrase = queued ? queued[2] : behind[1];
  // TB answers about a queue, even if the name says nothing.
  const named =
    (!current && spokenName(phrase)) ||
    (queued && { name: phrase, explicit: true });
  const request = queued ? queued[1] : behind[2];
  return (
    named && {
      kind: "queue",
      // “Queue this after reports” doesn’t say what.
      text: /^(?:this|that|it)$/i.test(request) ? undefined : request,
      ...named,
      ...(current ? { current } : {}),
    }
  );
}

// The tasks with every word of the name. A whole listed name wins.
function findTasks(entries, name) {
  const whole = entries.filter(
    (entry) => wholeName(entry.title) === wholeName(name),
  );
  if (whole.length === 1) return whole;
  const wanted = nameWords(name);
  if (!wanted.length) return [];
  return entries.filter(({ item }) => {
    const has = nameWords(item.text + " " + (item.name ?? ""));
    return wanted.every((word) => has.some((other) => sameWord(word, other)));
  });
}

// The answer to “which one?”. Nothing for words that aren’t an answer.
const ordinals = "first second third fourth fifth sixth seventh eighth".split(
  " ",
);
function pickTask(text, choices) {
  let words = withoutCommandPrefix(plain(text)).replace(/^after /i, "");
  const verb = new RegExp("^" + verbs + " ", "i").exec(words);
  if (verb) words = words.slice(verb[0].length);
  words = words.replace(article, "");
  const whole = choices.filter(
    (entry) => wholeName(entry.title) === wholeName(words),
  );
  if (whole.length) return whole;
  const counted = new RegExp(
    "^(?:number )?(\\d{1,2})$|^(" + ordinals.join("|") + ")(?: one| task)?$",
    "i",
  ).exec(words);
  if (counted) {
    const number = counted[1]
      ? Number(counted[1])
      : ordinals.indexOf(counted[2].toLowerCase()) + 1;
    // The place in the list TB showed, whatever the names are.
    return choices.slice(number - 1, number);
  }
  // “The Sam one” narrows the choice down.
  const suffix = /^(.+?) (?:one|task|job)$/i.exec(words);
  if (!suffix && !verb) return;
  const matches = findTasks(choices, suffix ? suffix[1] : words);
  if (matches.length) return matches;
}

// What “show tasks” says: the current task, paused ones latest first, and the
// queue in the order it runs. It only reads. `saved` means the tasks wait for an
// answer after a restart.
function listTasks(
  { active, running, paused = [], next = [], saved, connection },
  tr,
) {
  const held = [...paused].reverse();
  if (!active && !held.length && !next.length)
    return tr(
      "TB has no unfinished tasks. It can keep {most} paused and {most} queued.",
      { most },
    );
  const entries = titledTasks({ active, paused, next });
  const titles = entries.map((entry) => entry.title);
  // Queued work that waits for a task starts once that one is done.
  const blocker = (item) =>
    item.after && entries.find((entry) => entry.item.id === item.after);
  const ready = next.filter((item) => !blocker(item));
  const needsCheck = (task) =>
    task.needsCheck || task.unverified > 0 || task.pending.length > 0;
  // A visible change isn’t proof that the step worked.
  const progress = (task) =>
    [
      task.completed === 0
        ? tr("No visible changes yet")
        : task.completed === 1
          ? tr("1 visible change")
          : tr("{count} visible changes", { count: task.completed }),
      needsCheck(task) && tr("A sensitive action needs checking"),
    ]
      .filter(Boolean)
      .join(" · ");
  const otherConnection = (task) =>
    connection !== undefined && task.connection !== connection;
  const switchBack = () =>
    tr("Switch back to the AI or model it started with to carry it on.");
  // After a restart, “Carry on” starts with one task, and the rest wait.
  const first = active ?? held[0] ?? next[0];
  const afterRestart = (item) =>
    item !== first
      ? tr("Stays saved if you choose “Carry on”.")
      : item.connection !== undefined && otherConnection(item)
        ? switchBack()
        : tr("“Carry on” starts here.");
  const line = (item, title, status, done, then) =>
    "- **" + title + "** · " + status + " · " + done + ". " + then;
  let index = 0;
  const sections = [];
  if (saved)
    sections.push(
      tr("Saved before TB closed. Nothing runs until you answer the question."),
    );
  if (active) {
    const status = saved ? tr("Saved") : running ? tr("Working") : tr("Paused");
    const then = saved
      ? afterRestart(active)
      : running
        ? tr("TB goes on until it’s done.")
        : otherConnection(active)
          ? switchBack()
          : tr("Say “carry on” to go back to it.");
    sections.push(
      "**" + tr("Current") + "**",
      line(active, titles[index++], status, progress(active), then),
    );
  }
  sections.push(
    "**" +
      tr("Paused") +
      "** · " +
      tr("{count} of {most}", {
        count: held.length,
        most,
      }),
  );
  // What TB does once it’s free: the queue first, then the latest paused.
  held.forEach((task, i) => {
    const status = saved ? tr("Saved") : tr("Paused");
    const then = saved
      ? afterRestart(task)
      : otherConnection(task)
        ? switchBack()
        : needsCheck(task)
          ? tr("TB asks before going back to it.")
          : i
            ? tr("Comes back after “{task}”.", { task: titles[index - 1] })
            : ready.length
              ? tr("Comes back after the queued tasks.")
              : active
                ? tr("Comes back after the current task.")
                : tr("Comes back after your next request, or say “carry on”.");
    sections.push(line(task, titles[index++], status, progress(task), then));
  });
  sections.push(
    "**" +
      tr("Queued") +
      "** · " +
      tr("{count} of {most}", {
        count: next.length,
        most,
      }),
  );
  next.forEach((item) => {
    const status = saved ? tr("Saved") : tr("Queued");
    const behind = blocker(item);
    const before = ready[ready.indexOf(item) - 1];
    const first = behind
      ? behind.title
      : before && entries.find((entry) => entry.item === before).title;
    const then = saved
      ? afterRestart(item)
      : first
        ? tr("Starts after “{task}”.", { task: first })
        : running
          ? tr("Starts when the current task is done.")
          : tr("Starts after the next request TB finishes.");
    sections.push(line(item, titles[index++], status, tr("Not started"), then));
  });
  return sections.join("\n");
}

module.exports = {
  most,
  findTasks,
  givenTitle,
  namedTask,
  pickTask,
  titledTasks,
  listTasks,
  taskTitle,
  goBackTo,
  inspectUncertain,
  isOver,
  Agenda,
  Task,
  taskCommand,
  corrects,
};
