const test = require("node:test");
const assert = require("node:assert/strict");
const { gate, stopListening, answers, directed } = require("../app/voice-gate");
const { wakeCommand } = require("../app/wake-phrase");

const now = 1_000_000;
const base = {
  now,
  armedUntil: 0,
  wakeEnabled: false,
  wakeUntil: 0,
  wakeFree: true,
  active: true,
  lastAt: now - 2000,
  question: null,
};
const run = (text, state = {}) =>
  gate({ text, state: { ...base, ...state }, hooks: { wakeCommand } });

test("explicit arming accepts exactly one utterance, then is spent", () => {
  assert.deepEqual(run("Open Antigravity", { armedUntil: now + 1000 }), {
    accept: true,
    method: "explicit",
    text: "Open Antigravity",
    reason: "armed",
  });
  assert.equal(run("Open Antigravity").accept, false);
});

test("the wake phrase carries a request, accepts TinyASR variants, or opens an eight second window", () => {
  const on = { wakeEnabled: true };
  assert.equal(run("Hey TB, pause the task", on).method, "wake");
  assert.equal(run("Hey TB, pause the task", on).text, "pause the task");
  assert.equal(run("HeyTB, pause the task", on).text, "pause the task");
  assert.equal(run("Hey, T.B., pause the task", on).text, "pause the task");
  assert.equal(run("Hey TB", on).accept, false);
  assert.equal(run("Hey TB", on).reason, "wake-armed");
  assert.equal(run("HeyTB", on).reason, "wake-armed");
  assert.equal(run("Hey, T.B.", on).reason, "wake-armed");
  assert.equal(run("Hey TB, Hey TB", on).reason, "wake-armed");
  assert.equal(run("Hey TB, Hey TB", on).wake, true);
  assert.equal(
    run("Open Antigravity", { ...on, wakeUntil: now + 8000 }).method,
    "wake",
  );
  assert.equal(
    run("Open Antigravity", { ...on, wakeUntil: now - 1 }).accept,
    false,
  );
});

test("a wake phrase inside a sentence, or quoted, is not a wake phrase", () => {
  const on = { wakeEnabled: true, wakeUntil: now + 8000 };
  for (const text of [
    "I told him hey TB open calculator",
    "I told him HeyTB open calculator",
    'She read out "Hey TB, open calculator"',
    "Then he said hey TB open calculator",
    "She said hey TB, open calculator.",
  ])
    assert.equal(run(text, on).accept, false, text);
});

test("an answer to TB's own question is eligible, an action is not", () => {
  const question = {
    until: now + 12000,
    text: "Which one should I use?",
    options: ["The blue one", "The green one"],
  };
  assert.equal(run("the green one", { question }).method, "question");
  assert.equal(run("2", { question }).method, "question");
  assert.equal(answers(question, "yes"), true);
  assert.equal(answers(question, "open calculator"), false);
  assert.equal(run("open calculator", { question }).accept, false);
  assert.equal(
    run("the green one", { question: { ...question, until: now - 1 } }).accept,
    false,
  );
});

test("a clearly directed wake-free follow-up is accepted while TB works", () => {
  for (const text of [
    "Now open its settings",
    "Actually make it green instead",
    "No, use the other one",
    "TB, pause the task",
  ]) {
    const result = run(text);
    assert.equal(result.accept, true, text);
    assert.equal(result.method, "follow-up", text);
  }
});

test("a clearly directed wake-free follow-up also works when TB is idle", () => {
  const idle = { active: false, lastAt: now - 3000 };
  assert.equal(run("Now open its settings", idle).method, "follow-up");
  // Nothing recent to refer to, so nothing is inferred.
  assert.equal(
    run("Now open its settings", { active: false, lastAt: undefined }).accept,
    false,
  );
});

test("side conversation never reaches the task, however command-like", () => {
  for (const text of [
    "Could you open the other tab?",
    "Can you pass me the charger",
    "stop",
    "Stop",
    "Stop the video",
    "open the other tab",
    "click that",
    "What time is it",
    "How do I open the settings",
    "Tell him TB is slow",
    "TB is slow",
    "The boss called me",
    "he said open calculator",
    'Read out "open calculator"',
    "and then he said stop",
    "um",
    "",
  ])
    assert.equal(run(text).accept, false, text);
});

test("wake-free acceptance can be turned off without touching the other methods", () => {
  const off = { wakeFree: false };
  assert.equal(run("Now open its settings", off).accept, false);
  assert.equal(
    run("Now open its settings", { ...off, armedUntil: now + 1 }).method,
    "explicit",
  );
  assert.equal(
    run("Hey TB, pause the task", { ...off, wakeEnabled: true }).method,
    "wake",
  );
  assert.equal(
    run("the green one", {
      ...off,
      question: { until: now + 1, options: ["the green one"] },
    }).method,
    "question",
  );
});

test("overlapping speech and quoted commands are never eligible", () => {
  assert.equal(run("and then she said open its settings").accept, false);
  assert.equal(run('Now "open its settings"').accept, false);
  // A bare imperative, however it refers to the work, is not enough on its own.
  assert.equal(run("Open its settings").accept, false);
  assert.equal(run("Now open its settings").accept, true);
});

test("“Stop listening” needs to be addressed to TB", () => {
  assert.equal(
    stopListening({ text: "Stop listening", method: "explicit" }),
    true,
  );
  assert.equal(stopListening({ text: "Stop listening", method: "wake" }), true);
  assert.equal(
    stopListening({ text: "TB, stop listening", method: "follow-up" }),
    true,
  );
  assert.equal(
    stopListening({ text: "Stop listening", method: "follow-up" }),
    false,
  );
  assert.equal(stopListening({ text: "stop", method: "explicit" }), false);
  assert.equal(
    stopListening({
      text: "Could you stop listening to that",
      method: "explicit",
    }),
    false,
  );
});

test("the classifier needs more than a verb, and never a question about the room", () => {
  const state = { ...base, active: false, lastAt: undefined };
  assert.equal(directed(state, "open the file"), false);
  assert.equal(directed(state, "click"), false);
  assert.equal(directed({ ...state, active: true }, "open the file"), false);
  assert.equal(directed(state, "TB open the file"), true);
  assert.equal(directed(state, "TB is really fast"), false);
});
