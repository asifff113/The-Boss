const test = require("node:test");
const assert = require("node:assert/strict");
const { Agenda, corrects, taskCommand } = require("../app/agenda");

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
  ])
    assert(!corrects(text), text);
});

test("paused work comes back latest first, once, however long it takes", () => {
  const agenda = new Agenda();
  assert.equal(agenda.resume(), undefined);
  agenda.pause("Draw a house");
  agenda.pause("Write a letter");
  agenda.pause("Draw a house");
  assert.equal(agenda.resume(), "Draw a house");
  assert.equal(agenda.last, "Write a letter");
  assert.equal(agenda.resume(), "Write a letter");
  assert.equal(agenda.last, undefined);
  assert.equal(agenda.resume(), undefined);
});

test("paused work is offered once, and stays there", () => {
  const agenda = new Agenda();
  assert.equal(agenda.offer(), undefined);
  agenda.pause("Draw a house");
  assert.equal(agenda.offer(), "Draw a house");
  assert.equal(agenda.offer(), undefined);
  assert.equal(agenda.last, "Draw a house");
  // Pausing it again is news.
  agenda.pause("Draw a house");
  assert.equal(agenda.offer(), "Draw a house");
});

test("queued work runs in order, and Stop forgets everything", () => {
  const agenda = new Agenda();
  for (let i = 1; i < 9; i++) {
    agenda.queue("next " + i);
    agenda.pause("paused " + i);
  }
  assert.equal(agenda.paused.length, 8);
  assert.equal(agenda.next.length, 8);
  assert.equal(agenda.following(), "next 1");
  assert.equal(agenda.following(), "next 2");
  agenda.clear();
  assert.equal(agenda.following(), undefined);
  assert.equal(agenda.last, undefined);
});
