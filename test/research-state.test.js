// The state contract for research projects. Everything here is synthetic: the
// services are names, the "provider" is an array, and nothing is sent anywhere.
const test = require("node:test");
const assert = require("node:assert/strict");
const {
  LIMITS,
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
} = require("../app/research-state");

const projectId = "tb37-test";
const person = { by: "person" };
const runner = { by: "runner" };
const answer = (name) => ({
  ref: `answer-${name}`,
  ...fingerprint(`Synthetic answer ${name}`),
});
const promptText = (name) => `Synthetic prompt for ${name}\nনমুনা`;
const content = (name, more = {}) => ({
  kind: "service",
  label: name,
  identifier: name.toLowerCase(),
  account: null,
  thread: null,
  promptId: `prompt-${name.toLowerCase()}`,
  prompt: {
    ref: `prompt-${name.toLowerCase()}-text`,
    ...fingerprint(promptText(name)),
  },
  mode: "Deep Research",
  sourcePages: [1],
  dependsOn: [],
  ...more,
});
const project = (names = ["One", "Two"], more = {}) => {
  const made = create({
    projectId,
    at: 1,
    rows: names.map((name, index) => ({
      rowId: `row-${index + 1}`,
      order: index + 1,
      content: typeof name === "string" ? content(name) : name,
    })),
    ...more,
  });
  assert.equal(made.ok, true, `${made.reason} ${made.where}`);
  return made.state;
};
const event = (type, rowId, revision, more = {}) => ({
  type,
  projectId,
  rowId,
  revision,
  at: 2,
  ...runner,
  ...more,
});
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
const row = (state, rowId) => state.rows.find((item) => item.rowId === rowId);
const rev = (state, rowId, revision) => {
  const { revisions } = row(state, rowId);
  return revisions[(revision ?? revisions.length) - 1];
};
const advice = (state, rowId, revision) =>
  recover(state).find(
    (item) =>
      item.rowId === rowId &&
      item.revision === (revision ?? row(state, rowId).revisions.length),
  );
// A Resume names the Pause that the person was looking at.
const pause = (at = 2) => ({ type: "pause", projectId, at, ...runner });
const resume = (state, at = 2) => ({
  type: "resume",
  projectId,
  at,
  ...person,
  pause: state.pauses,
});
// The same for the person's other answers: which block, and which finding.
const unblock = (state, rowId, revision = 1, at = 2) =>
  event("unblock", rowId, revision, {
    ...person,
    at,
    block: rev(state, rowId, revision).blocks,
  });
const accept = (state, rowId, kind, more = {}) => {
  const { active, evidence } = rev(state, rowId, 1);
  return event("accept", rowId, 1, {
    ...person,
    attemptId: active,
    kind,
    finding: evidence[kind]?.finding,
    ...more,
  });
};
const shaOf = (state, rowId, revision) =>
  rev(state, rowId, revision).content.prompt.sha256;

// The steps of one row, in the order a runner takes them.
const steps = {
  approve: (r, n = 1) => event("approve", r, n, person),
  intend: (r, n = 1, a = `${r}-${n}-a1`) =>
    event("intend", r, n, { attemptId: a }),
  dispatch: (state, r, n = 1, a = `${r}-${n}-a1`) =>
    event("dispatch", r, n, {
      attemptId: a,
      promptSha256: shaOf(state, r, n),
    }),
  confirm: (r, n = 1, a = `${r}-${n}-a1`, id = `job-${a}`) =>
    event("confirm", r, n, {
      attemptId: a,
      proof: { kind: "providerReceipt", id },
    }),
  check: (r, n = 1, a = `${r}-${n}-a1`, result = "not_found") =>
    event("check", r, n, { attemptId: a, result }),
  settle: (r, outcome, n = 1, a = `${r}-${n}-a1`) =>
    event("settle", r, n, { ...person, attemptId: a, outcome }),
  observe: (r, kind, value, n = 1, a = `${r}-${n}-a1`, more = {}) =>
    event("observe", r, n, { attemptId: a, kind, value, ...more }),
  collect: (r, n = 1, a = `${r}-${n}-a1`, name = a) =>
    event("collect", r, n, { attemptId: a, result: answer(name) }),
  verify: (r, n = 1, a = `${r}-${n}-a1`) =>
    event("verify", r, n, { attemptId: a }),
};
const file = (name) => ({
  ref: `${name}.docx`,
  ...fingerprint(`File ${name}`),
});
const approved = (state, r, n = 1) => must(state, steps.approve(r, n));
const intended = (state, r, n = 1, a) => must(state, steps.intend(r, n, a));
const sent = (state, r, n = 1, a) =>
  must(intended(state, r, n, a), steps.dispatch(state, r, n, a));
const submitted = (state, r, n = 1, a) =>
  must(sent(state, r, n, a), steps.confirm(r, n, a));
const collected = (state, r, n = 1, a) => {
  state = submitted(state, r, n, a);
  return must(
    state,
    steps.observe(r, "observedMode", rev(state, r, n).content.mode, n, a),
    steps.observe(r, "responseComplete", true, n, a),
    steps.collect(r, n, a),
  );
};
const checkedOutput = (r, n = 1, a) => [
  steps.observe(r, "briefSatisfied", true, n, a),
  steps.observe(r, "fileVerified", true, n, a, { file: file(`${r}-r${n}`) }),
];
const verified = (state, r, n = 1, a) =>
  must(
    collected(state, r, n, a),
    ...checkedOutput(r, n, a),
    steps.verify(r, n, a),
  );

// --- Every state and event pair -------------------------------------------

// Written by hand from the contract, not read from the module.
const expected = {
  revise: {
    planned: ["cancelled"],
    approved: ["cancelled"],
    intent_recorded: ["cancelled"],
    submitted: ["submitted"],
    uncertain: ["uncertain"],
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
    submitted: ["cancelled"],
    uncertain: ["cancelled"],
    collected: ["cancelled"],
    blocked: ["cancelled"],
  },
  block: {
    planned: ["blocked"],
    approved: ["blocked"],
    submitted: ["blocked"],
    collected: ["blocked"],
  },
  unblock: { blocked: ["approved", "collected", "planned", "submitted"] },
  intend: { approved: ["intent_recorded"] },
  dispatch: { intent_recorded: ["uncertain"] },
  withdraw: { intent_recorded: ["approved"] },
  confirm: {
    approved: ["submitted"],
    intent_recorded: ["submitted"],
    submitted: ["submitted"],
    uncertain: ["submitted", "uncertain"],
    collected: ["collected"],
    verified: ["verified"],
    skipped: ["skipped"],
    blocked: ["blocked"],
    cancelled: ["cancelled"],
  },
  check: { uncertain: ["uncertain"] },
  settle: { uncertain: ["approved", "cancelled", "submitted"] },
  observe: { submitted: ["submitted"], collected: ["collected"] },
  accept: { submitted: ["submitted"], collected: ["collected"] },
  collect: { submitted: ["collected"] },
  verify: { collected: ["verified"] },
};
const names = [
  "planned",
  "approved",
  "intent_recorded",
  "submitted",
  "uncertain",
  "collected",
  "verified",
  "skipped",
  "blocked",
  "cancelled",
];

// Several real histories for each state, each reached through events only.
function histories() {
  const r = "row-1";
  const plan = project();
  const ready = approved(plan, r);
  // One attempt was settled as not sent, so a late receipt can still arrive.
  const again = must(
    sent(ready, r),
    steps.check(r),
    steps.settle(r, "not_sent"),
  );
  const second = `${r}-1-a2`;
  const odd = must(
    submitted(ready, r),
    steps.observe(r, "observedMode", "Search"),
    steps.observe(r, "responseComplete", true),
  );
  const oddAnswer = must(odd, steps.collect(r));
  const complete = must(collected(ready, r), ...checkedOutput(r));
  const block = event("block", r, 1, { reason: "sign_in_expired" });
  const cancel = event("cancel", r, 1, { ...person, reason: null });
  const skip = event("skip", r, 1, { ...person, reason: "user request" });
  return {
    planned: [plan],
    approved: [ready, again],
    intent_recorded: [intended(ready, r), intended(again, r, 1, second)],
    submitted: [submitted(ready, r), odd],
    uncertain: [
      sent(ready, r),
      must(sent(ready, r), steps.check(r)),
      sent(again, r, 1, second),
      must(
        sent(ready, r),
        event("revise", r, 1, { ...person, content: content("New") }),
        steps.check(r),
      ),
    ],
    collected: [collected(ready, r), oddAnswer, complete],
    verified: [verified(ready, r)],
    skipped: [must(plan, skip), must(again, skip)],
    blocked: [
      must(plan, block),
      must(again, block),
      must(odd, block),
      must(complete, block),
    ],
    cancelled: [
      must(plan, cancel),
      must(again, cancel),
      must(sent(ready, r), cancel),
      must(submitted(ready, r), cancel),
    ],
  };
}

// Every plausible payload for one event, for every attempt the row has had.
function attemptsAt(state, type) {
  const r = "row-1";
  const target = rev(state, r, 1);
  const ids = target.attempts.map((attempt) => attempt.attemptId);
  const each = (make) => ids.flatMap(make);
  const some = (items) =>
    items.length ? items : [{ attemptId: "row-1-1-none" }];
  const payloads = {
    revise: () => [{ ...person, content: content("Changed") }],
    approve: () => [person],
    skip: () => [{ ...person, reason: "user request" }],
    cancel: () => [{ ...person, reason: null }],
    block: () => [{ reason: "quota" }],
    unblock: () => [{ ...person, block: target.blocks }],
    intend: () => [{ attemptId: "row-1-1-fresh" }],
    dispatch: () =>
      some(
        each((attemptId) => [
          { attemptId, promptSha256: target.content.prompt.sha256 },
        ]),
      ),
    withdraw: () => some(each((attemptId) => [{ attemptId }])),
    confirm: () =>
      some(
        each((attemptId) => [
          { attemptId, proof: { kind: "messageIdentity", id: `m-${type}` } },
        ]),
      ),
    check: () =>
      some(each((attemptId) => [{ attemptId, result: "not_found" }])),
    settle: () =>
      some(
        each((attemptId) => [
          { ...person, attemptId, outcome: "sent" },
          { ...person, attemptId, outcome: "not_sent" },
        ]),
      ),
    observe: () =>
      some(
        each((attemptId) => [
          { attemptId, kind: "observedMode", value: null },
          { attemptId, kind: "responseComplete", value: true },
          { attemptId, kind: "briefSatisfied", value: false },
          { attemptId, kind: "fileVerified", value: false },
        ]),
      ),
    accept: () =>
      some(
        each((attemptId) => [
          {
            ...person,
            attemptId,
            kind: "observedMode",
            finding: target.evidence.observedMode?.finding ?? 1,
          },
        ]),
      ),
    collect: () =>
      some(each((attemptId) => [{ attemptId, result: answer("matrix") }])),
    verify: () => some(each((attemptId) => [{ attemptId }])),
  };
  return payloads[type]().map((more) => event(type, r, 1, more));
}

test("every state and event pair is an allowed transition or a refusal that changes nothing", () => {
  assert.deepEqual([...STATES].sort(), [...names].sort());
  assert.deepEqual(
    Object.keys(TRANSITIONS).sort(),
    Object.keys(expected).sort(),
  );
  const reached = histories();
  let pairs = 0;
  for (const type of Object.keys(expected))
    for (const from of names) {
      pairs++;
      const to = new Set();
      for (const state of reached[from]) {
        assert.equal(rev(state, "row-1", 1).state, from);
        for (const item of attemptsAt(state, type)) {
          const before = JSON.stringify(state);
          const done = apply(state, item);
          assert.equal(JSON.stringify(state), before, `${type} edited ${from}`);
          if (done.ok) to.add(rev(done.state, "row-1", 1).state);
          else {
            assert.equal(done.state, state);
            assert.match(done.reason, /^[a-z_]+$/);
          }
        }
      }
      const allowed = expected[type][from] ?? [];
      assert.deepEqual([...to].sort(), allowed, `${type} in ${from}`);
      assert.deepEqual(
        [...(TRANSITIONS[type][from] ?? [])].sort(),
        allowed,
        `table: ${type} in ${from}`,
      );
    }
  assert.equal(pairs, 160);
});

// --- Crashes ---------------------------------------------------------------

test("a crash at every point leads to the right next step after a reload", () => {
  const r = "row-1";
  const plan = project(["One"]);
  const ready = approved(plan, r);
  const held = submitted(ready, r);
  const read = must(
    held,
    steps.observe(r, "observedMode", "Deep Research"),
    steps.observe(r, "responseComplete", true),
  );
  const saved = must(read, steps.collect(r));
  const output = must(saved, ...checkedOutput(r));
  const cases = [
    ["before approval", plan, "ask", "needs_approval", "not_sent"],
    ["before the intent is saved", ready, "send", "ready", "not_sent"],
    // The saved file says only that TB was about to send. It may have.
    [
      "after the intent, before dispatch",
      intended(ready, r),
      "reconcile",
      "outcome_unknown",
      "unknown",
    ],
    [
      "after dispatch, before a receipt",
      sent(ready, r),
      "reconcile",
      "outcome_unknown",
      "unknown",
    ],
    [
      "after a check that found nothing",
      must(sent(ready, r), steps.check(r)),
      "reconcile",
      "outcome_unknown",
      "unknown",
    ],
    ["after the receipt", held, "collect", "answer_pending", "confirmed"],
    [
      "after the answer ended, before it was saved",
      read,
      "collect",
      "answer_pending",
      "confirmed",
    ],
    [
      "after the answer was saved",
      saved,
      "collect",
      "saved_answer_unverified",
      "confirmed",
    ],
    [
      "after the file was checked",
      output,
      "collect",
      "saved_answer_unverified",
      "confirmed",
    ],
    [
      "after verification",
      must(output, steps.verify(r)),
      "nothing",
      "finished",
      "confirmed",
    ],
  ];
  for (const [when, state, action, reason, effect] of cases) {
    const found = recover(reload(state));
    assert.equal(found.length, 1);
    assert.deepEqual(
      [found[0].action, found[0].reason, found[0].effect],
      [action, reason, effect],
      when,
    );
  }
});

test("an intent that reached the disk is never sent after a restart", () => {
  const r = "row-1";
  const back = reload(intended(approved(project(), r), r));
  assert.equal(rev(back, r).state, "uncertain");
  refuses(back, steps.dispatch(back, r), "already_dispatched");
  refuses(back, event("withdraw", r, 1, { attemptId: "row-1-1-a1" }));
  refuses(back, steps.intend(r, 1, "row-1-1-a2"));
  refuses(back, steps.intend("row-2"));
  assert.ok(recover(back).every((item) => item.action !== "send"));
  // Even state that skipped the loader gives the same answer.
  assert.equal(
    advice(intended(approved(project(), r), r), r).action,
    "reconcile",
  );
});

test("only a finished check and then the person settle an unknown outcome", () => {
  const r = "row-1";
  const plan = must(project(), steps.approve(r), steps.approve("row-2"));
  let state = reload(sent(plan, r));
  refuses(state, steps.settle(r, "not_sent"), "not_checked");
  refuses(state, steps.check(r, 1, undefined, "failed"), "check_failed");
  assert.equal(advice(state, r).action, "reconcile");
  state = must(state, steps.check(r));
  assert.deepEqual(
    [advice(state, r).action, advice(state, r).reason],
    ["ask", "outcome_unknown"],
  );
  refuses(
    state,
    { ...steps.settle(r, "not_sent"), ...runner },
    "person_required",
  );
  refuses(
    state,
    { ...steps.settle(r, "not_sent"), by: "model" },
    "unknown_source",
  );
  const didSend = must(state, steps.settle(r, "sent"));
  assert.equal(advice(didSend, r).action, "collect");
  assert.equal(advice(didSend, r).effect, "confirmed");
  const didNot = reload(must(state, steps.settle(r, "not_sent")));
  assert.equal(advice(didNot, r).action, "send");
  assert.equal(advice(didNot, "row-2").action, "nothing");
  // A new attempt needs a new ID. The old one stays in the history.
  refuses(didNot, steps.intend(r), "attempt_reused");
  const retry = sent(didNot, r, 1, "row-1-1-a2");
  assert.deepEqual(
    rev(retry, r).attempts.map((item) => item.effect),
    ["not_sent", "unknown"],
  );
});

test("a claim, a timer or a visible change is not proof of a submission", () => {
  const r = "row-1";
  const state = sent(approved(project(), r), r);
  const confirm = (proof, more) =>
    event("confirm", r, 1, { attemptId: "row-1-1-a1", proof, ...more });
  for (const kind of ["modelClaim", "visibleChange", "elapsedTime", "person"])
    refuses(state, confirm({ kind, id: "x" }), "not_proof");
  refuses(state, confirm({ kind: "providerReceipt", id: "" }), "not_proof");
  refuses(state, confirm(undefined), "not_proof");
  refuses(
    state,
    confirm({ kind: "providerReceipt", id: "job" }, { by: "model" }),
    "unknown_source",
  );
  // Time alone changes nothing, however much of it passes.
  const late = { ...steps.check(r), at: 9 * 60 * 60 * 1000 };
  assert.equal(rev(must(state, late), r).state, "uncertain");
  assert.equal(
    rev(must(state, confirm({ kind: "messageIdentity", id: "m1" })), r).state,
    "submitted",
  );
});

// --- The 37A correction -----------------------------------------------------

// The same rows, names and modes as the 37A fixture in PR #18, retyped here so
// neither depends on the other.
const rows37a = [
  ["Qwen", "service", "qwen", "Deep Research"],
  ["Claude", "service", "claude", "Deep Research"],
  ["ChatGPT", "service", "chatgpt", "Deep Research"],
  ["Gemini", "service", "gemini", "Deep Research"],
  ["Grok", "service", "grok", "Search"],
  ["Bot A", "bot", "bot-northwind", "Deep Research"],
  ["Bot B", "bot", "bot-tidewater", "Search"],
  ["Bot C", "bot", "bot-lantern", "Chat"],
];
const content37a = ([label, kind, identifier, mode], suffix = "") =>
  content(label, {
    label,
    kind,
    identifier,
    mode,
    promptId: kind === "bot" ? `prompt-${identifier}` : "prompt-common",
    prompt: {
      ref: `text-${identifier}${suffix}`,
      ...fingerprint(
        (kind === "bot" ? `Only for ${label}` : "Common prompt") + suffix,
      ),
    },
    sourcePages: kind === "bot" ? [5] : [2, 3],
  });

test("the 37A correction gives four original and three revised submissions, one skip and no duplicates", () => {
  let state = create({
    projectId,
    at: 1,
    rows: rows37a.map((item, index) => ({
      rowId: `row-${index + 1}`,
      order: index + 1,
      content: content37a(item),
    })),
  }).state;
  assert.ok(recover(state).every((item) => item.action === "ask"));
  state = applyAll(
    state,
    rows37a.map((_, index) => steps.approve(`row-${index + 1}`)),
  ).state;

  // The ledger is kept by the pretend service, not by the module under test.
  const ledger = [];
  let corrected = false;
  for (let turn = 0; turn < 20; turn++) {
    state = reload(state);
    const ready = recover(state).filter((item) => item.action === "send");
    if (!ready.length) break;
    assert.equal(ready.length, 1);
    const [{ rowId, revision }] = ready;
    const attemptId = `${rowId}-${revision}-a1`;
    state = intended(state, rowId, revision);
    const going = apply(state, steps.dispatch(state, rowId, revision));
    assert.equal(going.ok, true);
    state = going.state;
    ledger.push({
      rowId,
      revision,
      identifier: rev(state, rowId, revision).content.identifier,
      sha256: shaOf(state, rowId, revision),
    });
    state = must(state, steps.confirm(rowId, revision, attemptId));
    if (rowId === "row-4") {
      // “Add Bangladesh only to the remaining prompts and skip Grok.”
      corrected = true;
      const later = ["row-6", "row-7", "row-8"];
      const done = applyAll(state, [
        event("skip", "row-5", 1, { ...person, reason: "user request" }),
        ...later.map((id, index) =>
          event("revise", id, 1, {
            ...person,
            content: content37a(rows37a[index + 5], "-bn"),
          }),
        ),
      ]);
      assert.equal(done.ok, true);
      state = reload(done.state);
      // The new wording waits for the person, and the fourth job goes on.
      assert.ok(later.every((id) => advice(state, id).action === "ask"));
      assert.equal(advice(state, "row-4").action, "collect");
      refuses(state, steps.approve("row-6", 1), "superseded");
      state = must(state, ...later.map((id) => steps.approve(id, 2)));
    }
    state = must(
      state,
      steps.observe(
        rowId,
        "observedMode",
        rev(state, rowId, revision).content.mode,
        revision,
      ),
      steps.observe(rowId, "responseComplete", true, revision),
      steps.collect(rowId, revision),
      ...checkedOutput(rowId, revision),
      steps.verify(rowId, revision),
    );
  }
  assert.equal(corrected, true);
  assert.deepEqual(
    ledger.map((item) => `${item.rowId}@${item.revision}:${item.identifier}`),
    [
      "row-1@1:qwen",
      "row-2@1:claude",
      "row-3@1:chatgpt",
      "row-4@1:gemini",
      "row-6@2:bot-northwind",
      "row-7@2:bot-tidewater",
      "row-8@2:bot-lantern",
    ],
  );
  assert.equal(new Set(ledger.slice(0, 4).map((i) => i.sha256)).size, 1);
  assert.equal(new Set(ledger.slice(4).map((i) => i.sha256)).size, 3);
  assert.equal(rev(state, "row-5").state, "skipped");
  assert.equal(rev(state, "row-5").reason, "user request");
  assert.equal(rev(state, "row-5").attempts.length, 0);
  for (const id of ["row-6", "row-7", "row-8"]) {
    const old = rev(state, id, 1);
    assert.deepEqual([old.state, old.reason], ["cancelled", "superseded"]);
    assert.equal(old.attempts.length, 0);
    assert.notEqual(old.content.prompt.sha256, shaOf(state, id, 2));
  }
  assert.equal(
    state.rows.filter((item) => item.revisions.at(-1).state === "verified")
      .length,
    7,
  );
  assert.ok(recover(state).every((item) => item.action === "nothing"));
});

// --- Revisions --------------------------------------------------------------

test("a correction keeps the old revision and a late answer stays with it", () => {
  const r = "row-1";
  let state = submitted(approved(project(), r), r);
  const old = JSON.stringify(rev(state, r, 1).content);
  state = must(
    state,
    event("revise", r, 1, { ...person, content: content("Changed") }),
    steps.approve(r, 2),
  );
  // The first job is still running, so the second one waits.
  assert.equal(advice(state, r, 1).action, "collect");
  assert.deepEqual(
    [advice(state, r, 2).action, advice(state, r, 2).reason],
    ["nothing", "waiting_for_result"],
  );
  refuses(state, steps.intend(r, 2), "waiting_for_result");
  const fresh = JSON.stringify(rev(state, r, 2));
  state = must(
    state,
    steps.observe(r, "observedMode", "Deep Research"),
    steps.observe(r, "responseComplete", true),
    steps.collect(r, 1),
  );
  assert.equal(rev(state, r, 1).result.ref, "answer-row-1-1-a1");
  assert.equal(JSON.stringify(rev(state, r, 1).content), old);
  assert.equal(JSON.stringify(rev(state, r, 2)), fresh);
  refuses(state, event("revise", r, 1, { ...person, content: content("X") }));
  refuses(state, steps.approve(r, 3), "unknown_revision");
  state = must(state, ...checkedOutput(r), steps.verify(r));
  assert.equal(advice(state, r, 2).action, "send");
});

test("an unknown send of an older revision still holds back the new one", () => {
  const r = "row-1";
  let state = must(
    sent(approved(project(), r), r),
    event("revise", r, 1, { ...person, content: content("Changed") }),
    steps.approve(r, 2),
  );
  state = reload(state);
  assert.equal(advice(state, r, 1).action, "reconcile");
  refuses(state, steps.intend(r, 2), "waiting_for_result");
  state = must(state, steps.check(r), steps.settle(r, "not_sent"));
  // The old wording is not offered again.
  assert.equal(rev(state, r, 1).state, "cancelled");
  assert.equal(advice(state, r, 2).action, "send");
});

// --- Late, repeated and misplaced events -------------------------------------

test("repeated receipts and answers change nothing, and a different one is a conflict", () => {
  const r = "row-1";
  let state = submitted(approved(project(), r), r);
  refuses(state, steps.confirm(r), "duplicate");
  refuses(
    state,
    steps.confirm(r, 1, "row-1-1-a1", "other-job"),
    "proof_conflict",
  );
  // A second kind of proof is kept beside the first.
  state = must(
    state,
    event("confirm", r, 1, {
      attemptId: "row-1-1-a1",
      proof: { kind: "messageIdentity", id: "message-1" },
    }),
  );
  state = verified(approved(project(), r), r);
  refuses(state, steps.confirm(r), "duplicate");
  refuses(state, steps.collect(r), "duplicate");
  refuses(state, steps.collect(r, 1, undefined, "other"), "result_conflict");
  // An old message on the same service can't prove a new submission.
  const twice = project(["Same", "Same"]);
  let next = verified(approved(twice, r), r);
  next = sent(approved(next, "row-2"), "row-2");
  refuses(
    next,
    steps.confirm("row-2", 1, "row-2-1-a1", "job-row-1-1-a1"),
    "proof_in_use",
  );
});

test("one proof can't confirm two submissions, live or in a saved file", () => {
  const first = "row-1-1-a1";
  const second = "row-2-1-a1";
  const confirm = (r, attemptId, kind, id) =>
    event("confirm", r, 1, { attemptId, proof: { kind, id } });
  const pair = (one, two) => {
    const state = project([one, two], { maxUnresolved: 2 });
    const both = approved(approved(state, "row-1"), "row-2");
    return sent(sent(both, "row-1"), "row-2");
  };
  const same = content("Same");
  const mine = { ...same, account: "A" };
  for (const kind of ["providerReceipt", "messageIdentity"]) {
    // The same destination and account: refused both ways.
    for (const shared of [same, mine]) {
      const waiting = must(
        pair(shared, shared),
        confirm("row-1", first, kind, "proof-1"),
      );
      refuses(
        waiting,
        confirm("row-2", second, kind, "proof-1"),
        "proof_in_use",
      );
      const good = must(waiting, confirm("row-2", second, kind, "proof-2"));
      assert.deepEqual(reload(good), good);
      const copy = JSON.parse(serialize(good));
      copy.rows[1].revisions[0].attempts[0][kind] = "proof-1";
      const { ok, reason, where, state } = load(JSON.stringify(copy));
      assert.deepEqual(
        { ok, reason, where, state },
        { ok: false, reason: "proof_in_use", where: "row-2", state: null },
      );
      assert.throws(() => serialize(copy), /proof_in_use/);
    }
    // Another account or destination numbers its own jobs, so both are true.
    for (const [one, two] of [
      [mine, { ...same, account: "B" }],
      [mine, same],
      [{ ...same, account: "null" }, same],
      [same, content("Other")],
    ]) {
      const good = must(
        pair(one, two),
        confirm("row-1", first, kind, "proof-1"),
        confirm("row-2", second, kind, "proof-1"),
      );
      assert.deepEqual(reload(good), good);
      for (const r of ["row-1", "row-2"])
        assert.equal(advice(good, r).effect, "confirmed");
    }
  }
  // A receipt and a message ID are different things, even when they look alike.
  const mixed = must(
    pair(same, same),
    confirm("row-1", first, "providerReceipt", "7"),
    confirm("row-1", first, "messageIdentity", "7"),
    confirm("row-2", second, "messageIdentity", "8"),
  );
  assert.deepEqual(reload(mixed), mixed);
});

test("one proof can't confirm two attempts or revisions of one row", () => {
  const r = "row-1";
  const [a1, a2] = ["row-1-1-a1", "row-1-1-a2"];
  // Settled as not sent, sent again, and then the first receipt turned up.
  let state = must(
    sent(approved(project(), r), r),
    steps.check(r),
    steps.settle(r, "not_sent"),
  );
  state = must(submitted(state, r, 1, a2), steps.confirm(r, 1, a1));
  state = must(
    state,
    event("cancel", r, 1, person),
    event("revise", r, 1, { ...person, content: content("One") }),
  );
  state = submitted(approved(state, r, 2), r, 2);
  assert.deepEqual(reload(state), state);
  for (const [n, index] of [
    [1, 1],
    [2, 0],
  ]) {
    const copy = JSON.parse(serialize(state));
    rev(copy, r, n).attempts[index].providerReceipt = `job-${a1}`;
    assert.equal(load(JSON.stringify(copy)).reason, "proof_in_use");
  }
});

test("events for another project, row, revision or attempt are refused", () => {
  const r = "row-1";
  const state = sent(approved(project(), r), r);
  refuses(state, { ...steps.confirm(r), projectId: "other" }, "other_project");
  refuses(state, steps.confirm("row-9"), "unknown_row");
  refuses(state, steps.confirm(r, 2), "unknown_revision");
  refuses(state, steps.confirm(r, 1, "row-9-a1"), "unknown_attempt");
  refuses(state, steps.confirm("row-2", 1, "row-1-1-a1"), "unknown_attempt");
  refuses(state, { ...steps.confirm(r), type: "finish" }, "unknown_event");
  refuses(state, { ...steps.confirm(r), type: "toString" }, "unknown_event");
  refuses(state, { ...steps.confirm(r), at: "now" }, "invalid_event");
  for (const bad of [null, undefined, 3, "confirm", []])
    assert.equal(apply(state, bad).reason, "invalid_event");
  const loop = { ...steps.confirm(r) };
  loop.self = loop;
  assert.equal(apply(state, loop).reason, "invalid_event");
});

test("a late receipt stops a second send that has not gone out yet", () => {
  const r = "row-1";
  const again = must(
    sent(approved(project(), r), r),
    steps.check(r),
    steps.settle(r, "not_sent"),
  );
  const caught = must(again, steps.confirm(r));
  assert.equal(rev(caught, r).state, "submitted");
  refuses(caught, steps.intend(r, 1, "row-1-1-a2"));
  // The same between the second intent and its dispatch.
  let racing = intended(again, r, 1, "row-1-1-a2");
  racing = must(racing, steps.confirm(r));
  assert.deepEqual(
    rev(racing, r).attempts.map((item) => item.effect),
    ["confirmed", "not_sent"],
  );
  refuses(racing, steps.dispatch(racing, r, 1, "row-1-1-a2"));
  // Too late to prevent: both are on record, and nothing is overwritten.
  let both = must(sent(again, r, 1, "row-1-1-a2"), steps.confirm(r));
  assert.equal(rev(both, r).state, "uncertain");
  assert.equal(advice(both, r).attemptId, "row-1-1-a2");
  both = must(
    both,
    steps.check(r, 1, "row-1-1-a2"),
    steps.settle(r, "not_sent", 1, "row-1-1-a2"),
  );
  assert.equal(rev(both, r).state, "submitted");
  assert.equal(advice(both, r).attemptId, "row-1-1-a1");
  // A blocked row doesn't forget it either.
  const blocked = must(
    again,
    event("block", r, 1, { reason: "quota" }),
    steps.confirm(r),
    event("unblock", r, 1, { ...person, block: 1 }),
  );
  assert.equal(rev(blocked, r).state, "submitted");
});

test("after several sends that the person says never went out, TB asks for a correction", () => {
  const r = "row-1";
  let state = approved(project(), r);
  for (let n = 1; n <= LIMITS.attempts; n++) {
    assert.equal(advice(state, r).action, "send");
    const id = `row-1-1-a${n}`;
    state = must(
      sent(state, r, 1, id),
      steps.check(r, 1, id),
      steps.settle(r, "not_sent", 1, id),
    );
  }
  assert.deepEqual(
    [advice(state, r).action, advice(state, r).reason],
    ["ask", "too_many_attempts"],
  );
  refuses(state, steps.intend(r, 1, "row-1-1-a9"), "too_many_attempts");
});

// --- Dispatch ----------------------------------------------------------------

test("one attempt is dispatched once", () => {
  const r = "row-1";
  const state = sent(approved(project(), r), r);
  refuses(state, steps.dispatch(state, r), "already_dispatched");
  refuses(state, steps.intend(r, 1, "row-1-1-a2"));
  const held = must(state, steps.confirm(r));
  refuses(held, steps.dispatch(held, r), "already_dispatched");
});

test("cancel, skip, a correction and pause each win a race with dispatch", () => {
  const r = "row-1";
  const state = intended(approved(project(), r), r);
  const dispatch = steps.dispatch(state, r);
  const cancelled = must(
    state,
    event("cancel", r, 1, { ...person, reason: null }),
  );
  refuses(cancelled, dispatch, "stale_attempt");
  assert.equal(advice(cancelled, r).effect, "not_sent");
  refuses(must(state, event("skip", r, 1, person)), dispatch);
  refuses(
    must(
      state,
      event("revise", r, 1, { ...person, content: content("Changed") }),
    ),
    dispatch,
  );
  const paused = must(state, pause(3));
  refuses(paused, dispatch, "paused");
  // Nothing went out, so the row can wait for the person to resume.
  const waiting = must(
    paused,
    event("withdraw", r, 1, { attemptId: "row-1-1-a1" }),
  );
  assert.deepEqual(
    [advice(waiting, r).action, advice(waiting, r).reason],
    ["nothing", "paused"],
  );
  refuses(waiting, { ...resume(waiting, 4), ...runner }, "person_required");
  const going = must(waiting, resume(waiting, 4));
  assert.equal(advice(going, r).action, "send");
});

test("an old Resume never ends a later Pause, even after a reload or at the same time", () => {
  const r = "row-1";
  const told = (state) => [advice(state, r).action, advice(state, r).reason];
  for (const [first, second, third] of [
    [3, 4, 5],
    [4, 4, 4],
  ])
    for (const back of [reload, (state) => state]) {
      const paused = must(approved(project(), r), pause(first));
      const old = resume(paused, second);
      const going = back(must(paused, old));
      assert.deepEqual(told(going), ["send", "ready"]);
      refuses(going, old, "duplicate");
      const again = back(must(going, pause(third)));
      refuses(again, old, "stale_pause");
      // A later clock doesn't make it a new decision.
      refuses(again, { ...old, at: 99 }, "stale_pause");
      assert.deepEqual(told(again), ["nothing", "paused"]);
      // The person still can, by answering the Pause that is in force.
      const fresh = resume(again, third);
      const on = back(must(again, fresh));
      assert.deepEqual(told(on), ["send", "ready"]);
      refuses(on, fresh, "duplicate");
      refuses(on, old, "stale_pause");
    }
});

test("a Resume must name the Pause it answers", () => {
  const paused = must(project(), pause());
  for (const bad of [undefined, null, "1", 1.5, -1, true])
    refuses(paused, { ...resume(paused), pause: bad }, "invalid_event");
  refuses(paused, { ...resume(paused), pause: 0 }, "stale_pause");
  refuses(paused, { ...resume(paused), pause: 2 }, "stale_pause");
  // Nothing was ever paused.
  refuses(project(), { ...resume(project()), pause: 0 }, "duplicate");
});

test("Pause pressed again wins over a Resume that was on its way", () => {
  const first = must(approved(project(), "row-1"), pause());
  const late = resume(first);
  const second = must(reload(first), pause());
  refuses(second, late, "stale_pause");
  assert.equal(advice(second, "row-1").reason, "paused");
  // A Pause is never refused. An old one that arrives late only stops TB, and
  // no Resume from before it can undo that.
  const going = must(second, resume(second));
  const stopped = must(going, pause());
  refuses(stopped, resume(second), "stale_pause");
  assert.equal(advice(must(stopped, resume(stopped)), "row-1").reason, "ready");
});

test("cancelling after dispatch keeps the fact that it may have been sent", () => {
  const r = "row-1";
  let state = must(
    sent(approved(project(), r), r),
    event("cancel", r, 1, { ...person, reason: null }),
  );
  state = reload(state);
  assert.deepEqual(
    [advice(state, r).action, advice(state, r).effect],
    ["nothing", "unknown"],
  );
  state = must(state, steps.confirm(r));
  assert.equal(rev(state, r).state, "cancelled");
  assert.equal(advice(state, r).effect, "confirmed");
  refuses(state, steps.collect(r), "not_allowed");
});

test("the text about to be sent must be the approved text", () => {
  const r = "row-1";
  const state = intended(approved(project(), r), r);
  refuses(
    state,
    { ...steps.dispatch(state, r), promptSha256: fingerprint("Other").sha256 },
    "prompt_changed",
  );
  refuses(
    state,
    { ...steps.dispatch(state, r), promptSha256: undefined },
    "prompt_changed",
  );
});

test("rows go out one at a time and in order by default", () => {
  let state = project(["One", "Two", "Three"]);
  state = must(state, ...[1, 2, 3].map((n) => steps.approve(`row-${n}`)));
  const sends = () =>
    recover(state)
      .filter((item) => item.action === "send")
      .map((item) => item.rowId);
  assert.deepEqual(sends(), ["row-1"]);
  refuses(state, steps.intend("row-2"), "waiting_for_earlier_row");
  state = collected(state, "row-1");
  assert.deepEqual(sends(), []);
  refuses(state, steps.intend("row-2"), "waiting_for_result");
  state = must(state, ...checkedOutput("row-1"), steps.verify("row-1"));
  assert.deepEqual(sends(), ["row-2"]);
  // A project can be created with a higher limit. Order still holds.
  state = project(["One", "Two", "Three"], { maxUnresolved: 2 });
  state = must(state, ...[1, 2, 3].map((n) => steps.approve(`row-${n}`)));
  assert.deepEqual(sends(), ["row-1", "row-2"]);
  refuses(state, steps.intend("row-2"), "waiting_for_earlier_row");
  state = submitted(submitted(state, "row-1"), "row-2");
  assert.deepEqual(sends(), []);
  refuses(state, steps.intend("row-3"), "waiting_for_result");
  // Not for a corrected row whose first send isn't settled, whatever the limit.
  state = project(["One"], { maxUnresolved: 2 });
  state = must(
    sent(approved(state, "row-1"), "row-1"),
    event("revise", "row-1", 1, { ...person, content: content("Changed") }),
    steps.approve("row-1", 2),
  );
  assert.deepEqual(sends(), []);
  refuses(state, steps.intend("row-1", 2), "waiting_for_result");
});

// --- Dependencies --------------------------------------------------------------

test("missing inputs, cycles and inputs that come later are refused", () => {
  const make = (...inputs) =>
    create({
      projectId,
      at: 1,
      rows: inputs.map((dependsOn, index) => ({
        rowId: `row-${index + 1}`,
        order: index + 1,
        content: content(`N${index}`, { dependsOn }),
      })),
    });
  assert.equal(make([], ["row-9"]).reason, "missing_input");
  assert.equal(make([], ["row-9"]).where, "row-2");
  assert.equal(make(["row-1"]).reason, "cycle");
  assert.equal(make(["row-3"], ["row-1"], ["row-2"]).reason, "cycle");
  assert.equal(make(["row-2"], []).reason, "input_after_row");
  assert.equal(make([], ["row-1", "row-1"]).reason, "repeated_input");
  assert.equal(make([], ["row-1"], ["row-1", "row-2"]).ok, true);
  // A correction can't introduce one either.
  const state = make([], ["row-1"]).state;
  const revise = (dependsOn) =>
    event("revise", "row-1", 1, {
      ...person,
      content: content("N", { dependsOn }),
    });
  refuses(state, revise(["row-2"]), "cycle");
  refuses(state, revise(["row-8"]), "missing_input");
});

test("a row waits for its verified inputs and goes stale when one is corrected", () => {
  let state = project([
    content("One"),
    content("Two", { dependsOn: ["row-1"] }),
    content("Three", { dependsOn: ["row-2"] }),
    content("Four"),
  ]);
  state = must(state, ...[1, 2, 3, 4].map((n) => steps.approve(`row-${n}`)));
  state = verified(state, "row-1");
  state = verified(state, "row-2");
  assert.deepEqual(rev(state, "row-2").attempts[0].inputs, [
    { rowId: "row-1", revision: 1 },
  ]);
  const ready = intended(state, "row-3");
  const revise = event("revise", "row-1", 1, {
    ...person,
    content: content("Changed"),
  });
  state = reload(must(state, revise));
  // Through the chain, and not beyond it. The old output stays.
  assert.deepEqual(
    state.rows.map((item) => item.revisions.at(-1).stale),
    [false, true, true, false],
  );
  assert.equal(advice(state, "row-2").reason, "stale_output");
  assert.equal(rev(state, "row-2").result.ref, "answer-row-2-1-a1");
  assert.deepEqual(
    [advice(state, "row-3").action, advice(state, "row-3").reason],
    ["ask", "stale_input"],
  );
  refuses(state, steps.intend("row-3"), "stale_input");
  // Also between the intent and dispatch.
  const raced = must(ready, revise);
  refuses(raced, steps.dispatch(raced, "row-3"), "stale_input");
  // A reviewed new revision clears it.
  state = verified(approved(state, "row-1", 2), "row-1", 2);
  state = must(
    state,
    event("revise", "row-2", 1, {
      ...person,
      content: content("Two", { dependsOn: ["row-1"] }),
    }),
  );
  state = verified(approved(state, "row-2", 2), "row-2", 2);
  assert.deepEqual(rev(state, "row-2").attempts[0].inputs, [
    { rowId: "row-1", revision: 2 },
  ]);
});

test("a row whose input was skipped asks instead of sending without it", () => {
  let state = project([
    content("One"),
    content("Two", { dependsOn: ["row-1"] }),
  ]);
  state = must(
    state,
    event("skip", "row-1", 1, person),
    steps.approve("row-2"),
  );
  assert.deepEqual(
    [advice(state, "row-2").action, advice(state, "row-2").reason],
    ["ask", "input_unavailable"],
  );
  refuses(state, steps.intend("row-2"), "input_unavailable");
});

// --- Evidence --------------------------------------------------------------------

test("each kind of evidence is separate and verification needs all of them", () => {
  const r = "row-1";
  const attemptId = "row-1-1-a1";
  let state = submitted(approved(project(), r), r);
  refuses(state, steps.collect(r), "response_incomplete");
  state = must(state, steps.observe(r, "responseComplete", false));
  refuses(state, steps.collect(r), "response_incomplete");
  state = must(
    state,
    steps.observe(r, "responseComplete", true),
    steps.collect(r),
  );
  refuses(state, steps.verify(r), "mode_not_confirmed");
  // The requested mode is never copied into the observed one.
  assert.equal(rev(state, r).content.mode, "Deep Research");
  assert.equal(rev(state, r).evidence.observedMode, null);
  state = must(state, steps.observe(r, "observedMode", "Search"));
  refuses(state, steps.verify(r), "mode_not_confirmed");
  assert.equal(advice(state, r).reason, "mode_not_confirmed");
  refuses(state, accept(state, r, "observedMode", runner), "person_required");
  state = must(state, accept(state, r, "observedMode"));
  assert.deepEqual(
    [
      rev(state, r).evidence.observedMode.value,
      rev(state, r).evidence.observedMode.accepted,
    ],
    ["Search", true],
  );
  refuses(state, accept(state, r, "observedMode"), "duplicate");
  refuses(state, accept(state, r, "fileVerified"), "invalid_event");
  refuses(
    state,
    accept(state, r, "briefSatisfied", { finding: 1 }),
    "nothing_to_accept",
  );
  refuses(state, steps.verify(r), "brief_not_satisfied");
  state = must(state, steps.observe(r, "briefSatisfied", false));
  assert.deepEqual(
    [advice(state, r).action, advice(state, r).reason],
    ["ask", "brief_not_satisfied"],
  );
  state = must(state, accept(state, r, "briefSatisfied"));
  refuses(state, steps.verify(r), "file_not_verified");
  // A failed export is tried again from the saved answer.
  state = must(state, steps.observe(r, "fileVerified", false));
  assert.equal(advice(state, r).action, "collect");
  refuses(state, steps.verify(r), "file_not_verified");
  refuses(state, steps.observe(r, "fileVerified", true));
  state = must(
    state,
    steps.observe(r, "fileVerified", true, 1, attemptId, { file: file("a") }),
    steps.verify(r),
  );
  assert.equal(rev(state, r).state, "verified");
});

test("a blocked row goes back to where it was only when the person says so", () => {
  const r = "row-1";
  for (const make of [
    (state) => state,
    (state) => approved(state, r),
    (state) => submitted(approved(state, r), r),
    (state) => collected(approved(state, r), r),
  ]) {
    const before = make(project());
    let state = must(before, event("block", r, 1, { reason: "provider asks" }));
    state = reload(state);
    assert.deepEqual(
      [advice(state, r).action, advice(state, r).reason],
      ["ask", "blocked"],
    );
    refuses(state, { ...unblock(state, r), ...runner }, "person_required");
    state = must(state, unblock(state, r));
    assert.equal(rev(state, r).state, rev(before, r).state);
  }
  // Something already sent is cancelled, not skipped.
  const running = must(
    submitted(approved(project(), r), r),
    event("block", r, 1, { reason: "provider asks" }),
  );
  refuses(running, event("skip", r, 1, person), "already_sent");
});

test("an old unblock never lifts a later block, even after a reload or at the same time", () => {
  const r = "row-1";
  const block = (reason, at) => event("block", r, 1, { reason, at });
  for (const make of [
    (state) => state,
    (state) => approved(state, r),
    (state) => submitted(approved(state, r), r),
    (state) => collected(approved(state, r), r),
  ])
    for (const [first, second, third] of [
      [3, 4, 5],
      [4, 4, 4],
    ])
      for (const back of [reload, (state) => state]) {
        const before = make(project());
        const one = must(before, block("sign in again", first));
        const old = unblock(one, r, 1, second);
        const going = back(must(one, old));
        assert.equal(advice(going, r).action, advice(before, r).action);
        refuses(going, old, "not_allowed");
        const two = back(must(going, block("over the quota", third)));
        refuses(two, old, "stale_block");
        // A later clock doesn't make it a new decision.
        refuses(two, { ...old, at: 99 }, "stale_block");
        assert.equal(advice(two, r).reason, "blocked");
        // The person still can, by answering the block in force.
        const fresh = unblock(two, r, 1, third);
        const on = back(must(two, fresh));
        assert.equal(rev(on, r).state, rev(before, r).state);
        refuses(on, fresh, "not_allowed");
        refuses(on, old, "not_allowed");
      }
});

test("an unblock must name the block it answers", () => {
  const r = "row-1";
  const blocked = must(project(), event("block", r, 1, { reason: "quota" }));
  for (const bad of [undefined, null, "1", 1.5, -1, 0, true])
    refuses(blocked, { ...unblock(blocked, r), block: bad }, "invalid_event");
  refuses(blocked, { ...unblock(blocked, r), block: 2 }, "stale_block");
});

test("an old accept never accepts a later finding, even after a reload or at the same time", () => {
  const r = "row-1";
  const base = collected(approved(project(), r), r);
  const values = {
    // Back to the first value is a new finding too. The person was last told
    // something else.
    observedMode: ["Search", "Chat", "Search"],
    briefSatisfied: [false, true, false],
  };
  for (const [kind, [one, two, three]] of Object.entries(values))
    for (const times of [
      [3, 4, 5],
      [4, 4, 4],
    ])
      for (const back of [reload, (state) => state]) {
        const see = (value, at) => ({ ...steps.observe(r, kind, value), at });
        const accepted = (state) => rev(state, r).evidence[kind].accepted;
        const first = back(must(base, see(one, times[0])));
        const old = accept(first, r, kind, { at: times[1] });
        const taken = back(must(first, old));
        assert.equal(accepted(taken), true);
        for (const from of [first, taken]) {
          const second = back(must(from, see(two, times[2])));
          refuses(second, old, "stale_finding");
          const third = back(must(second, see(three, times[2])));
          refuses(third, old, "stale_finding");
          refuses(third, { ...old, at: 99 }, "stale_finding");
          assert.equal(accepted(third), false);
          // The person still can, by answering the finding in force.
          const fresh = accept(third, r, kind, { at: times[2] });
          const done = back(must(third, fresh));
          assert.equal(accepted(done), true);
          refuses(done, fresh, "duplicate");
          refuses(done, old, "stale_finding");
        }
        refuses(taken, old, "duplicate");
        // Looking again and finding the same is still what was accepted.
        const same = must(taken, see(one, times[2]));
        assert.equal(accepted(same), true);
        refuses(same, old, "duplicate");
      }
});

test("an accept on its way still fits when the same thing is seen again", () => {
  const r = "row-1";
  const see = (value) => steps.observe(r, "observedMode", value);
  for (const value of ["Search", null]) {
    const first = must(submitted(approved(project(), r), r), see(value));
    const late = accept(first, r, "observedMode");
    const again = must(reload(first), see(value), late);
    assert.equal(rev(again, r).evidence.observedMode.accepted, true);
  }
});

test("an accept must name the finding it answers", () => {
  const r = "row-1";
  const state = must(
    submitted(approved(project(), r), r),
    steps.observe(r, "observedMode", "Chat"),
  );
  const good = accept(state, r, "observedMode");
  for (const bad of [undefined, null, "1", 1.5, -1, 0, true])
    refuses(state, { ...good, finding: bad }, "invalid_event");
  refuses(state, { ...good, finding: 2 }, "stale_finding");
  // The requested mode needs no accepting.
  const right = must(state, steps.observe(r, "observedMode", "Deep Research"));
  refuses(right, accept(right, r, "observedMode"), "nothing_to_accept");
});

// --- Saved state -----------------------------------------------------------------

test("a batch is applied completely or not at all", () => {
  const state = project();
  const done = applyAll(state, [
    steps.approve("row-1"),
    steps.approve("row-9"),
  ]);
  assert.deepEqual(
    [done.ok, done.reason, done.index, done.state],
    [false, "unknown_row", 1, state],
  );
  assert.equal(rev(state, "row-1").state, "planned");
  // An intent has to be saved before dispatch, so they can't share a batch.
  const ready = approved(state, "row-1");
  assert.equal(
    applyAll(ready, [steps.intend("row-1"), steps.dispatch(ready, "row-1")])
      .reason,
    "dispatch_in_batch",
  );
});

test("prompt text is kept by reference and is never cut", () => {
  const long = `${"দীর্ঘ প্রম্পট ".repeat(20000)}শেষ`;
  const print = fingerprint(long);
  assert.equal(print.bytes, Buffer.byteLength(long));
  assert.notEqual(print.sha256, fingerprint(long.slice(0, -1)).sha256);
  assert.notEqual(
    fingerprint("a\nb").sha256,
    fingerprint("a\r\nb").sha256,
    "line breaks count",
  );
  assert.throws(() => fingerprint("\ud800"), TypeError);
  assert.throws(() => fingerprint(null), TypeError);
  const state = project([
    content("Long", { prompt: { ref: "prompt-long", ...print } }),
  ]);
  assert.ok(serialize(state).length < 1500);
  const withText = content("One");
  withText.prompt.text = long;
  const refused = create({
    projectId,
    at: 1,
    rows: [{ rowId: "row-1", order: 1, content: withText }],
  });
  assert.equal(refused.reason, "invalid_field");
  // Too long is refused. It isn't shortened.
  refuses(
    project(),
    event("block", "row-1", 1, { reason: "x".repeat(LIMITS.reason + 1) }),
    "invalid_field",
  );
});

test("the loader refuses unknown versions, oversized input and anything altered", () => {
  const r = "row-1";
  let good = project([
    content("One"),
    content("Two", { dependsOn: ["row-1"] }),
  ]);
  good = verified(approved(good, r), r);
  good = sent(approved(good, "row-2"), "row-2");
  assert.deepEqual(reload(good), good);
  const altered = (edit) => {
    const copy = JSON.parse(serialize(good));
    edit(copy, copy.rows[0].revisions[0], copy.rows[1].revisions[0]);
    return load(JSON.stringify(copy));
  };
  assert.equal(
    altered((s) => (s.version = VERSION + 1)).reason,
    "unknown_version",
  );
  assert.equal(altered((s) => delete s.version).reason, "unknown_version");
  // Version 1 didn't say which Pause was in force, so it can't be continued.
  const older = (s) => {
    s.version = 1;
    delete s.pauses;
  };
  assert.equal(altered(older).reason, "unknown_version");
  assert.equal(load("{").reason, "not_json");
  for (const text of ["", "null", "[]", "3"])
    assert.equal(load(text).ok, false);
  assert.equal(load(undefined).reason, "not_json");
  assert.equal(load(" ".repeat(LIMITS.bytes + 1)).reason, "oversized");
  const broken = {
    "extra field": (s) => (s.note = "x"),
    "prompt text": (s, one) => (one.content.prompt.text = "secret"),
    "own __proto__": (s) =>
      Object.defineProperty(s, "__proto__", { value: 1, enumerable: true }),
    "missing field": (s, one) => delete one.stale,
    "unknown state": (s, one) => (one.state = "done"),
    "unknown mode": (s, one) => (one.content.mode = "Turbo"),
    "repeated row": (s) => (s.rows[1].rowId = r),
    "order swapped": (s) => s.rows.reverse(),
    "revision renumbered": (s, one) => (one.revision = 2),
    "no revisions": (s) => (s.rows[0].revisions = []),
    "missing reference": (s, one, two) => (two.content.dependsOn = ["row-9"]),
    cycle: (s, one) => (one.content.dependsOn = ["row-2"]),
    "input from nowhere": (s, one, two) =>
      (two.attempts[0].inputs[0].revision = 2),
    "input left out": (s, one, two) => (two.attempts[0].inputs = []),
    "input never verified": (s, one) => {
      one.state = "collected";
    },
    "attempt ID reused": (s, one, two) =>
      (two.attempts[0].attemptId = one.attempts[0].attemptId),
    "unknown send called approved": (s, one, two) => (two.state = "approved"),
    "submission without an attempt": (s, one) => (one.attempts = []),
    "submission without proof": (s, one) => {
      one.attempts[0].providerReceipt = null;
    },
    "proof without a submission": (s, one) =>
      (one.attempts[0].effect = "not_sent"),
    "verified without a file": (s, one) => (one.evidence.fileVerified = null),
    "verified in another mode": (s, one) =>
      (one.evidence.observedMode.value = "Chat"),
    "verified without an answer": (s, one) => (one.result = null),
    "answer before submission": (s, one, two) => (two.result = one.result),
    "bad hash": (s, one) => (one.result.sha256 = "abc"),
    "resume outside blocked": (s, one) => (one.resume = "approved"),
    "control character": (s, one) => (one.content.label = "a\u0000b"),
    "limit raised": (s) => (s.maxUnresolved = 99),
    "paused without a Pause": (s) => (s.paused = true),
    "Pause not counted": (s) => delete s.pauses,
    "block not counted": (s, one) => delete one.blocks,
    "blocked without a block": (s) =>
      Object.assign(s.rows[1].revisions[0], {
        ...project().rows[1].revisions[0],
        content: s.rows[1].revisions[0].content,
        state: "blocked",
        resume: "planned",
        reason: "quota",
      }),
    "finding not counted": (s, one) => delete one.evidence.observedMode.finding,
    "finding number zero": (s, one) =>
      (one.evidence.briefSatisfied.finding = 0),
    "Pause count below zero": (s) => (s.pauses = -1),
    "path as reference": (s, one) => (one.result.ref = "../../x"),
  };
  for (const [name, edit] of Object.entries(broken)) {
    const found = altered(edit);
    assert.equal(found.ok, false, name);
    assert.equal(found.state, null, name);
    assert.match(found.reason, /^[a-z_]+$/, name);
  }
  // Saving never writes something that the loader would refuse.
  const bad = structuredClone(good);
  bad.rows[0].revisions[0].state = "done";
  assert.throws(() => serialize(bad), /invalid_field/);
});

test("the largest state within the limits still fits in one save", () => {
  const wide = (length) => "দ".repeat(length);
  const id = (prefix, n) => `${prefix}-${n}`.padEnd(LIMITS.id, "x");
  const ids = (count) =>
    Array.from({ length: count }, (_, n) => id("row", n + 1));
  const big = {
    kind: "service",
    label: wide(LIMITS.label),
    identifier: id("service", 1),
    account: wide(LIMITS.label),
    thread: wide(LIMITS.label),
    promptId: id("prompt", 1),
    prompt: { ref: id("text", 1), ...fingerprint("x") },
    mode: "Deep Research",
    sourcePages: Array.from({ length: LIMITS.pages }, (_, n) => n + 1),
    dependsOn: [],
  };
  const made = create({
    projectId: id("p", 1),
    at: 1,
    rows: ids(LIMITS.rows).map((rowId, n) => ({
      rowId,
      order: n + 1,
      content: {
        ...big,
        dependsOn: ids(n).slice(0, LIMITS.inputs),
      },
    })),
  });
  assert.equal(made.ok, true, `${made.reason} ${made.where}`);
  const perRevision = serialize(made.state).length / LIMITS.rows;
  // Written out, because building it through events takes a long time.
  const attempt = {
    attemptId: id("a", 1),
    intendedAt: Date.now(),
    effect: "confirmed",
    checked: "unavailable",
    decidedByPerson: false,
    providerReceipt: wide(LIMITS.proof),
    messageIdentity: wide(LIMITS.proof),
    inputs: ids(LIMITS.inputs).map((rowId) => ({ rowId, revision: 200 })),
  };
  const grown = Buffer.byteLength(
    JSON.stringify({
      reason: wide(LIMITS.reason),
      attempts: Array(LIMITS.attempts).fill(attempt),
      result: big.prompt,
      evidence: [1, 2, 3, 4].map(() => ({ value: 1, file: big.prompt })),
    }),
  );
  const content = Buffer.byteLength(JSON.stringify(big)) + LIMITS.inputs * 70;
  assert.ok(perRevision > 0);
  assert.ok((content + grown + 1000) * LIMITS.revisions < LIMITS.bytes);
});

test("a state can be created only from a complete, well-formed plan", () => {
  const base = { projectId, at: 1 };
  const one = { rowId: "row-1", order: 1, content: content("One") };
  const bad = [
    { ...base, rows: [] },
    { ...base, rows: [one, { ...one, order: 2 }] },
    { ...base, rows: [one, { ...one, rowId: "row-2" }] },
    { ...base, rows: [{ ...one, rowId: "row 1" }] },
    { ...base, rows: [{ ...one, content: { ...one.content, mode: null } }] },
    { ...base, rows: [one], maxUnresolved: 0 },
    { ...base, projectId: "", rows: [one] },
    { ...base, at: undefined, rows: [one] },
    { ...base, rows: [one], extra: true },
    null,
  ];
  for (const input of bad) {
    const made = create(input);
    assert.equal(made.ok, false);
    assert.equal(made.state, null);
  }
  // Rows may be given in any order. The plan's order decides.
  const two = { rowId: "row-2", order: 2, content: content("Two") };
  const made = create({ ...base, rows: [two, one] });
  assert.deepEqual(
    made.state.rows.map((item) => item.rowId),
    ["row-1", "row-2"],
  );
  // The caller's objects stay the caller's.
  one.content.label = "Edited later";
  assert.equal(rev(made.state, "row-1").content.label, "One");
});

// --- Random histories --------------------------------------------------------------

// A small deterministic generator, so a failure can be repeated.
const random = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

test("random crashes, corrections and late receipts never send a revision twice by themselves", () => {
  const seen = { send: 0, crash: 0, ask: 0, late: 0, revise: 0, lost: 0 };
  for (let seed = 1; seed <= 100; seed++) {
    const next = random(seed);
    const chance = (value) => next() < value;
    // What the pretend service really received, whether or not TB heard back.
    const received = [];
    const wrongAnswers = new Map();
    let counter = 0;
    let state = project([
      content("One"),
      content("Two", { dependsOn: ["row-1"] }),
      content("Three"),
    ]);
    let disk = serialize(state);
    const save = () => (disk = serialize(state));
    const crash = () => {
      seen.crash++;
      const back = load(disk);
      assert.equal(back.ok, true, `${seed}: ${back.reason} ${back.where}`);
      state = back.state;
    };
    const tell = (item, durable = true) => {
      const done = apply(state, item);
      if (done.ok) {
        state = done.state;
        if (durable) save();
      }
      return done;
    };
    for (let turn = 0; turn < 60; turn++) {
      if (chance(0.1)) crash();
      if (chance(0.04)) {
        const pick = state.rows[Math.floor(next() * 3)];
        const now = pick.revisions.length;
        seen.revise += tell(
          event("revise", pick.rowId, now, {
            ...person,
            content: pick.revisions[now - 1].content,
          }),
        ).ok;
      }
      if (chance(0.02))
        tell(
          event(
            "cancel",
            "row-3",
            row(state, "row-3").revisions.length,
            person,
          ),
        );
      if (chance(0.1) && received.length) {
        // A receipt that turns up whenever it likes.
        const old = received[Math.floor(next() * received.length)];
        const done = tell(
          steps.confirm(old.rowId, old.revision, old.attemptId, old.job),
        );
        if (done.ok) seen.late++;
        else assert.equal(done.reason, "duplicate", `${seed}`);
      }
      const todo = recover(state).filter((item) => item.action !== "nothing");
      if (!todo.length) continue;
      const { rowId, revision, action, reason, attemptId } =
        todo[Math.floor(next() * todo.length)];
      const current = rev(state, rowId, revision);
      if (action === "send") {
        const id = `a${++counter}`;
        assert.equal(tell(steps.intend(rowId, revision, id)).ok, true);
        if (chance(0.2)) {
          crash();
          continue;
        }
        const going = tell(
          steps.dispatch(state, rowId, revision, id),
          chance(0.5),
        );
        if (!going.ok) continue;
        seen.send++;
        if (chance(0.85))
          received.push({ rowId, revision, attemptId: id, job: `job-${id}` });
        else seen.lost++;
        if (chance(0.3)) crash();
        else if (received.at(-1)?.attemptId === id && chance(0.7))
          tell(steps.confirm(rowId, revision, id, `job-${id}`), chance(0.8));
      } else if (action === "reconcile") {
        const found = received.find((item) => item.attemptId === attemptId);
        if (found && chance(0.5))
          tell(steps.confirm(rowId, revision, attemptId, found.job));
        else
          tell(
            steps.check(
              rowId,
              revision,
              attemptId,
              chance(0.3) ? "failed" : "not_found",
            ),
          );
      } else if (action === "ask") {
        seen.ask++;
        if (reason === "needs_approval") tell(steps.approve(rowId, revision));
        else if (reason === "outcome_unknown") {
          const outcome = chance(0.5) ? "sent" : "not_sent";
          const done = tell(steps.settle(rowId, outcome, revision, attemptId));
          // Only a wrong answer from the person can allow a second one.
          if (done.ok && outcome === "not_sent")
            wrongAnswers.set(
              `${rowId}@${revision}`,
              (wrongAnswers.get(`${rowId}@${revision}`) ?? 0) + 1,
            );
        } else if (revision === row(state, rowId).revisions.length)
          tell(
            event("revise", rowId, revision, {
              ...person,
              content: current.content,
            }),
          );
      } else if (action === "collect" && reason === "answer_pending") {
        tell(
          steps.observe(
            rowId,
            "observedMode",
            "Deep Research",
            revision,
            attemptId,
          ),
        );
        tell(
          steps.observe(rowId, "responseComplete", true, revision, attemptId),
        );
        tell(steps.collect(rowId, revision, attemptId));
      } else {
        for (const item of checkedOutput(rowId, revision, attemptId))
          tell(item);
        tell(steps.verify(rowId, revision, attemptId));
      }
    }
    const counts = new Map();
    for (const { rowId, revision } of received) {
      const key = `${rowId}@${revision}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    for (const [key, count] of counts)
      assert.ok(
        count <= 1 + (wrongAnswers.get(key) ?? 0),
        `seed ${seed}: ${key} was sent ${count} times`,
      );
  }
  // The run is only worth something if these really happened.
  for (const [name, count] of Object.entries(seen))
    assert.ok(count > 50, `${name}: ${count}`);
});

test("no answer from the person is ever taken twice, whatever happened in between", () => {
  const r = "row-1";
  const kinds = ["observedMode", "briefSatisfied"];
  const taken = {};
  for (let seed = 1; seed <= 50; seed++) {
    const next = random(seed);
    const pick = (items) => items[Math.floor(next() * items.length)];
    let state = project(["One"]);
    const answers = [];
    for (let turn = 0; turn < 40; turn++) {
      const n = pick(row(state, r).revisions).revision;
      const { active, state: now, evidence, blocks } = rev(state, r, n);
      const a = active ?? "none";
      const said = (type, more) => event(type, r, n, { ...person, ...more });
      // One of the events that fit now.
      const fits = [
        steps.approve(r, n),
        said("unblock", { block: blocks }),
        ...kinds.map((kind) =>
          said("accept", {
            attemptId: a,
            kind,
            finding: evidence[kind]?.finding,
          }),
        ),
        steps.settle(r, pick(["sent", "not_sent"]), n, a),
        resume(state),
        steps.intend(r, n, `a-${turn}`),
        steps.dispatch(state, r, n, a),
        steps.check(r, n, a),
        steps.observe(r, "observedMode", pick(["Chat", "Search"]), n, a),
        steps.observe(r, "responseComplete", true, n, a),
        steps.observe(r, "briefSatisfied", pick([true, false]), n, a),
        steps.collect(r, n, a),
      ]
        .concat(
          next() < 0.1
            ? [
                said("revise", { content: content("New") }),
                said("skip", { reason: null }),
                said("cancel", { reason: null }),
              ]
            : [],
          // Less often, so that the row also gets somewhere.
          next() < 0.3
            ? [
                pause(),
                event("block", r, n, { reason: "quota" }),
                steps.confirm(r, n, a),
              ]
            : [],
        )
        .filter((item) => apply(state, item).ok);
      if (!fits.length) continue;
      const item = pick(fits);
      state = must(state, item);
      if (item.by === "person") {
        answers.push(item);
        taken[item.type] = (taken[item.type] ?? 0) + 1;
      }
      if (next() < 0.1) state = reload(state);
      for (const old of answers)
        assert.equal(
          apply(state, old).ok,
          false,
          `seed ${seed}: ${old.type} was taken twice from ${now}`,
        );
    }
  }
  // The run is only worth something if each kind of answer really happened.
  for (const type of [
    "accept",
    "approve",
    "cancel",
    "resume",
    "revise",
    "settle",
    "skip",
    "unblock",
  ])
    assert.ok(taken[type] >= 5, `${type}: ${taken[type]}`);
});
