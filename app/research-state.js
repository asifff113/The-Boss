// What TB knows about a research project, and what it may do next. This is only
// the contract: no file, network, clock or window. Nothing in the app uses it
// yet. The rules and tables are in docs/research-state.md.
//
// One rule decides the rest. Once TB may have sent a prompt, only a receipt, the
// sent message itself or the person can say what happened. Until then TB may
// look, and it may ask, but it never sends that prompt again.
const { createHash } = require("node:crypto");

// 2 counts the Pauses, blocks and findings that the person answers. Nothing was
// ever saved as 1 outside the tests, so 1 is refused instead of guessing which
// answer it was waiting for.
const VERSION = 2;
const LIMITS = {
  bytes: 4 * 1024 * 1024,
  rows: 40,
  // In the whole project.
  revisions: 200,
  // For one revision. After that it needs a correction.
  attempts: 4,
  inputs: 20,
  pages: 50,
  unresolved: 8,
  id: 64,
  label: 120,
  proof: 256,
  reason: 200,
};
const MODES = ["Deep Research", "Search", "Chat"];
const STATES = [
  "planned",
  "approved",
  "intent_recorded",
  "uncertain",
  "submitted",
  "collected",
  "verified",
  "skipped",
  "blocked",
  "cancelled",
];
const PROOFS = ["providerReceipt", "messageIdentity"];

// Where each event may take a row revision. A pair that isn't here is refused.
// For “revise” this is the old revision. The new one starts as planned.
const TRANSITIONS = {
  revise: {
    planned: ["cancelled"],
    approved: ["cancelled"],
    intent_recorded: ["cancelled"],
    uncertain: ["uncertain"],
    submitted: ["submitted"],
    collected: ["collected"],
    verified: ["verified"],
    skipped: ["skipped"],
    blocked: ["blocked", "cancelled"],
    cancelled: ["cancelled"],
  },
  approve: { planned: ["approved"] },
  skip: {
    planned: ["skipped"],
    approved: ["skipped"],
    intent_recorded: ["skipped"],
    blocked: ["skipped"],
  },
  cancel: {
    planned: ["cancelled"],
    approved: ["cancelled"],
    intent_recorded: ["cancelled"],
    uncertain: ["cancelled"],
    submitted: ["cancelled"],
    collected: ["cancelled"],
    blocked: ["cancelled"],
  },
  block: {
    planned: ["blocked"],
    approved: ["blocked"],
    submitted: ["blocked"],
    collected: ["blocked"],
  },
  unblock: { blocked: ["planned", "approved", "submitted", "collected"] },
  intend: { approved: ["intent_recorded"] },
  dispatch: { intent_recorded: ["uncertain"] },
  withdraw: { intent_recorded: ["approved"] },
  // Late proof is kept wherever it lands. It only moves a row that would
  // otherwise be sent, or whose outcome was the question.
  confirm: {
    approved: ["submitted"],
    intent_recorded: ["submitted"],
    uncertain: ["submitted", "uncertain"],
    submitted: ["submitted"],
    collected: ["collected"],
    verified: ["verified"],
    skipped: ["skipped"],
    blocked: ["blocked"],
    cancelled: ["cancelled"],
  },
  check: { uncertain: ["uncertain"] },
  settle: { uncertain: ["submitted", "approved", "cancelled"] },
  observe: { submitted: ["submitted"], collected: ["collected"] },
  accept: { submitted: ["submitted"], collected: ["collected"] },
  collect: { submitted: ["collected"] },
  verify: { collected: ["verified"] },
};
const projectEvents = new Set(["pause", "resume"]);
const personOnly = new Set([
  "resume",
  "revise",
  "approve",
  "skip",
  "cancel",
  "unblock",
  "settle",
  "accept",
]);
const attemptEvents = new Set([
  "intend",
  "dispatch",
  "withdraw",
  "confirm",
  "check",
  "settle",
  "observe",
  "accept",
  "collect",
  "verify",
]);

// --- The shape of saved state ---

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
const list = (check, least, most) => (value, at) => {
  if (!Array.isArray(value) || value.length < least || value.length > most)
    return at;
  for (const [index, item] of value.entries()) {
    const found = check(item, `${at}[${index}]`);
    if (found) return found;
  }
  return null;
};
const oneOf = (values) => when((value) => values.includes(value));
const flag = oneOf([true, false]);
const whole = (least, most = Number.MAX_SAFE_INTEGER) =>
  when(
    (value) => Number.isSafeInteger(value) && value >= least && value <= most,
  );
// An ID is also safe as part of a file name. It is never a path.
const id = when(
  (value) =>
    typeof value === "string" &&
    value.length <= LIMITS.id &&
    /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value),
);
const words = (most) =>
  when(
    (value) =>
      typeof value === "string" &&
      value.length > 0 &&
      value.length <= most &&
      value.isWellFormed() &&
      !/\p{Cc}/u.test(value),
  );
const sha256 = when(
  (value) => typeof value === "string" && /^[0-9a-f]{64}$/.test(value),
);
const stored = { ref: id, sha256, bytes: whole(1) };

const checkContent = record({
  kind: oneOf(["service", "bot"]),
  label: words(LIMITS.label),
  identifier: id,
  account: maybe(words(LIMITS.label)),
  thread: maybe(words(LIMITS.label)),
  promptId: id,
  prompt: record(stored),
  mode: oneOf(MODES),
  sourcePages: list(whole(1, 99999), 0, LIMITS.pages),
  dependsOn: list(id, 0, LIMITS.inputs),
});
const checkState = record({
  version: oneOf([VERSION]),
  projectId: id,
  createdAt: whole(0),
  paused: flag,
  // How many times the project was paused. The last one is the Pause in force,
  // and only a Resume that names it ends it.
  pauses: whole(0),
  maxUnresolved: whole(1, LIMITS.unresolved),
  rows: list(
    record({
      rowId: id,
      order: whole(1, 99999),
      revisions: list(
        record({
          revision: whole(1),
          state: oneOf(STATES),
          changedAt: whole(0),
          // Where a blocked revision goes back to.
          resume: maybe(
            oneOf(["planned", "approved", "submitted", "collected"]),
          ),
          reason: maybe(words(LIMITS.reason)),
          // How many times it was blocked. An unblock names the last one.
          blocks: whole(0),
          stale: flag,
          content: checkContent,
          // The attempt this state is about.
          active: maybe(id),
          attempts: list(
            record({
              attemptId: id,
              intendedAt: whole(0),
              effect: oneOf(["pending", "unknown", "not_sent", "confirmed"]),
              checked: maybe(oneOf(["not_found", "unavailable"])),
              decided: maybe(oneOf(["sent", "not_sent"])),
              providerReceipt: maybe(words(LIMITS.proof)),
              messageIdentity: maybe(words(LIMITS.proof)),
              inputs: list(
                record({ rowId: id, revision: whole(1) }),
                0,
                LIMITS.inputs,
              ),
            }),
            0,
            LIMITS.attempts,
          ),
          // A finding gets a new number when it says something else than the one
          // before. An accept names the last one.
          evidence: record({
            observedMode: maybe(
              record({
                value: maybe(oneOf(MODES)),
                finding: whole(1),
                accepted: flag,
              }),
            ),
            responseComplete: maybe(record({ value: flag })),
            briefSatisfied: maybe(
              record({ value: flag, finding: whole(1), accepted: flag }),
            ),
            fileVerified: maybe(
              record({ value: flag, file: maybe(record(stored)) }),
            ),
          }),
          result: maybe(record(stored)),
        }),
        1,
        LIMITS.revisions,
      ),
    }),
    1,
    LIMITS.rows,
  ),
});

// --- Small questions about a state ---

const current = (row) => row.revisions.at(-1);
const findRow = (state, rowId) => state.rows.find((row) => row.rowId === rowId);
const findAttempt = (rev, attemptId) =>
  rev.attempts.find((attempt) => attempt.attemptId === attemptId);
// A blocked revision keeps the standing it had.
const standing = (rev) => (rev.state === "blocked" ? rev.resume : rev.state);
const finished = (rev) =>
  ["verified", "skipped", "cancelled"].includes(rev.state);
const unresolved = (rev) =>
  ["intent_recorded", "uncertain", "submitted", "collected"].includes(
    standing(rev),
  );
const modeMatters = ({ content, evidence }) =>
  evidence.observedMode?.value !== content.mode &&
  !evidence.observedMode?.accepted;
const briefMatters = ({ evidence }) =>
  !evidence.briefSatisfied?.value && !evidence.briefSatisfied?.accepted;
// What still stands between a saved answer and “verified”.
const gap = (rev) =>
  modeMatters(rev)
    ? "mode_not_confirmed"
    : briefMatters(rev)
      ? "brief_not_satisfied"
      : !rev.evidence.fileVerified?.value
        ? "file_not_verified"
        : null;

function graphProblem(rows) {
  const byId = new Map(rows.map((row) => [row.rowId, row]));
  for (const row of rows)
    for (const { content } of row.revisions) {
      if (content.dependsOn.some((input) => !byId.has(input)))
        return { reason: "missing_input", where: row.rowId };
      if (new Set(content.dependsOn).size !== content.dependsOn.length)
        return { reason: "repeated_input", where: row.rowId };
    }
  const done = new Set();
  const circles = (row, path) => {
    if (path.has(row)) return true;
    if (done.has(row)) return false;
    path.add(row);
    const found = current(row).content.dependsOn.some((input) =>
      circles(byId.get(input), path),
    );
    path.delete(row);
    done.add(row);
    return found;
  };
  const circle = rows.find((row) => circles(row, new Set()));
  if (circle) return { reason: "cycle", where: circle.rowId };
  for (const row of rows)
    for (const { content } of row.revisions)
      if (content.dependsOn.some((input) => byId.get(input).order >= row.order))
        return { reason: "input_after_row", where: row.rowId };
  return null;
}

// Whether the parts of one revision can be true together.
function consistent(state, row, rev) {
  const { attempts, evidence, result } = rev;
  const at = standing(rev);
  const active = rev.active === null ? null : findAttempt(rev, rev.active);
  const effects = attempts.map((attempt) => attempt.effect);
  if (rev.state === "blocked" ? !rev.resume || !rev.reason : rev.resume)
    return false;
  if (rev.state === "blocked" && !rev.blocks) return false;
  if (rev.reason && !["blocked", "skipped", "cancelled"].includes(rev.state))
    return false;
  if (active === undefined) return false;
  const fits = {
    planned: !active && !attempts.length,
    approved: !active && effects.every((effect) => effect === "not_sent"),
    intent_recorded: active?.effect === "pending",
    uncertain: active?.effect === "unknown",
    submitted: active?.effect === "confirmed",
    collected: active?.effect === "confirmed",
    verified: active?.effect === "confirmed",
    skipped: !active,
    cancelled: !active || ["unknown", "confirmed"].includes(active.effect),
  };
  if (!fits[at]) return false;
  // Nothing may be open except the attempt that the state is about.
  for (const attempt of attempts) {
    const proof = PROOFS.some((kind) => attempt[kind]);
    if (["pending", "unknown"].includes(attempt.effect) && attempt !== active)
      return false;
    if (attempt.effect === "confirmed") {
      if (!proof && attempt.decided !== "sent") return false;
    } else if (proof || attempt.decided === "sent") return false;
    if (attempt.effect !== "not_sent" && attempt.effect !== "confirmed")
      if (attempt.decided) return false;
    if (
      attempt.inputs.length !== rev.content.dependsOn.length ||
      attempt.inputs.some(
        (input, index) =>
          input.rowId !== rev.content.dependsOn[index] ||
          findRow(state, input.rowId)?.revisions[input.revision - 1]?.state !==
            "verified",
      )
    )
      return false;
  }
  // An older revision is never waiting to be sent.
  if (
    rev !== current(row) &&
    ["planned", "approved", "intent_recorded"].includes(at)
  )
    return false;
  const gathered = Object.values(evidence).some((item) => item !== null);
  if (at === "collected" || at === "verified" ? !result : result)
    if (at !== "cancelled") return false;
  if (gathered && active?.effect !== "confirmed") return false;
  if (result && !evidence.responseComplete?.value) return false;
  if ((evidence.briefSatisfied || evidence.fileVerified) && !result)
    return false;
  if (
    evidence.fileVerified &&
    evidence.fileVerified.value !== (evidence.fileVerified.file !== null)
  )
    return false;
  return at !== "verified" || gap(rev) === null;
}

// The same message can't prove two submissions to one destination and account.
// Returns the later row, for a new proof and for a saved one alike.
function repeatedProof(rows) {
  const used = new Set();
  for (const row of rows)
    for (const { content, attempts } of row.revisions)
      for (const attempt of attempts)
        for (const kind of PROOFS) {
          if (!attempt[kind]) continue;
          const { identifier, account } = content;
          const key = JSON.stringify([
            identifier,
            account,
            kind,
            attempt[kind],
          ]);
          if (used.has(key)) return row.rowId;
          used.add(key);
        }
  return null;
}

// The first reason this can't be a project, or null.
function problem(state) {
  const where = checkState(state, "state");
  if (where) return { reason: "invalid_field", where };
  const broken = (at) => ({ reason: "inconsistent", where: at });
  if (state.paused && !state.pauses) return broken("state.paused");
  const attempts = new Set();
  let revisions = 0;
  for (const [index, row] of state.rows.entries()) {
    if (state.rows.findIndex((item) => item.rowId === row.rowId) !== index)
      return { reason: "repeated_row", where: row.rowId };
    if (index && row.order <= state.rows[index - 1].order)
      return { reason: "invalid_order", where: row.rowId };
    revisions += row.revisions.length;
    for (const [at, rev] of row.revisions.entries()) {
      if (rev.revision !== at + 1) return broken(`${row.rowId}@${at + 1}`);
      for (const { attemptId } of rev.attempts) {
        if (attempts.has(attemptId))
          return { reason: "attempt_reused", where: row.rowId };
        attempts.add(attemptId);
      }
    }
  }
  if (revisions > LIMITS.revisions)
    return { reason: "too_many_revisions", where: "state.rows" };
  const graph = graphProblem(state.rows);
  if (graph) return graph;
  const repeated = repeatedProof(state.rows);
  if (repeated) return { reason: "proof_in_use", where: repeated };
  for (const row of state.rows)
    for (const rev of row.revisions)
      if (!consistent(state, row, rev))
        return broken(`${row.rowId}@${rev.revision}`);
  return null;
}

// --- Creating, saving and loading ---

// A private copy, so nobody can edit a state from outside. Undefined when it
// isn't plain data.
function plain(value) {
  try {
    return JSON.parse(JSON.stringify(value));
  } catch {
    return undefined;
  }
}

// The exact UTF-8 bytes. Line breaks and accents count, and nothing is trimmed.
// Everyone who stores or sends a prompt must use this same fingerprint.
function fingerprint(text) {
  if (typeof text !== "string" || !text.isWellFormed())
    throw new TypeError("Expected complete Unicode text.");
  return {
    sha256: createHash("sha256").update(text, "utf8").digest("hex"),
    bytes: Buffer.byteLength(text, "utf8"),
  };
}

const newRevision = (revision, content, at) => ({
  revision,
  state: "planned",
  changedAt: at,
  resume: null,
  reason: null,
  blocks: 0,
  stale: false,
  content,
  active: null,
  attempts: [],
  evidence: {
    observedMode: null,
    responseComplete: null,
    briefSatisfied: null,
    fileVerified: null,
  },
  result: null,
});

function create(input) {
  const refuse = (reason, where) => ({ ok: false, reason, where, state: null });
  const given = plain(input);
  const where = record({
    projectId: id,
    at: whole(0),
    rows: list(
      record({ rowId: id, order: whole(1, 99999), content: checkContent }),
      1,
      LIMITS.rows,
    ),
    ...(isObject(given) && Object.hasOwn(given, "maxUnresolved")
      ? { maxUnresolved: whole(1, LIMITS.unresolved) }
      : {}),
  })(given, "input");
  if (where) return refuse("invalid_field", where);
  const state = {
    version: VERSION,
    projectId: given.projectId,
    createdAt: given.at,
    paused: false,
    pauses: 0,
    maxUnresolved: given.maxUnresolved ?? 1,
    rows: given.rows
      .sort((a, b) => a.order - b.order)
      .map(({ rowId, order, content }) => ({
        rowId,
        order,
        revisions: [newRevision(1, content, given.at)],
      })),
  };
  const found = problem(state);
  return found ? refuse(found.reason, found.where) : { ok: true, state };
}

// Throws instead of writing something that couldn't be read again.
function serialize(state) {
  const found = problem(state);
  if (found) throw Error(`Research state: ${found.reason} at ${found.where}`);
  const text = JSON.stringify(state);
  if (Buffer.byteLength(text) > LIMITS.bytes)
    throw Error("Research state: oversized");
  return text;
}

// The only way to get a saved project back. An intent found in a file may have
// been carried out just before TB ended, so it comes back as an unknown outcome.
// A check from before the restart has to be made again.
function load(text) {
  const refuse = (reason, where) => ({ ok: false, reason, where, state: null });
  if (typeof text !== "string") return refuse("not_json");
  if (Buffer.byteLength(text) > LIMITS.bytes) return refuse("oversized");
  let state;
  try {
    state = JSON.parse(text);
  } catch {
    return refuse("not_json");
  }
  if (!isObject(state)) return refuse("invalid_field", "state");
  if (state.version !== VERSION) return refuse("unknown_version");
  const found = problem(state);
  if (found) return refuse(found.reason, found.where);
  for (const rev of state.rows.flatMap((row) => row.revisions)) {
    if (rev.state === "intent_recorded") rev.state = "uncertain";
    for (const attempt of rev.attempts) {
      if (attempt.effect === "pending") attempt.effect = "unknown";
      if (attempt.effect === "unknown") attempt.checked = null;
    }
  }
  return { ok: true, state };
}

// --- What may be sent ---

// Why this row's current revision can't be sent now, or null. `going` holds rows
// that recover() has already offered in the same pass.
function sendProblem(state, row, going = new Set()) {
  const rev = current(row);
  const inputs = rev.content.dependsOn.map((input) =>
    current(findRow(state, input)),
  );
  if (
    rev.stale ||
    inputs.some((input) => input.stale && input.state === "verified")
  )
    return "stale_input";
  if (inputs.some((input) => finished(input) && input.state !== "verified"))
    return "input_unavailable";
  if (rev.attempts.length >= LIMITS.attempts) return "too_many_attempts";
  if (state.paused) return "paused";
  // Sent before the correction, and not over yet.
  if (row.revisions.some(unresolved)) return "waiting_for_result";
  const earlier = state.rows.slice(0, state.rows.indexOf(row));
  if (
    earlier.some(
      (item) =>
        !finished(current(item)) &&
        !unresolved(current(item)) &&
        !going.has(item),
    )
  )
    return "waiting_for_earlier_row";
  const open = state.rows
    .flatMap((item) => item.revisions)
    .filter(unresolved).length;
  if (open + going.size >= state.maxUnresolved) return "waiting_for_result";
  if (inputs.some((input) => input.state !== "verified"))
    return "waiting_for_input";
  return null;
}

// Waiting doesn't help with these. They need a correction, a skip or a cancel.
const needsPerson = new Set([
  "stale_input",
  "input_unavailable",
  "too_many_attempts",
]);

// --- Events ---

// Everything that used the row, directly or through another row, was approved
// or written for an input that has now changed.
function markStale(state, rowId) {
  const reached = new Set([rowId]);
  // Inputs always come earlier, so one pass in order is enough.
  for (const row of state.rows) {
    const rev = current(row);
    if (!rev.content.dependsOn.some((input) => reached.has(input))) continue;
    reached.add(row.rowId);
    if (!["planned", "skipped", "cancelled"].includes(standing(rev)))
      rev.stale = true;
  }
}

// An attempt ended without a send. Go back to the truth that's left.
function rest(rev, superseded) {
  const other = rev.attempts.findLast(
    (attempt) => attempt.effect === "confirmed",
  );
  rev.active = other?.attemptId ?? null;
  rev.state = other ? "submitted" : superseded ? "cancelled" : "approved";
  if (rev.state === "cancelled") rev.reason = "superseded";
}

// Ends a revision that the person no longer wants. What may already have been
// sent stays on record.
function close(rev, state, reason) {
  const active = rev.active && findAttempt(rev, rev.active);
  if (active?.effect === "pending") {
    active.effect = "not_sent";
    rev.active = null;
  }
  Object.assign(rev, { state, resume: null, reason });
}

// Each one edits a copy and returns why it can't, if it can't.
const handlers = {
  revise({ state, row, rev, event }) {
    if (["planned", "approved", "intent_recorded"].includes(standing(rev)))
      close(rev, "cancelled", "superseded");
    row.revisions.push(
      newRevision(rev.revision + 1, event.content ?? null, event.at),
    );
    markStale(state, row.rowId);
  },
  approve({ rev }) {
    rev.state = "approved";
  },
  skip({ rev, event }) {
    if (unresolved(rev) && rev.state === "blocked") return "already_sent";
    close(rev, "skipped", event.reason ?? null);
  },
  cancel({ rev, event }) {
    close(rev, "cancelled", event.reason ?? null);
  },
  block({ rev, event }) {
    if (!event.reason) return "invalid_event";
    Object.assign(rev, {
      state: "blocked",
      resume: rev.state,
      reason: event.reason,
      blocks: rev.blocks + 1,
    });
  },
  unblock({ rev, event }) {
    if (whole(1)(event.block, "block")) return "invalid_event";
    if (event.block !== rev.blocks) return "stale_block";
    Object.assign(rev, { state: rev.resume, resume: null, reason: null });
  },
  intend({ state, row, rev, event }) {
    const found = sendProblem(state, row);
    if (found) return found;
    rev.attempts.push({
      attemptId: event.attemptId,
      intendedAt: event.at,
      effect: "pending",
      checked: null,
      decided: null,
      providerReceipt: null,
      messageIdentity: null,
      inputs: rev.content.dependsOn.map((rowId) => ({
        rowId,
        revision: current(findRow(state, rowId)).revision,
      })),
    });
    rev.active = event.attemptId;
    rev.state = "intent_recorded";
  },
  // The last moment before the prompt leaves. Cancelling, skipping or correcting
  // has already taken the row out of this state.
  dispatch({ state, rev, attempt, event }) {
    if (state.paused) return "paused";
    if (rev.stale) return "stale_input";
    if (event.promptSha256 !== rev.content.prompt.sha256)
      return "prompt_changed";
    attempt.effect = "unknown";
    rev.state = "uncertain";
  },
  withdraw({ rev, attempt }) {
    attempt.effect = "not_sent";
    rest(rev, false);
  },
  confirm({ rev, attempt, event }) {
    attempt[event.proof.kind] = event.proof.id;
    attempt.effect = "confirmed";
    // The person thought this one wasn't sent. Don't send another.
    if (["approved", "intent_recorded"].includes(standing(rev))) {
      for (const other of rev.attempts)
        if (other.effect === "pending") other.effect = "not_sent";
      rev.active = attempt.attemptId;
      if (rev.state === "blocked") rev.resume = "submitted";
      else rev.state = "submitted";
    } else if (rev.state === "uncertain" && rev.active === attempt.attemptId)
      rev.state = "submitted";
  },
  check({ attempt, event }) {
    if (event.result === "failed") return "check_failed";
    if (!["not_found", "unavailable"].includes(event.result))
      return "invalid_event";
    attempt.checked = event.result;
  },
  settle({ rev, attempt, event, superseded }) {
    if (!attempt.checked) return "not_checked";
    if (!["sent", "not_sent"].includes(event.outcome)) return "invalid_event";
    attempt.decided = event.outcome;
    if (event.outcome === "sent") {
      attempt.effect = "confirmed";
      rev.state = "submitted";
    } else {
      attempt.effect = "not_sent";
      rest(rev, superseded);
    }
  },
  observe({ rev, event }) {
    const { kind, value = null } = event;
    const { evidence } = rev;
    if (!Object.hasOwn(evidence, kind)) return "invalid_event";
    if (kind === "responseComplete" && rev.state !== "submitted")
      return "not_allowed";
    if (
      (kind === "briefSatisfied" || kind === "fileVerified") &&
      rev.state !== "collected"
    )
      return "not_allowed";
    // The person accepted what was seen then, not whatever is seen later.
    const last = evidence[kind];
    const same = last?.value === value;
    evidence[kind] = {
      value,
      ...(kind === "observedMode" || kind === "briefSatisfied"
        ? {
            finding: same ? last.finding : (last?.finding ?? 0) + 1,
            accepted: same && last.accepted,
          }
        : {}),
      ...(kind === "fileVerified" ? { file: event.file ?? null } : {}),
    };
  },
  accept({ rev, event }) {
    const open = { observedMode: modeMatters, briefSatisfied: briefMatters };
    if (!Object.hasOwn(open, event.kind) || whole(1)(event.finding, "finding"))
      return "invalid_event";
    const found = rev.evidence[event.kind];
    if (!found) return "nothing_to_accept";
    if (event.finding !== found.finding) return "stale_finding";
    if (found.accepted) return "duplicate";
    if (!open[event.kind](rev)) return "nothing_to_accept";
    found.accepted = true;
  },
  collect({ rev, event }) {
    if (!rev.evidence.responseComplete?.value) return "response_incomplete";
    rev.result = event.result ?? null;
    rev.state = "collected";
  },
  verify({ rev }) {
    const found = gap(rev);
    if (found) return found;
    rev.state = "verified";
  },
};

// Returns { ok: true, state } with a new state, or { ok: false, reason, state }
// with the very same state that came in.
function apply(state, input) {
  const refuse = (reason, where) => ({ ok: false, reason, where, state });
  const event = plain(input);
  if (!isObject(event)) return refuse("invalid_event");
  const { type } = event;
  if (!projectEvents.has(type) && !Object.hasOwn(TRANSITIONS, type))
    return refuse("unknown_event");
  if (event.projectId !== state.projectId) return refuse("other_project");
  if (event.by !== "person" && event.by !== "runner")
    return refuse("unknown_source");
  if (personOnly.has(type) && event.by !== "person")
    return refuse("person_required");
  if (whole(0)(event.at, "at")) return refuse("invalid_event", "at");

  const next = structuredClone(state);
  // Pausing again counts too, so a Resume from before it no longer fits.
  if (type === "pause") {
    next.paused = true;
    next.pauses++;
    return { ok: true, state: next };
  }
  if (type === "resume") {
    if (whole(0)(event.pause, "pause")) return refuse("invalid_event", "pause");
    if (event.pause !== next.pauses) return refuse("stale_pause");
    if (!next.paused) return refuse("duplicate");
    next.paused = false;
    return { ok: true, state: next };
  }

  const row = findRow(next, event.rowId);
  if (!row) return refuse("unknown_row");
  const rev = row.revisions.find((item) => item.revision === event.revision);
  if (!rev) return refuse("unknown_revision");
  const superseded = rev !== current(row);
  let attempt;
  if (type === "intend") {
    if (id(event.attemptId, "attemptId"))
      return refuse("invalid_event", "attemptId");
    if (
      next.rows.some((item) =>
        item.revisions.some((old) => findAttempt(old, event.attemptId)),
      )
    )
      return refuse("attempt_reused");
  } else if (attemptEvents.has(type)) {
    attempt = findAttempt(rev, event.attemptId);
    if (!attempt) return refuse("unknown_attempt");
    if (type !== "confirm" && rev.active !== attempt.attemptId)
      return refuse("stale_attempt");
  }

  if (type === "confirm") {
    const { proof } = event;
    if (
      !isObject(proof) ||
      !PROOFS.includes(proof.kind) ||
      words(LIMITS.proof)(proof.id, "id")
    )
      return refuse("not_proof");
    if (attempt[proof.kind] === proof.id) return refuse("duplicate");
    if (attempt[proof.kind]) return refuse("proof_conflict");
  }
  if (type === "dispatch" && attempt.effect !== "pending")
    return refuse("already_dispatched");
  if (type === "collect" && rev.result)
    return refuse(
      rev.result.sha256 === event.result?.sha256
        ? "duplicate"
        : "result_conflict",
    );
  if (!Object.hasOwn(TRANSITIONS[type], rev.state))
    return refuse(superseded ? "superseded" : "not_allowed");
  if (type === "revise" && superseded) return refuse("superseded");

  const before = rev.state;
  const reason = handlers[type]({
    state: next,
    row,
    rev,
    attempt,
    event,
    superseded,
  });
  if (reason) return refuse(reason);
  if (rev.state !== before) rev.changedAt = event.at;
  const found = problem(next);
  return found ? refuse(found.reason, found.where) : { ok: true, state: next };
}

// For a correction that touches several rows. All of it, or none of it.
function applyAll(state, events) {
  let next = state;
  for (const [index, event] of events.entries()) {
    // The intent must be saved first, and a batch is saved at the end.
    const done =
      event?.type === "dispatch"
        ? { ok: false, reason: "dispatch_in_batch" }
        : apply(next, event);
    if (!done.ok) return { ...done, index, state };
    next = done.state;
  }
  return { ok: true, state: next };
}

// --- What to do next ---

function advise(state, row, rev, going) {
  switch (rev.state) {
    case "planned":
      return ["ask", "needs_approval"];
    case "approved": {
      const found = sendProblem(state, row, going);
      if (!found) return ["send", "ready"];
      return [needsPerson.has(found) ? "ask" : "nothing", found];
    }
    case "intent_recorded":
      return ["reconcile", "outcome_unknown"];
    case "uncertain":
      return [
        findAttempt(rev, rev.active).checked ? "ask" : "reconcile",
        "outcome_unknown",
      ];
    case "submitted":
      return ["collect", "answer_pending"];
    case "collected":
      // Only what was looked at and found wanting is a question.
      if (rev.evidence.observedMode && modeMatters(rev))
        return ["ask", "mode_not_confirmed"];
      if (rev.evidence.briefSatisfied && briefMatters(rev))
        return ["ask", "brief_not_satisfied"];
      return ["collect", "saved_answer_unverified"];
    case "blocked":
      return ["ask", "blocked"];
    default:
      return ["nothing", rev.stale ? "stale_output" : "finished"];
  }
}

// What may have left this computer, in the words of the restart rules.
function effectOf(rev) {
  const effects = rev.active
    ? [findAttempt(rev, rev.active).effect]
    : rev.attempts.map((attempt) => attempt.effect);
  if (effects.includes("confirmed")) return "confirmed";
  return effects.some((effect) => effect !== "not_sent")
    ? "unknown"
    : "not_sent";
}

// One answer for every row revision, in plan order. Only “send” may lead to a
// submission, and only through intend, a save and dispatch.
function recover(state) {
  const going = new Set();
  return state.rows.flatMap((row) =>
    row.revisions.map((rev) => {
      const [action, reason] = advise(state, row, rev, going);
      if (action === "send") going.add(row);
      return {
        rowId: row.rowId,
        revision: rev.revision,
        attemptId: rev.active,
        action,
        reason,
        effect: effectOf(rev),
      };
    }),
  );
}

module.exports = {
  LIMITS,
  MODES,
  STATES,
  TRANSITIONS,
  VERSION,
  apply,
  applyAll,
  create,
  fingerprint,
  load,
  recover,
  serialize,
};
