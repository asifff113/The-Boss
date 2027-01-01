// The contract for waits. Everything here is synthetic: the clock is a number,
// the files and jobs are names, and the planner is a counter. Nothing is opened,
// run, watched or sent.
const test = require("node:test");
const assert = require("node:assert/strict");
const {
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
} = require("../app/wait-conditions");

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const utc = (text) => Date.parse(`${text}:00Z`);
const start = utc("2027-01-01T00:00");
const path = "/synthetic/downloads/report.csv";

const clockTime = (date, time, zone = "UTC", fold) => ({
  kind: "time",
  date,
  time,
  zone,
  ...(fold ? { fold } : {}),
});
const noon = clockTime("2027-01-02", "12:00");
const noonAt = utc("2027-01-02T12:00");
const file = { kind: "file", path };
const job = { kind: "job", jobId: "job-1" };

const event = (type, now, more = {}) => ({ type, by: "runner", now, ...more });
const byPerson = (type, now, more = {}) =>
  event(type, now, { ...more, by: "person" });
const add = (waitId, condition, more = {}) =>
  event("add", start, {
    waitId,
    taskId: `task-${waitId}`,
    external: true,
    expiresAt: start + 30 * DAY,
    condition,
    ...more,
  });
const tick = (now) => event("tick", now);
const arrived = (now, at = path) => event("arrived", now, { path: at });
const finished = (now, jobId = "job-1", succeeded = true) =>
  event("finished", now, { jobId, succeeded });
const ready = (now) => event("ready", now);
const approve = (waitId, now) => byPerson("approve", now, { waitId });
const claim = (waitId, now, claimId = `claim-${waitId}`) =>
  event("claim", now, { waitId, claimId });
const complete = (waitId, now, claimId = `claim-${waitId}`) =>
  event("complete", now, { waitId, claimId });
const settle = (waitId, now, outcome) =>
  byPerson("settle", now, { waitId, outcome });
const cancel = (waitId, now) => byPerson("cancel", now, { waitId });
const forget = (waitId, now) => event("forget", now, { waitId });

const must = (state, ...events) => {
  for (const item of events) {
    const done = apply(state, item);
    assert.equal(done.ok, true, `${item.type}: ${done.reason} ${done.where}`);
    state = done.state;
  }
  return state;
};
// Nothing may change on a refusal, not even inside the object that was passed.
const refuses = (state, item, reason) => {
  const before = JSON.stringify(state);
  const done = apply(state, item);
  assert.equal(done.ok, false, `${item.type} was accepted`);
  assert.equal(done.state, state);
  assert.equal(JSON.stringify(state), before);
  if (reason) assert.equal(done.reason, reason);
  return done;
};
const reload = (state) => {
  const back = load(serialize(state));
  assert.equal(back.ok, true, `${back.reason} ${back.where}`);
  return back.state;
};
const restart = (state, now) => must(reload(state), ready(now));
const one = (state, waitId) =>
  state.waits.find((wait) => wait.waitId === waitId);
const advice = (state, waitId, now) => {
  const found = recover(state, now).find((item) => item.waitId === waitId);
  return [found.action, found.reason];
};
const waiting = (condition, more) => must(create(), add("a", condition, more));

test("each kind of wait starts one continuation", () => {
  for (const [condition, happens, now] of [
    [noon, tick(noonAt), noonAt],
    [file, arrived(start + HOUR), start + HOUR],
    [job, finished(start + HOUR), start + HOUR],
  ]) {
    let state = waiting(condition);
    const seen = apply(state, happens);
    assert.deepEqual(seen.triggered, ["a"]);
    state = seen.state;
    assert.deepEqual(advice(state, "a", now), ["claim", "ready"]);
    refuses(state, happens, "no_change");
    state = must(state, claim("a", now));
    refuses(state, happens, "no_change");
    refuses(state, claim("a", now), "already_claimed");
    refuses(state, claim("a", now, "claim-other"), "already_claimed");
    refuses(state, complete("a", now, "claim-other"), "other_claim");
    state = must(state, complete("a", now));
    refuses(state, complete("a", now), "duplicate");
    refuses(state, claim("a", now, "claim-other"), "already_claimed");
    refuses(state, happens, "no_change");
    assert.equal(one(state, "a").state, "done");
  }
});

test("a job that failed still finishes, and the wait says so", () => {
  const state = must(waiting(job), finished(start + HOUR, "job-1", false));
  assert.equal(one(state, "a").succeeded, false);
  // A second report can't change the answer.
  refuses(state, finished(start + HOUR, "job-1", true), "no_change");
});

test("an event for something else, or before the wait, starts nothing", () => {
  refuses(create(), arrived(start), "no_change");
  refuses(create(), finished(start), "no_change");
  // It isn't remembered: the caller looks once after adding a wait.
  const state = waiting(file);
  assert.equal(one(state, "a").state, "waiting");
  refuses(state, arrived(start + 1, `${path}.part`), "no_change");
  refuses(state, finished(start + 1), "no_change");
  refuses(state, claim("a", start + 1), "not_allowed");
  refuses(state, complete("a", start + 1), "not_allowed");
  refuses(state, approve("a", start + 1), "not_allowed");
  refuses(state, claim("b", start + 1), "unknown_wait");
});

test("after sleep, what came in is late, as after a restart", () => {
  for (const [condition, happens] of [
    [noon, tick(noonAt)],
    [file, arrived(noonAt)],
    [job, finished(noonAt)],
  ]) {
    let state = must(waiting(condition), event("away", start + HOUR), happens);
    refuses(state, event("away", noonAt), "no_change");
    refuses(state, claim("a", noonAt), "not_ready");
    state = must(state, ready(noonAt));
    refuses(state, claim("a", noonAt), "needs_person");
    must(state, approve("a", noonAt), claim("a", noonAt));
  }
  // It also takes back an answer, and leaves a running continuation alone.
  const due = noonAt + HOUR;
  let state = must(waiting(noon), tick(due), approve("a", due));
  state = must(state, event("away", due), ready(due));
  refuses(state, claim("a", due), "needs_person");
  state = must(state, approve("a", due), claim("a", due));
  state = must(state, event("away", due), ready(due));
  assert.equal(one(state, "a").state, "started");
});

test("only the person cancels what may have run", () => {
  const byRunner = event("cancel", noonAt, { waitId: "a" });
  const started = must(waiting(noon), tick(noonAt), claim("a", noonAt));
  for (const state of [started, restart(started, noonAt)])
    refuses(state, byRunner, "person_required");
  must(waiting(noon), byRunner);
  must(waiting(noon), tick(noonAt), byRunner);
});

// Three waits from beginning to end, with a restart at every point and then
// every earlier event sent again.
const story = [
  [add("t", noon), add("t", noon)],
  [add("f", file)],
  [add("j", job)],
  [arrived(start + HOUR)],
  [claim("f", start + HOUR)],
  [complete("f", start + HOUR)],
  [finished(start + 2 * HOUR)],
  [claim("j", start + 2 * HOUR)],
  [complete("j", start + 2 * HOUR)],
  [tick(noonAt)],
  [claim("t", noonAt)],
  [complete("t", noonAt)],
].map(([item]) => item);

test("events sent twice do nothing the second time", () => {
  let state = create();
  for (const item of story) {
    state = must(state, item);
    refuses(state, item);
  }
  assert.deepEqual(
    state.waits.map((wait) => wait.state),
    ["done", "done", "done"],
  );
});

test("a restart at any point never starts a second continuation", () => {
  for (let cut = 0; cut <= story.length; cut++) {
    let state = create();
    const claims = new Map();
    const send = (item) => {
      const done = apply(state, item);
      if (!done.ok) return;
      state = done.state;
      if (item.type === "claim")
        claims.set(item.waitId, (claims.get(item.waitId) ?? 0) + 1);
    };
    story.slice(0, cut).forEach(send);
    const now = cut ? story[cut - 1].now : start;
    state = reload(state);
    send(ready(now));
    // Every earlier event again, twice, and with new claim IDs too.
    for (const item of [...story.slice(0, cut), ...story.slice(0, cut)]) {
      send(item);
      if (item.type !== "claim") continue;
      // Even with the person's yes.
      send(approve(item.waitId, item.now));
      send({ ...item, claimId: "claim-again" });
    }
    story.slice(cut).forEach(send);
    for (const [waitId, count] of claims)
      assert.equal(count, 1, `${waitId} started ${count} times, cut ${cut}`);
    for (const wait of state.waits)
      assert.ok(
        ["done", "uncertain", "triggered"].includes(wait.state),
        `${wait.waitId} is ${wait.state}, cut ${cut}`,
      );
  }
});

test("a claim found after a restart is unknown, and is never run again", () => {
  for (const [condition, happens] of [
    [noon, tick(noonAt)],
    [file, arrived(noonAt)],
    [job, finished(noonAt)],
  ]) {
    // Saved after the claim. TB ended before it could report anything.
    let state = must(waiting(condition), happens, claim("a", noonAt));
    state = restart(state, noonAt + SECOND);
    assert.equal(one(state, "a").state, "uncertain");
    assert.deepEqual(advice(state, "a", noonAt + SECOND), [
      "ask",
      "outcome_unknown",
    ]);
    for (const item of [
      happens,
      claim("a", noonAt + SECOND),
      claim("a", noonAt + SECOND, "claim-two"),
      approve("a", noonAt + SECOND),
    ])
      refuses(state, item);
    refuses(
      state,
      event("settle", noonAt + SECOND, { waitId: "a", outcome: "done" }),
      "person_required",
    );
    // It stays unknown however often TB restarts, and however long.
    state = restart(restart(state, noonAt + DAY), noonAt + 400 * DAY);
    assert.equal(one(state, "a").state, "uncertain");
    assert.equal(
      one(must(state, settle("a", noonAt, "done")), "a").state,
      "done",
    );
    assert.equal(
      one(must(state, settle("a", noonAt, "dropped")), "a").state,
      "cancelled",
    );
    // A report from the run itself also closes it.
    assert.equal(one(must(state, complete("a", noonAt)), "a").state, "done");
  }
});

test("after a restart TB says what became due while it was closed", () => {
  let state = must(
    create(),
    add("t", noon),
    add("f", file),
    add("j", job),
    add("local", clockTime("2027-01-02", "11:00"), { external: false }),
    add("later", clockTime("2027-01-09", "12:00")),
  );
  state = reload(state);
  const now = noonAt + DAY;
  refuses(state, claim("t", now), "not_allowed");
  assert.deepEqual(watching(state), [
    { waitId: "f", kind: "file", path },
    { waitId: "j", kind: "job", jobId: "job-1" },
  ]);
  // The caller reports what it finds, then says that it has looked.
  state = must(state, arrived(now), finished(now));
  refuses(state, claim("local", now), "not_ready");
  assert.deepEqual(advice(state, "local", now), ["nothing", "not_ready"]);
  state = must(state, ready(now));
  assert.deepEqual(
    recover(state, now).map(({ waitId, action, reason, late }) => [
      waitId,
      action,
      reason,
      late,
    ]),
    [
      ["t", "ask", "became_due_late", true],
      ["f", "ask", "became_due_late", true],
      ["j", "ask", "became_due_late", true],
      // Nothing outside TB can change, so it may go on.
      ["local", "claim", "ready", true],
      ["later", "nothing", "waiting", false],
    ],
  );
  for (const waitId of ["t", "f", "j"])
    refuses(state, claim(waitId, now), "needs_person");
  state = must(state, claim("local", now));
  state = must(state, approve("f", now), claim("f", now));
  assert.equal(one(state, "f").state, "started");
  assert.equal(one(state, "t").state, "triggered");
});

test("a trigger that was never claimed asks again after a restart", () => {
  for (const [condition, happens] of [
    [noon, tick(noonAt)],
    [file, arrived(noonAt)],
    [job, finished(noonAt)],
  ]) {
    // On time, so it could have started without a question.
    let state = must(waiting(condition), happens);
    state = restart(state, noonAt + SECOND);
    refuses(state, claim("a", noonAt + SECOND), "needs_person");
    refuses(state, happens, "no_change");
    // An answer doesn't survive a restart either.
    state = must(state, approve("a", noonAt + SECOND));
    state = restart(state, noonAt + 2 * SECOND);
    refuses(state, claim("a", noonAt + 2 * SECOND), "needs_person");
    state = must(
      state,
      approve("a", noonAt + 2 * SECOND),
      claim("a", noonAt + 2 * SECOND),
    );
    assert.equal(one(state, "a").state, "started");
  }
});

test("nothing approves itself", () => {
  const now = noonAt + HOUR;
  const state = must(waiting(noon), tick(now));
  refuses(state, event("approve", now, { waitId: "a" }), "person_required");
  refuses(
    state,
    { type: "approve", now, waitId: "a", by: "model" },
    "unknown_source",
  );
  // No other event gives an answer, whoever sends it.
  for (const by of ["runner", "person"])
    for (const item of [
      tick(now),
      ready(now),
      arrived(now),
      finished(now),
      claim("a", now),
      complete("a", now),
      cancel("a", now),
      event("away", now),
      add("a", noon),
    ]) {
      const done = apply(state, { ...item, by });
      assert.equal(
        done.state.waits[0]?.approvedAt ?? null,
        null,
        `${item.type} approved`,
      );
    }
  // Text can't answer: there is no field for it.
  refuses(state, { ...claim("a", now), approved: true }, "invalid_event");
  refuses(state, { ...tick(now), approve: "a" }, "invalid_event");
});

test("an answer is only good for a short while", () => {
  const due = noonAt + HOUR;
  let state = must(waiting(noon), tick(due), approve("a", due));
  refuses(state, approve("a", due), "duplicate");
  refuses(state, claim("a", due + LIMITS.lateMs + 1), "needs_person");
  // Nor after the clock goes back.
  refuses(state, claim("a", due - LIMITS.lateMs - 1), "needs_person");
  const again = due + HOUR;
  state = must(state, approve("a", again), claim("a", again));
  assert.equal(one(state, "a").approvedAt, again);
});

test("an on-time trigger that is left too long asks first", () => {
  const state = must(waiting(noon), tick(noonAt));
  refuses(state, approve("a", noonAt), "nothing_to_approve");
  // The computer slept between the trigger and the claim.
  for (const now of [noonAt + 8 * HOUR, noonAt - HOUR]) {
    refuses(state, claim("a", now), "needs_person");
    assert.deepEqual(advice(state, "a", now), ["ask", "became_due_late"]);
    must(state, approve("a", now), claim("a", now));
    // A tick records it, so a clock that comes back doesn't hide it.
    refuses(must(state, tick(now)), claim("a", noonAt), "needs_person");
  }
  // Within the limit it goes on.
  must(state, claim("a", noonAt + LIMITS.lateMs));
});

test("sleeping past the due time makes the trigger late", () => {
  for (const [after, late] of [
    [0, false],
    [LIMITS.lateMs, false],
    [LIMITS.lateMs + 1, true],
    [8 * HOUR, true],
  ]) {
    const state = must(waiting(noon), tick(noonAt + after));
    assert.equal(one(state, "a").late, late);
    assert.equal(
      apply(state, claim("a", noonAt + after)).reason,
      late ? "needs_person" : undefined,
    );
  }
  // Past the end it never starts, and TB can say that it was missed.
  const now = start + 31 * DAY;
  const state = must(waiting(noon), tick(now));
  assert.deepEqual(advice(state, "a", now), ["nothing", "expired_unseen"]);
});

test("a clock that jumps back or forward never starts a wait twice", () => {
  // Back before the due time: it waits for the same instant.
  let state = waiting(noon);
  refuses(state, tick(noonAt - DAY), "no_change");
  assert.equal(nextLook(state, noonAt - DAY), noonAt);
  // Forward past it: late, so the person is asked.
  const jumped = must(state, tick(noonAt + 10 * DAY));
  refuses(jumped, claim("a", noonAt + 10 * DAY), "needs_person");
  // Back again after the trigger or the claim: nothing starts again.
  state = must(state, tick(noonAt), claim("a", noonAt));
  refuses(state, tick(noonAt - DAY), "no_change");
  refuses(state, tick(noonAt), "no_change");
  refuses(state, claim("a", noonAt - DAY, "claim-two"), "already_claimed");
  // Forward past the end, then back: it stays ended.
  const over = must(waiting(noon), tick(start + 31 * DAY));
  refuses(over, tick(noonAt), "no_change");
  refuses(over, claim("a", noonAt), "not_allowed");
});

test("a time is one instant, whatever zone the computer moves to", (t) => {
  const before = process.env.TZ;
  t.after(() => {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  });
  const meant = clockTime("2027-01-02", "09:00", "Asia/Dhaka");
  const at = utc("2027-01-02T03:00");
  process.env.TZ = "Asia/Dhaka";
  let state = waiting(meant);
  assert.deepEqual(one(state, "a").condition, { ...meant, fold: null, at });
  for (const zone of ["America/New_York", "Pacific/Kiritimati", "UTC"]) {
    process.env.TZ = zone;
    state = restart(state, start);
    assert.equal(nextLook(state, start), at);
    refuses(state, tick(at - SECOND), "no_change");
    assert.equal(one(must(state, tick(at)), "a").state, "triggered");
    assert.deepEqual(timesFor(meant.date, meant.time, meant.zone), [at]);
  }
});

test("a wait keeps its time across both daylight saving changes", () => {
  // Made in winter for a summer morning, and the other way round.
  for (const [date, zone, at] of [
    ["2027-04-01", "Europe/Berlin", "2027-04-01T07:00"],
    ["2027-11-02", "Europe/Berlin", "2027-11-02T08:00"],
    ["2027-04-01", "America/New_York", "2027-04-01T13:00"],
    ["2027-11-08", "America/New_York", "2027-11-08T14:00"],
  ]) {
    const state = waiting(clockTime(date, "09:00", zone), {
      expiresAt: start + LIMITS.aheadMs,
    });
    assert.equal(one(state, "a").condition.at, utc(at), `${zone} ${date}`);
  }
});

test("a time the clocks jump over is refused", () => {
  for (const [date, time, zone] of [
    ["2027-03-28", "02:30", "Europe/Berlin"],
    ["2027-03-14", "02:00", "America/New_York"],
    // Lord Howe Island moves by half an hour.
    ["2027-10-03", "02:15", "Australia/Lord_Howe"],
  ]) {
    assert.deepEqual(timesFor(date, time, zone), []);
    refuses(
      create(),
      add("a", clockTime(date, time, zone, "earlier"), {
        expiresAt: start + LIMITS.aheadMs,
      }),
      "no_such_time",
    );
  }
});

test("a time that happens twice needs a choice, and starts once", () => {
  for (const [date, time, zone, first, second] of [
    ["2027-10-31", "02:30", "Europe/Berlin", "10-31T00:30", "10-31T01:30"],
    ["2027-11-07", "01:30", "America/New_York", "11-07T05:30", "11-07T06:30"],
    [
      "2027-04-04",
      "01:45",
      "Australia/Lord_Howe",
      "04-03T14:45",
      "04-03T15:15",
    ],
  ]) {
    const times = [utc(`2027-${first}`), utc(`2027-${second}`)];
    assert.deepEqual(timesFor(date, time, zone), times);
    const until = { expiresAt: start + LIMITS.aheadMs };
    refuses(
      create(),
      add("a", clockTime(date, time, zone), until),
      "repeated_time",
    );
    for (const [fold, at] of [
      ["earlier", times[0]],
      ["later", times[1]],
    ]) {
      let state = waiting(clockTime(date, time, zone, fold), until);
      assert.equal(one(state, "a").condition.at, at);
      state = must(state, tick(at), claim("a", at));
      // The same wall-clock time comes round again.
      refuses(state, tick(times[1]), "no_change");
      refuses(state, claim("a", times[1], "claim-two"), "already_claimed");
    }
  }
  // A choice that isn't needed isn't kept.
  const state = waiting({ ...noon, fold: "later" });
  assert.equal(one(state, "a").condition.fold, null);
});

test("times and zones that don't exist are refused", () => {
  for (const condition of [
    clockTime("2027-02-30", "09:00"),
    clockTime("2027-01-02", "09:00", "Mars/Olympus_Mons"),
  ])
    refuses(create(), add("a", condition), "unknown_time_or_zone");
  for (const condition of [
    clockTime("2027-1-2", "09:00"),
    clockTime("2027-01-02", "24:00"),
    clockTime("2027-01-02", "9:00"),
    clockTime("2027-01-02", "09:00", "+06:00"),
    { kind: "time", at: noonAt },
    { ...noon, at: noonAt },
  ])
    refuses(create(), add("a", condition), "invalid_event");
  refuses(create(), add("a", clockTime("2026-12-31", "09:00")), "in_the_past");
  refuses(create(), add("a", clockTime("2027-01-01", "00:00")), "in_the_past");
  refuses(
    create(),
    add("a", noon, { expiresAt: noonAt }),
    "expires_before_due",
  );
  refuses(create(), add("a", file, { expiresAt: start }), "already_expired");
  refuses(
    create(),
    add("a", file, { expiresAt: start + LIMITS.aheadMs + 1 }),
    "too_far_ahead",
  );
});

test("an expired wait stays ended when its event arrives later", () => {
  const until = { expiresAt: start + DAY };
  for (const [condition, late] of [
    [file, arrived(start + DAY)],
    [job, finished(start + DAY)],
    [clockTime("2027-01-01", "23:00"), tick(start + 2 * DAY)],
  ]) {
    // The event itself comes too late.
    const seen = apply(waiting(condition, until), late);
    assert.deepEqual([seen.triggered, seen.expired], [[], ["a"]]);
    let state = seen.state;
    for (const item of [
      late,
      arrived(start),
      finished(start),
      tick(start + 23 * HOUR),
    ])
      refuses(state, item, "no_change");
    state = restart(state, start);
    refuses(state, arrived(start), "no_change");
    refuses(state, finished(start), "no_change");
    refuses(state, claim("a", start), "not_allowed");
    refuses(state, approve("a", start), "not_allowed");
    assert.equal(one(state, "a").state, "expired");
  }
});

test("a trigger that nobody claims in time expires", () => {
  const now = start + DAY;
  let state = must(
    waiting(file, { expiresAt: now }),
    arrived(start + HOUR),
    approve("a", now - DAY + HOUR + 2 * MINUTE),
  );
  refuses(state, claim("a", now), "expired");
  refuses(state, approve("a", now), "expired");
  assert.deepEqual(advice(state, "a", now), ["nothing", "expired"]);
  assert.equal(nextLook(state, now), now);
  state = must(state, tick(now));
  assert.equal(one(state, "a").state, "expired");
  assert.equal(one(state, "a").approvedAt, null);
  refuses(state, claim("a", start + HOUR), "not_allowed");
});

test("a cancelled wait stays cancelled", () => {
  for (const [condition, happens] of [
    [noon, tick(noonAt)],
    [file, arrived(noonAt)],
    [job, finished(noonAt)],
  ])
    for (const before of [[], [happens], [happens, claim("a", noonAt)]]) {
      let state = must(waiting(condition), ...before, cancel("a", noonAt));
      refuses(state, cancel("a", noonAt), "duplicate");
      for (const round of [0, 1]) {
        refuses(state, happens, "no_change");
        refuses(state, complete("a", noonAt), "not_allowed");
        refuses(state, approve("a", noonAt), "not_allowed");
        assert.equal(apply(state, claim("a", noonAt, "claim-two")).ok, false);
        assert.equal(one(state, "a").state, "cancelled", `round ${round}`);
        state = restart(state, noonAt);
      }
      // The record still shows whether it had started.
      assert.equal(one(state, "a").claimId !== null, before.length === 2);
    }
});

test("each event is allowed only from the states in the table", () => {
  const states = {
    waiting: waiting(noon),
    triggered: must(waiting(noon), tick(noonAt + HOUR)),
    started: must(waiting(noon), tick(noonAt), claim("a", noonAt)),
  };
  states.uncertain = restart(states.started, noonAt);
  states.done = must(states.started, complete("a", noonAt));
  states.expired = must(waiting(noon), tick(start + 31 * DAY));
  states.cancelled = must(states.waiting, cancel("a", noonAt));
  assert.deepEqual(Object.keys(states), STATES);
  const now = noonAt + HOUR;
  const events = {
    approve: approve("a", now),
    claim: claim("a", noonAt),
    complete: complete("a", now),
    settle: settle("a", now, "done"),
    cancel: cancel("a", now),
    forget: forget("a", now),
  };
  assert.deepEqual(Object.keys(events), Object.keys(TRANSITIONS));
  for (const [name, state] of Object.entries(states))
    for (const [type, item] of Object.entries(events)) {
      const allowed = TRANSITIONS[type][name];
      // The triggered wait here is late, so it is claimed after an answer.
      if (type === "claim" && name === "triggered") {
        refuses(state, claim("a", now), "needs_person");
        must(state, approve("a", now), claim("a", now));
      } else if (!allowed) refuses(state, item);
      else {
        const next = must(state, item);
        if (allowed.length) assert.ok(allowed.includes(one(next, "a").state));
        else assert.equal(next.waits.length, 0);
      }
    }
});

test("a task waits for one thing at a time, and IDs aren't reused", () => {
  let state = waiting(file);
  refuses(state, add("a", job), "repeated_wait");
  refuses(state, add("b", job, { taskId: "task-a" }), "task_already_waiting");
  state = must(state, arrived(start + HOUR), claim("a", start + HOUR));
  refuses(state, add("b", job, { taskId: "task-a" }), "task_already_waiting");
  // Once it has ended, the task may wait again.
  state = must(
    state,
    complete("a", start + HOUR),
    add("b", job, { taskId: "task-a" }),
    finished(start + HOUR),
  );
  refuses(state, claim("b", start + HOUR, "claim-a"), "claim_reused");
  state = must(state, forget("a", start + HOUR));
  assert.deepEqual(
    state.waits.map((wait) => wait.waitId),
    ["b"],
  );
  refuses(state, forget("a", start), "unknown_wait");
  refuses(state, forget("b", start), "not_allowed");
});

test("two tasks that wait for the same file each go on once", () => {
  const seen = apply(
    must(create(), add("a", file), add("b", file)),
    arrived(start + HOUR),
  );
  assert.deepEqual(seen.triggered, ["a", "b"]);
  refuses(seen.state, arrived(start + HOUR), "no_change");
});

test("the list is bounded, and a full one still saves", () => {
  const long = (index) => `C:\\${index}\\`.padEnd(LIMITS.path, "ñ");
  let state = create();
  for (let index = 0; index < LIMITS.waits; index++)
    state = must(
      state,
      add(
        `w${index}`.padEnd(LIMITS.id, "w"),
        {
          kind: "file",
          path: long(index),
        },
        { taskId: `t${index}`.padEnd(LIMITS.id, "t") },
      ),
    );
  refuses(state, add("over", job), "too_many_waits");
  assert.ok(Buffer.byteLength(serialize(state)) <= LIMITS.bytes);
  reload(state);
});

test("paths and job IDs are checked as data", () => {
  for (const good of [
    path,
    "/synthetic/নমুনা ফাইল.txt",
    "C:\\Synthetic\\report final.csv",
    "c:/synthetic/.env.example",
  ])
    waiting({ kind: "file", path: good });
  for (const bad of [
    "",
    "report.csv",
    "./report.csv",
    "~/report.csv",
    "/",
    "C:\\",
    "C:report.csv",
    "\\\\server\\share\\report.csv",
    "//server/share/report.csv",
    "/\\server\\share",
    "\\\\?\\C:\\report.csv",
    "\\\\.\\pipe\\name",
    "/synthetic/../secret",
    "C:\\synthetic\\..\\secret",
    "/synthetic/folder/",
    "/synthetic//report.csv",
    "C:\\synthetic\\report.csv:stream",
    "C:\\synthetic\\*.csv",
    "C:\\synthetic\\NUL",
    "C:\\synthetic\\com1.txt",
    "C:\\synthetic\\report.",
    "/synthetic/a\nb",
    "/synthetic/a\u0000b",
    "/synthetic/a\u202egnp.exe",
    "/synthetic/\ud800",
    `/${"a".repeat(LIMITS.path)}`,
    "https://example.invalid/report.csv",
    42,
  ]) {
    refuses(create(), add("a", { kind: "file", path: bad }), "invalid_event");
    refuses(waiting(file), arrived(start, bad), "invalid_event");
  }
  for (const bad of ["", "-job", "job 1", "job;rm", "a/b", "a".repeat(65), 7])
    refuses(create(), add("a", { kind: "job", jobId: bad }), "invalid_event");
});

test("only the listed fields are kept", () => {
  for (const item of [
    add("a", file, { note: "synthetic text" }),
    add("a", { ...file, contents: "synthetic" }),
    add("a", { ...job, command: "synthetic" }),
    add("a", { kind: "webhook", url: "https://example.invalid" }),
    add("a", file, { external: "yes" }),
    add("a", file, { expiresAt: Infinity }),
    add("a a", file),
  ])
    refuses(create(), item, "invalid_event");
  refuses(create(), event("run", start), "unknown_event");
  refuses(create(), event("__proto__", start), "unknown_event");
  assert.equal(apply(create(), null).reason, "invalid_event");
  assert.deepEqual(Object.keys(one(waiting(file), "a")), [
    "waitId",
    "taskId",
    "external",
    "condition",
    "createdAt",
    "expiresAt",
    "state",
    "triggeredAt",
    "late",
    "approvedAt",
    "claimId",
    "succeeded",
  ]);
});

test("saved waits that are broken are refused whole", () => {
  const good = must(
    create(),
    add("a", noon),
    add("b", job),
    finished(start + HOUR),
    claim("b", start + HOUR),
    add("c", file),
  );
  const bad = (change) => {
    const copy = structuredClone(good);
    change(copy);
    const done = load(JSON.stringify(copy));
    assert.equal(done.ok, false, String(change));
    assert.equal(done.state, null);
    assert.throws(() => serialize(copy), /Wait conditions/, String(change));
    return done.reason;
  };
  reload(good);
  for (const [value, reason] of [
    [undefined, "not_json"],
    [42, "not_json"],
    ["", "not_json"],
    [serialize(good).slice(0, -1), "not_json"],
    ["null", "invalid_field"],
    ["[]", "invalid_field"],
    [" ".repeat(LIMITS.bytes + 1), "oversized"],
    [JSON.stringify({ ...good, version: VERSION + 1 }), "unknown_version"],
    [JSON.stringify({ waits: [] }), "unknown_version"],
  ])
    assert.equal(load(value).reason, reason);
  // serialize and load agree on these, whatever the reason.
  for (const change of [
    (s) => (s.extra = 1),
    (s) => delete s.reconciling,
    (s) => (s.waits = {}),
    (s) => (s.waits = Array(LIMITS.waits + 1).fill(s.waits[0])),
    (s) => (s.waits[0] = null),
    (s) => (s.waits[0].note = "x"),
    (s) => delete s.waits[0].late,
    (s) => (s.waits[0].state = "running"),
    (s) => (s.waits[0].expiresAt = "tomorrow"),
    (s) => (s.waits[0].condition.extra = 1),
    (s) => (s.waits[0].condition.kind = "webhook"),
    (s) => delete s.waits[0].condition.at,
    (s) => (s.waits[0].condition.at += 2 * DAY),
    (s) => (s.waits[0].condition.date = "2027-02-30"),
    (s) => (s.waits[2].condition.path = "relative"),
    (s) => (s.waits[1].condition.jobId = "../job"),
    (s) => (s.waits[1].waitId = "a"),
    (s) => (s.waits[2].taskId = "task-a"),
    (s) => (s.waits[0].createdAt = s.waits[0].expiresAt),
    (s) => (s.waits[0].expiresAt += LIMITS.aheadMs),
    // Parts that can't be true together.
    (s) => (s.waits[0].claimId = "claim-x"),
    (s) => (s.waits[0].triggeredAt = start),
    (s) => (s.waits[0].late = true),
    (s) => (s.waits[0].approvedAt = start),
    (s) => (s.waits[0].succeeded = true),
    (s) => (s.waits[1].claimId = null),
    (s) => (s.waits[1].triggeredAt = null),
    (s) => (s.waits[1].succeeded = null),
    (s) => (s.waits[1].state = "waiting"),
    // A late external continuation without an answer.
    (s) => (s.waits[1].late = true),
  ])
    bad(change);
  assert.equal(
    bad((s) =>
      s.waits.push({
        ...s.waits[1],
        waitId: "d",
        taskId: "task-d",
      }),
    ),
    "claim_reused",
  );
});

// A made-up planner that is only called when a continuation may start.
test("no model is called while nothing has happened", () => {
  let calls = 0;
  let looks = 0;
  let now = start;
  let state = must(
    create(),
    add("t", clockTime("2027-01-20", "09:00")),
    add("f", file),
    add("j", job, { expiresAt: start + 10 * DAY }),
  );
  const run = () => {
    for (const item of recover(state, now)) {
      if (item.action !== "claim") continue;
      state = must(state, claim(item.waitId, now));
      calls++;
      state = must(state, complete(item.waitId, now));
    }
  };
  // The caller's whole loop: sleep until the next time that matters.
  for (let next; (next = nextLook(state, now)) !== null; looks++) {
    assert.ok(next > now, "a wake-up that does nothing would spin");
    // Nothing until the due time has passed.
    assert.equal(calls, now < utc("2027-01-20T09:00") ? 0 : 1);
    now = next;
    state = must(state, tick(now));
    run();
    assert.ok(looks < 10);
  }
  // The job's end, the due time, then the end of the file wait.
  assert.equal(looks, 3);
  assert.equal(calls, 1);
  assert.deepEqual(
    state.waits.map((wait) => wait.state),
    ["done", "expired", "expired"],
  );
  assert.equal(nextLook(create(), now), null);
});

test("repeated events call the planner once", () => {
  let calls = 0;
  let state = must(create(), add("f", file), add("j", job));
  for (let round = 0; round < 1000; round++) {
    const now = start + round * SECOND;
    for (const item of [tick(now), arrived(now), finished(now)]) {
      const done = apply(state, item);
      state = done.state;
    }
    for (const item of recover(state, now)) {
      if (item.action !== "claim") continue;
      state = must(state, claim(item.waitId, now));
      calls++;
    }
    if (round % 100 === 99) state = restart(state, now);
  }
  assert.equal(calls, 2);
});

// A small fixed generator, so a failure can be run again.
const random = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const order = {
  waiting: 0,
  triggered: 1,
  started: 2,
  uncertain: 3,
  done: 4,
  expired: 4,
  cancelled: 4,
};

test("no mix of events, restarts and clock jumps starts a wait twice", () => {
  let claimed = 0;
  for (let seed = 1; seed <= 400; seed++) {
    const next = random(seed);
    const pick = (list) => list[Math.floor(next() * list.length)];
    let state = must(
      create(),
      add("t", noon),
      add("f", file),
      add("j", job, { external: false }),
    );
    let now = start;
    let number = 0;
    const claims = new Map();
    for (let step = 0; step < 120; step++) {
      now += pick([0, 0, SECOND, 2 * MINUTE, 7 * HOUR, -2 * MINUTE, -DAY]);
      now = Math.max(start, Math.min(now, start + 40 * DAY));
      if (next() < 0.08) {
        state = reload(state);
        continue;
      }
      const waitId = pick(["t", "f", "j"]);
      const claimId = `claim-${++number}`;
      const item = pick([
        tick(now),
        tick(pick([noonAt, now])),
        arrived(now),
        finished(now),
        ready(now),
        approve(waitId, now),
        claim(waitId, now, claimId),
        claim(waitId, now, claimId),
        complete(waitId, now, one(state, waitId).claimId ?? claimId),
        settle(waitId, now, pick(["done", "dropped"])),
        next() < 0.2 ? cancel(waitId, now) : event("away", now),
      ]);
      const before = state;
      const done = apply(state, item);
      if (!done.ok) {
        assert.equal(done.state, before);
        continue;
      }
      state = done.state;
      if (item.type === "claim") {
        claims.set(item.waitId, (claims.get(item.waitId) ?? 0) + 1);
        claimed++;
      }
      for (const wait of state.waits) {
        const was = one(before, wait.waitId).state;
        assert.ok(
          order[wait.state] > order[was] || wait.state === was,
          `seed ${seed}: ${was} -> ${wait.state}`,
        );
      }
    }
    for (const [waitId, count] of claims)
      assert.equal(count, 1, `seed ${seed}: ${waitId} started ${count} times`);
  }
  // The mix does reach the claim.
  assert.ok(claimed > 300, `only ${claimed} claims`);
});
