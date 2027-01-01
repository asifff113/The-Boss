// What a task is waiting for, and when it may go on. This is only the contract:
// no file, network, clock, timer or window. Nothing in the app uses it yet. The
// rules and tables are in docs/wait-conditions.md.
//
// One rule decides the rest. A wait starts one continuation at most. The claim
// is saved before anything runs, so a claim found again after a restart is an
// unknown outcome. The person or that run's own report closes it. It is never
// run again.

const VERSION = 1;
const LIMITS = {
  bytes: 256 * 1024,
  waits: 50,
  id: 64,
  path: 1024,
  zone: 64,
  // How far ahead a wait may end.
  aheadMs: 366 * 24 * 60 * 60 * 1000,
  // Later than this, nobody can be assumed to be expecting it.
  lateMs: 60 * 1000,
};
const KINDS = ["time", "file", "job"];
const STATES = [
  "waiting",
  "triggered",
  "started",
  "uncertain",
  "done",
  "expired",
  "cancelled",
];
// A task has at most one of these at a time.
const OPEN = new Set(["waiting", "triggered", "started", "uncertain"]);

// Where each event about one wait may take it. A pair that isn't here is
// refused. What happens by itself (time passing, a file, a job) only moves
// “waiting” to “triggered” or “expired”, and “triggered” to “expired”.
const TRANSITIONS = {
  approve: { triggered: ["triggered"] },
  claim: { triggered: ["started"] },
  complete: { started: ["done"], uncertain: ["done"] },
  settle: { uncertain: ["done", "cancelled"] },
  cancel: {
    waiting: ["cancelled"],
    triggered: ["cancelled"],
    started: ["cancelled"],
    uncertain: ["cancelled"],
  },
  forget: { done: [], expired: [], cancelled: [] },
};
const personOnly = new Set(["approve", "settle"]);
// These look at every wait. The others name one.
const observations = new Set(["tick", "arrived", "finished", "away", "ready"]);

// --- Wall-clock time ---

const HOUR = 60 * 60 * 1000;
const dateShape = /^(?!0000)\d{4}-\d{2}-\d{2}$/;
const timeShape = /^([01]\d|2[0-3]):[0-5]\d$/;
const zoneShape = /^[A-Za-z][A-Za-z0-9_+-]*(\/[A-Za-z0-9_+-]+)*$/;

// The wall-clock time as if it were UTC, or null when the date doesn't exist.
function asUtc(date, time) {
  if (!dateShape.test(date) || !timeShape.test(time)) return null;
  const at = Date.parse(`${date}T${time}:00Z`);
  return Number.isNaN(at) || !new Date(at).toISOString().startsWith(date)
    ? null
    : at;
}

// Every instant at which clocks in this zone show this date and time: none when
// the clocks jump over it, two when they go back over it. Returns null when the
// date, time or zone isn't one. The computer's own zone is never read.
function timesFor(date, time, zone) {
  const wanted = asUtc(date, time);
  if (wanted === null || typeof zone !== "string") return null;
  if (zone.length > LIMITS.zone || !zoneShape.test(zone)) return null;
  let format;
  try {
    format = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
  } catch {
    return null;
  }
  const offset = (instant) => {
    const part = Object.fromEntries(
      format.formatToParts(instant).map(({ type, value }) => [type, +value]),
    );
    const shown = Date.UTC(
      part.year,
      part.month - 1,
      part.day,
      part.hour,
      part.minute,
      part.second,
    );
    return shown - instant;
  };
  // A change of offset near this time shows up a day and a half to either side.
  const offsets = new Set(
    [-36, 0, 36].map((hours) => offset(wanted + hours * HOUR)),
  );
  return [...offsets]
    .map((value) => wanted - value)
    .filter((instant) => offset(instant) === wanted - instant)
    .sort((a, b) => a - b);
}

// --- The shape of saved state and events ---

// Each check returns where the problem is, or null.
const when = (test) => (value, at) => (test(value) ? null : at);
const maybe = (check) => (value, at) =>
  value === null ? null : check(value, at);
const isObject = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const record = (fields) => (value, at) => {
  if (!isObject(value)) return at;
  const extra = Object.keys(value).find((key) => !Object.hasOwn(fields, key));
  if (extra !== undefined) return `${at}.${extra.slice(0, LIMITS.id)}`;
  for (const [key, check] of Object.entries(fields)) {
    const found = Object.hasOwn(value, key)
      ? check(value[key], `${at}.${key}`)
      : `${at}.${key}`;
    if (found) return found;
  }
  return null;
};
const oneOf = (values) => when((value) => values.includes(value));
const flag = oneOf([true, false]);
const instant = when(
  (value) => Number.isSafeInteger(value) && value >= 0 && value <= 8.64e15,
);
const text = (most, test) =>
  when(
    (value) =>
      typeof value === "string" &&
      value.length > 0 &&
      value.length <= most &&
      test(value),
  );
const id = text(LIMITS.id, (value) =>
  /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value),
);

// A full path to one file on this computer. It is only ever compared and shown.
// Network and device paths are refused: merely looking at one can send the
// account's credentials to another computer.
function localFile(value) {
  // No control characters, and nothing that reorders how a name reads.
  if (
    !value.isWellFormed() ||
    /[\p{Cc}\u202a-\u202e\u2066-\u2069]/u.test(value)
  )
    return false;
  const windows = /^[A-Za-z]:[\\/]/.test(value);
  // Windows reads “/\\server” as a network path, so no backslash there.
  if (!windows && (!value.startsWith("/") || value.includes("\\")))
    return false;
  const parts = value.slice(windows ? 3 : 1).split(windows ? /[\\/]/ : "/");
  return parts.every(
    (part) =>
      part !== "" &&
      part !== "." &&
      part !== ".." &&
      !(
        windows &&
        (/[<>:"|?*]/.test(part) ||
          /[. ]$/.test(part) ||
          /^(con|prn|aux|nul|com\d|lpt\d) *(\.|$)/i.test(part))
      ),
  );
}
const filePath = text(LIMITS.path, localFile);

const byKind = (kinds) => (value, at) =>
  isObject(value) && Object.hasOwn(kinds, value.kind)
    ? record({ kind: oneOf(KINDS), ...kinds[value.kind] })(value, at)
    : `${at}.kind`;
const wall = {
  date: text(10, (value) => dateShape.test(value)),
  time: text(5, (value) => timeShape.test(value)),
  zone: text(LIMITS.zone, (value) => zoneShape.test(value)),
  fold: maybe(oneOf(["earlier", "later"])),
};
const askedKind = byKind({
  time: wall,
  file: { path: filePath },
  job: { jobId: id },
});
// Whoever asks may leave “fold” out.
const checkAsked = (value, at) =>
  askedKind(value?.kind === "time" ? { fold: null, ...value } : value, at);
const checkStored = byKind({
  time: { ...wall, at: instant },
  file: { path: filePath },
  job: { jobId: id },
});
const checkWait = record({
  waitId: id,
  taskId: id,
  // Whether going on could change something outside TB.
  external: flag,
  condition: checkStored,
  createdAt: instant,
  expiresAt: instant,
  state: oneOf(STATES),
  triggeredAt: maybe(instant),
  // TB got to it too late to assume that anyone expects it now.
  late: flag,
  approvedAt: maybe(instant),
  claimId: maybe(id),
  succeeded: maybe(flag),
});
const checkState = record({
  version: oneOf([VERSION]),
  // True from a restart or “away” until “ready”.
  reconciling: flag,
  waits: (value, at) => {
    if (!Array.isArray(value) || value.length > LIMITS.waits) return at;
    for (const [index, item] of value.entries()) {
      const found = checkWait(item, `${at}[${index}]`);
      if (found) return found;
    }
    return null;
  },
});

const EVENTS = {
  add: {
    waitId: id,
    taskId: id,
    external: flag,
    expiresAt: instant,
    condition: checkAsked,
  },
  tick: {},
  arrived: { path: filePath },
  finished: { jobId: id, succeeded: flag },
  away: {},
  ready: {},
  approve: { waitId: id },
  claim: { waitId: id, claimId: id },
  complete: { waitId: id, claimId: id },
  settle: { waitId: id, outcome: oneOf(["done", "dropped"]) },
  cancel: { waitId: id },
  forget: { waitId: id },
};

// Whether the parts of one wait can be true together.
function consistent(wait) {
  const { state, condition, triggeredAt, approvedAt, claimId } = wait;
  const triggered = triggeredAt !== null;
  const claimed = claimId !== null;
  const fits = {
    waiting: !triggered && !claimed,
    triggered: triggered && !claimed,
    started: triggered && claimed,
    uncertain: triggered && claimed,
    done: triggered && claimed,
    expired: !claimed,
    cancelled: triggered || !claimed,
  };
  if (!fits[state]) return false;
  if (state === "waiting" && wait.late) return false;
  if (
    approvedAt !== null &&
    (!wait.external || !wait.late || !triggered || state === "expired")
  )
    return false;
  // A late external continuation never starts without the person's answer.
  if (claimed && wait.external && wait.late && approvedAt === null)
    return false;
  if ((wait.succeeded !== null) !== (condition.kind === "job" && triggered))
    return false;
  if (wait.expiresAt <= wait.createdAt) return false;
  if (wait.expiresAt - wait.createdAt > LIMITS.aheadMs) return false;
  if (condition.kind !== "time") return true;
  const asWritten = asUtc(condition.date, condition.time);
  // No zone is more than a day from UTC. The zone rules themselves may have
  // changed since, so they aren't applied again.
  return (
    asWritten !== null &&
    Math.abs(condition.at - asWritten) <= 24 * HOUR &&
    condition.at > wait.createdAt &&
    condition.at < wait.expiresAt
  );
}

// The first reason this can't be a list of waits, or null.
function problem(state) {
  const where = checkState(state, "state");
  if (where) return { reason: "invalid_field", where };
  const waits = new Set();
  const claims = new Set();
  const tasks = new Set();
  for (const wait of state.waits) {
    const where = wait.waitId;
    if (waits.has(wait.waitId)) return { reason: "repeated_wait", where };
    waits.add(wait.waitId);
    if (wait.claimId !== null) {
      if (claims.has(wait.claimId)) return { reason: "claim_reused", where };
      claims.add(wait.claimId);
    }
    if (OPEN.has(wait.state)) {
      if (tasks.has(wait.taskId))
        return { reason: "task_already_waiting", where };
      tasks.add(wait.taskId);
    }
    if (!consistent(wait)) return { reason: "inconsistent", where };
  }
  return null;
}

// --- Creating, saving and loading ---

const create = () => ({ version: VERSION, reconciling: false, waits: [] });

// Throws instead of writing something that couldn't be read again.
function serialize(state) {
  const found = problem(state);
  if (found) throw Error(`Wait conditions: ${found.reason} at ${found.where}`);
  const saved = JSON.stringify(state);
  if (Buffer.byteLength(saved) > LIMITS.bytes)
    throw Error("Wait conditions: oversized");
  return saved;
}

// TB couldn't watch for a while. What was due and not started is late, and an
// answer given before is asked for again.
function missed(wait) {
  if (wait.state === "triggered")
    Object.assign(wait, { late: true, approvedAt: null });
}

// The only way to get saved waits back, and it means TB has just started. A
// claim may have been acted on, so it comes back as an unknown outcome.
function load(saved) {
  const refuse = (reason, where) => ({ ok: false, reason, where, state: null });
  if (typeof saved !== "string") return refuse("not_json");
  if (Buffer.byteLength(saved) > LIMITS.bytes) return refuse("oversized");
  let state;
  try {
    state = JSON.parse(saved);
  } catch {
    return refuse("not_json");
  }
  if (!isObject(state)) return refuse("invalid_field", "state");
  if (state.version !== VERSION) return refuse("unknown_version");
  const found = problem(state);
  if (found) return refuse(found.reason, found.where);
  state.reconciling = true;
  for (const wait of state.waits) {
    if (wait.state === "started") wait.state = "uncertain";
    missed(wait);
  }
  return { ok: true, state };
}

// --- Events ---

// Close to now on either side, so a clock that jumped doesn't count.
const fresh = (at, now) => Math.abs(now - at) <= LIMITS.lateMs;
const answered = (wait, now) =>
  wait.approvedAt !== null && fresh(wait.approvedAt, now);
// Whether starting this wait now needs an answer that the person hasn't given.
const needsPerson = (wait, now) =>
  wait.external &&
  (wait.late || !fresh(wait.triggeredAt, now)) &&
  !answered(wait, now);

// What time alone does to one wait.
function pass(wait, now, reconciling) {
  if (wait.state !== "waiting" && wait.state !== "triggered") return;
  const { condition } = wait;
  const due = condition.kind === "time" && now >= condition.at;
  if (now >= wait.expiresAt) {
    wait.late ||= reconciling || (wait.state === "waiting" && due);
    wait.state = "expired";
    wait.approvedAt = null;
  } else if (wait.state === "triggered") {
    // Left too long, for instance because the computer slept.
    wait.late ||= !fresh(wait.triggeredAt, now);
  } else if (due) {
    wait.state = "triggered";
    wait.triggeredAt = now;
    wait.late = reconciling || !fresh(condition.at, now);
  }
}

const matches = {
  arrived: ({ condition }, event) =>
    condition.kind === "file" && condition.path === event.path,
  finished: ({ condition }, event) =>
    condition.kind === "job" && condition.jobId === event.jobId,
};

// One look at every wait. Time is applied first, so that an event which comes
// after the end can't start anything.
function observe(state, event) {
  const { type, now } = event;
  const next = structuredClone(state);
  const triggered = [];
  const expired = [];
  if (type === "away") next.reconciling = true;
  for (const wait of next.waits) {
    const before = wait.state;
    pass(wait, now, next.reconciling);
    if (wait.state === "waiting" && matches[type]?.(wait, event)) {
      wait.state = "triggered";
      wait.triggeredAt = now;
      wait.late = next.reconciling;
      if (type === "finished") wait.succeeded = event.succeeded;
    }
    if (type === "away") missed(wait);
    if (wait.state === before) continue;
    (wait.state === "expired" ? expired : triggered).push(wait.waitId);
  }
  if (type === "ready") next.reconciling = false;
  // A repeat, or nothing that anyone was waiting for.
  if (JSON.stringify(next) === JSON.stringify(state))
    return { ok: false, reason: "no_change", state };
  const found = problem(next);
  return found
    ? { ok: false, ...found, state }
    : { ok: true, state: next, triggered, expired };
}

// Builds the saved condition, or says why it can't.
function settleTime(asked, now, expiresAt) {
  const times = timesFor(asked.date, asked.time, asked.zone);
  if (!times) return { reason: "unknown_time_or_zone" };
  if (!times.length) return { reason: "no_such_time" };
  const twice = times.length > 1;
  if (twice && !asked.fold) return { reason: "repeated_time" };
  const at = times[twice && asked.fold === "later" ? 1 : 0];
  if (at <= now) return { reason: "in_the_past" };
  if (at >= expiresAt) return { reason: "expires_before_due" };
  return { condition: { ...asked, fold: twice ? asked.fold : null, at } };
}

function add(state, event) {
  const refuse = (reason) => ({ ok: false, reason, state });
  const { now, waitId, taskId, external, expiresAt } = event;
  if (state.waits.some((wait) => wait.waitId === waitId))
    return refuse("repeated_wait");
  if (
    state.waits.some((wait) => wait.taskId === taskId && OPEN.has(wait.state))
  )
    return refuse("task_already_waiting");
  if (state.waits.length >= LIMITS.waits) return refuse("too_many_waits");
  if (expiresAt <= now) return refuse("already_expired");
  if (expiresAt - now > LIMITS.aheadMs) return refuse("too_far_ahead");
  let { condition } = event;
  if (condition.kind === "time") {
    const made = settleTime(condition, now, expiresAt);
    if (made.reason) return refuse(made.reason);
    condition = made.condition;
  }
  const next = structuredClone(state);
  next.waits.push({
    waitId,
    taskId,
    external,
    condition,
    createdAt: now,
    expiresAt,
    state: "waiting",
    triggeredAt: null,
    late: false,
    approvedAt: null,
    claimId: null,
    succeeded: null,
  });
  const found = problem(next);
  return found ? { ok: false, ...found, state } : { ok: true, state: next };
}

// Each one edits a copy and returns why it can't, if it can't.
const handlers = {
  approve({ wait, event }) {
    const { now } = event;
    if (now >= wait.expiresAt) return "expired";
    if (answered(wait, now)) return "duplicate";
    if (!needsPerson(wait, now)) return "nothing_to_approve";
    wait.late = true;
    wait.approvedAt = now;
  },
  // The one permission to run. Save before acting on it.
  claim({ next, wait, event }) {
    const { now, claimId } = event;
    if (next.reconciling) return "not_ready";
    if (now >= wait.expiresAt) return "expired";
    if (needsPerson(wait, now)) return "needs_person";
    if (next.waits.some((other) => other.claimId === claimId))
      return "claim_reused";
    wait.state = "started";
    wait.claimId = claimId;
  },
  complete({ wait, event }) {
    if (event.claimId !== wait.claimId) return "other_claim";
    wait.state = "done";
  },
  settle({ wait, event }) {
    wait.state = event.outcome === "done" ? "done" : "cancelled";
  },
  cancel({ wait, event }) {
    // What may have run is only closed by the person.
    if (wait.claimId !== null && event.by !== "person")
      return "person_required";
    wait.state = "cancelled";
  },
  forget({ next, wait }) {
    next.waits.splice(next.waits.indexOf(wait), 1);
  },
};

// A private copy, so nobody can edit a state from outside. Undefined when it
// isn't plain data.
function plain(value) {
  try {
    return JSON.parse(JSON.stringify(value));
  } catch {
    return undefined;
  }
}

// Returns { ok: true, state } with a new state, or { ok: false, reason, state }
// with the very same state that came in.
function apply(state, input) {
  const refuse = (reason, where) => ({ ok: false, reason, where, state });
  const event = plain(input);
  if (!isObject(event)) return refuse("invalid_event");
  const { type, by } = event;
  if (!Object.hasOwn(EVENTS, type)) return refuse("unknown_event");
  if (by !== "person" && by !== "runner") return refuse("unknown_source");
  if (personOnly.has(type) && by !== "person") return refuse("person_required");
  const where = record({
    type: oneOf([type]),
    by: oneOf([by]),
    now: instant,
    ...EVENTS[type],
  })(event, "event");
  if (where) return refuse("invalid_event", where);
  if (observations.has(type)) return observe(state, event);
  if (type === "add") return add(state, event);

  const next = structuredClone(state);
  const wait = next.waits.find((item) => item.waitId === event.waitId);
  if (!wait) return refuse("unknown_wait");
  if (!Object.hasOwn(TRANSITIONS[type], wait.state)) {
    if (type === "claim" && wait.claimId !== null)
      return refuse("already_claimed");
    const repeat =
      (type === "complete" &&
        wait.state === "done" &&
        wait.claimId === event.claimId) ||
      (type === "cancel" && wait.state === "cancelled");
    return refuse(repeat ? "duplicate" : "not_allowed");
  }
  const reason = handlers[type]({ next, wait, event });
  if (reason) return refuse(reason);
  const found = problem(next);
  return found ? refuse(found.reason, found.where) : { ok: true, state: next };
}

// --- What to do next ---

function advise(state, wait, now) {
  switch (wait.state) {
    case "waiting":
      return ["nothing", "waiting"];
    case "triggered":
      if (now >= wait.expiresAt) return ["nothing", "expired"];
      if (needsPerson(wait, now)) return ["ask", "became_due_late"];
      return state.reconciling ? ["nothing", "not_ready"] : ["claim", "ready"];
    case "started":
      return ["nothing", "running"];
    case "uncertain":
      return ["ask", "outcome_unknown"];
    case "expired":
      return ["nothing", wait.late ? "expired_unseen" : "expired"];
    default:
      return ["nothing", wait.state];
  }
}

// One answer for every wait, oldest first. Only “claim” may lead to a
// continuation, and only through claim and a save.
function recover(state, now) {
  return state.waits.map((wait) => {
    const [action, reason] = advise(state, wait, now);
    const { waitId, taskId, late } = wait;
    return { waitId, taskId, state: wait.state, late, action, reason };
  });
}

// When to send the next “tick”, or null when no time matters. Nothing needs to
// run before then: files and jobs report themselves.
function nextLook(state, now) {
  let next = null;
  for (const { state: at, condition, expiresAt } of state.waits) {
    let look = null;
    if (at === "waiting")
      look = condition.kind === "time" ? condition.at : expiresAt;
    else if (at === "triggered") look = expiresAt;
    if (look !== null && (next === null || look < next)) next = look;
  }
  return next === null ? null : Math.max(next, now);
}

// What the caller should be listening for.
function watching(state) {
  return state.waits
    .filter((wait) => wait.state === "waiting")
    .filter((wait) => wait.condition.kind !== "time")
    .map(({ waitId, condition }) => ({ waitId, ...condition }));
}

module.exports = {
  KINDS,
  LIMITS,
  STATES,
  TRANSITIONS,
  VERSION,
  apply,
  create,
  load,
  nextLook,
  recover,
  serialize,
  timesFor,
  watching,
};
