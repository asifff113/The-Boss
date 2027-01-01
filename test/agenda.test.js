const test = require("node:test");
const assert = require("node:assert/strict");
const {
  Agenda,
  Task,
  corrects,
  goBackTo,
  inspectUncertain,
  taskCommand,
} = require("../app/agenda");

test("a long task can roll over after 90 minutes only with fresh verified progress", () => {
  const task = new Task("Organize the test files", "local");
  task.begin(0);
  assert.equal(task.canContinue(60_000), false);
  task.verify("click", undefined, 20_000);
  assert.equal(task.canContinue(60_000), false);
  task.verify("type", undefined, 50_000);
  assert.equal(task.canContinue(60_000), true);

  const ninetyMinutes = 90 * 60_000;
  task.begin(ninetyMinutes - 60_000);
  assert.equal(task.canContinue(ninetyMinutes), false);
  task.verify("click", undefined, ninetyMinutes - 30_000);
  task.verify("scroll", undefined, ninetyMinutes - 20_000);
  assert.equal(task.canContinue(ninetyMinutes), true);
  assert.equal(task.canContinue(ninetyMinutes + 3 * 60_000), false);

  const send = task.dispatch("press", "send");
  assert.equal(task.canContinue(ninetyMinutes), false);
  task.verify("press", send, ninetyMinutes);
  assert.equal(task.canContinue(ninetyMinutes), true);
  task.begin(ninetyMinutes + 1);
  task.verify("click", undefined, 120 * 60_000 - 2000);
  task.verify("type", undefined, 120 * 60_000 - 1000);
  assert.equal(task.canContinue(120 * 60_000), false);
});

test("only whole sentences about the work itself manage it", () => {
  for (const [text, following] of [
    ["After that, open Calculator.", "open Calculator"],
    ["and then close the window", "close the window"],
    ["When you’re done, scroll down please", "scroll down"],
    ["once that's finished then play music", "play music"],
    ["Next, open downloads", "open downloads"],
  ])
    assert.deepEqual(taskCommand(text), { kind: "after", text: following });
  for (const text of [
    "Carry on.",
    "continue",
    "Okay, keep going!",
    "Go back to the previous task",
    "Finish your previous task.",
    "continue the previous steps",
  ])
    assert.deepEqual(taskCommand(text), { kind: "resume" }, text);
  for (const text of ["Pause.", "pause this task", "Pause the current task"])
    assert.deepEqual(taskCommand(text), { kind: "pause" }, text);
  for (const text of [
    "Scratch that",
    "Never mind.",
    "nevermind",
    "Don’t finish the previous task",
  ])
    assert.deepEqual(taskCommand(text), { kind: "drop" }, text);
  for (const text of [
    "Next song",
    "Finish the report",
    "Pause the video",
    "Continue to the next page",
    "Go back to the first page",
    "Forget it all and open Notes",
    "Open the file after that one",
    "after that",
    "",
    undefined,
  ])
    assert.equal(taskCommand(text), undefined, text);
});

test("a correction belongs to the work under way", () => {
  for (const text of [
    "No, make it green",
    "Actually the other one",
    "I meant Tuesday",
    "Make it bigger",
    "Also add milk",
    "Use the blue one instead",
  ])
    assert(corrects(text), text);
  for (const text of [
    "Open Calculator",
    "What time is it?",
    "Note this down",
    "Play some music",
    "Also open Calculator",
    "And start screen recording",
  ])
    assert(!corrects(text), text);
});

test("paused work comes back latest first, once, however long it takes", () => {
  const agenda = new Agenda();
  const house = new Task("Draw a house");
  const letter = new Task("Write a letter");
  assert.equal(agenda.resume(), undefined);
  agenda.pause(house);
  agenda.pause(letter);
  agenda.pause(house);
  assert.equal(agenda.resume(letter), undefined);
  assert.equal(agenda.resume(), house);
  assert.equal(agenda.last, letter);
  assert.equal(agenda.resume(), letter);
  assert.equal(agenda.last, undefined);
  assert.equal(agenda.resume(), undefined);
});

test("paused work is offered once, and stays there", () => {
  const agenda = new Agenda();
  const house = new Task("Draw a house");
  assert.equal(agenda.offer(), undefined);
  agenda.pause(house);
  assert.equal(agenda.offer(), house);
  assert.equal(agenda.offer(), undefined);
  assert.equal(agenda.last, house);
  // Pausing it again is news.
  agenda.pause(house);
  assert.equal(agenda.offer(), house);
});

test("queued work runs in order, and Stop forgets everything", () => {
  const agenda = new Agenda();
  for (let i = 1; i < 9; i++) {
    agenda.queue("next " + i);
    agenda.pause(new Task("paused " + i));
  }
  assert.equal(agenda.paused.length, 8);
  assert.equal(agenda.next.length, 8);
  const first = agenda.upcoming;
  assert.equal(agenda.following(first).text, "next 1");
  assert.equal(agenda.following(first), undefined);
  assert.equal(agenda.following(agenda.upcoming).text, "next 2");
  agenda.clear();
  assert.equal(agenda.upcoming, undefined);
  assert.equal(agenda.last, undefined);
});

test("task progress keeps observed and unconfirmed actions distinct across pauses", () => {
  const agenda = new Agenda();
  const task = new Task("Send the draft", "connection");
  task.verify("type");
  const send = task.dispatch("click", "send");
  agenda.pause(task);
  agenda.note("Open Calculator");
  assert.equal(agenda.resume(), task);
  const uncertain = goBackTo(task.text, task);
  assert.match(
    uncertain,
    /type \/ visible change; click \/ send \/ result unconfirmed/,
  );
  assert.match(
    uncertain,
    /An earlier sensitive action may have reached the app/,
  );
  assert.match(uncertain, /Never resend/);
  task.verify("click", send);
  assert.equal(task.unverified, 0);
  assert.match(goBackTo(task.text, task), /click \/ send \/ visible change/);
});

test("ageing out recent observations does not authorise repeating an uncertain action", () => {
  const task = new Task("Send the draft");
  task.dispatch("press", "send");
  for (let i = 0; i < 50; i++) task.verify("scroll");
  assert.equal(task.steps.length, 12);
  assert(task.steps.every(({ action }) => action === "scroll"));
  assert.equal(task.unverified, 1);
  assert.equal(task.pending.length, 1);
  assert.match(
    goBackTo(task.text, task),
    /Unconfirmed sensitive actions: press \/ send \/ result unconfirmed/,
  );
  assert.match(
    goBackTo(task.text, task),
    /An earlier sensitive action may have reached the app/,
  );
});

test("rehydrated task counts prior elapsed time without reusing old monotonic clocks", () => {
  const first = new Task("Long task", "local");
  first.begin(10_000);
  first.verify("click", undefined, 20_000);
  first.verify("type", undefined, 30_000);
  const saved = first.toJSON(110 * 60_000 + 10_000);
  assert.equal(saved.elapsedMs, 110 * 60_000);

  const restored = Task.fromJSON(saved);
  assert.equal(restored.recovered, true);
  assert.equal(restored.lastVerified, undefined);
  assert.equal(restored.canContinue(100), false);
  restored.begin(100);
  restored.verify("click", undefined, 200);
  restored.verify("type", undefined, 300);
  assert.equal(restored.canContinue(400), true);
  // 110 min prior + 10 min in the new process reaches the 2h limit.
  assert.equal(restored.canContinue(10 * 60_000 + 100), false);
});

test("a visible change keeps a sensitive action uncertain only after a restart", () => {
  const task = new Task("Send the draft", "local");
  task.verify("click", task.dispatch("click", "send"));
  assert.equal(task.unverified, 0);
  assert.equal(task.pending.length, 0);
  assert.equal(task.needsCheck, false);
  // Later steps can push the send out of the recent history.
  for (let i = 0; i < 20; i++) task.verify("scroll");

  const restored = Task.fromJSON(JSON.parse(JSON.stringify(task)));
  assert.equal(restored.needsCheck, true);
  assert.match(
    inspectUncertain(restored.text, restored),
    /Unconfirmed actions: click \/ send \/ visible change/,
  );

  // Progress alone never settles it, and ordinary steps need no check.
  restored.verify("scroll");
  assert.equal(restored.needsCheck, true);
  const ordinary = new Task("Scroll down", "local");
  ordinary.verify("scroll");
  assert.equal(Task.fromJSON(ordinary.toJSON()).needsCheck, false);
});

test("the person settles restored actions, and a new one is uncertain again", () => {
  const task = new Task("Send both drafts", "local");
  task.verify("click", task.dispatch("click", "send"));
  task.dispatch("press", "send");
  const restored = Task.fromJSON(JSON.parse(JSON.stringify(task)));

  // Nobody has seen the result of a check yet.
  assert.equal(restored.settle(), false);
  assert.equal(restored.needsCheck, true);
  restored.inspected = true;
  assert.equal(restored.settle(), true);
  assert.equal(restored.needsCheck, false);
  assert.equal(restored.unverified, 0);
  assert.match(
    goBackTo(restored.text, restored),
    /click \/ send \/ checked by the person; press \/ send \/ checked by the person/,
  );
  assert.equal(Task.fromJSON(restored.toJSON()).needsCheck, false);

  restored.dispatch("click", "send");
  assert.equal(restored.inspected, false);
  assert.equal(restored.needsCheck, true);
  assert.equal(Task.fromJSON(restored.toJSON()).needsCheck, true);
});

test("a failed save puts a visibly changed action back to unconfirmed", () => {
  const task = new Task("Send the draft", "local");
  const send = task.dispatch("click", "send");
  const before = task.snapshot();
  task.verify("click", send);
  assert.equal(task.sent.length, 1);
  task.restore(before);
  assert.equal(task.sent.length, 0);
  assert.equal(task.pending.length, 1);
  assert.equal(task.unverified, 1);
});

test("rollbackDispatch removes an unsent pending record cleanly", () => {
  const task = new Task("Send mail", "local");
  const pending = task.dispatch("click", "send");
  assert.equal(task.pending.length, 1);
  assert.equal(task.unverified, 1);
  task.rollbackDispatch(pending);
  assert.equal(task.pending.length, 0);
  assert.equal(task.unverified, 0);
  assert.equal(task.steps.length, 0);
});
