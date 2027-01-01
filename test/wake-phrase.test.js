const assert = require("node:assert/strict");
const test = require("node:test");
const { WakePhrase, wakeCommand } = require("../app/wake-phrase");

const sound = Buffer.alloc(640, 20);
const quiet = Buffer.alloc(640);
function speak(listener) {
  for (let i = 0; i < 35; i++) listener.audio(sound);
  for (let i = 0; i < 100; i++) listener.audio(quiet);
}
const flush = () => new Promise(setImmediate);

test("only a leading, separate Hey TB counts as addressing TB", () => {
  assert.equal(wakeCommand("Hey, T. B., pause that."), "pause that.");
  assert.equal(wakeCommand("Hey, T.B., pause that."), "pause that.");
  assert.equal(wakeCommand("HeyTB, pause that."), "pause that.");
  assert.equal(wakeCommand("HeyTB"), "");
  assert.equal(wakeCommand("Hey TB!"), "");
  assert.equal(wakeCommand("Hey TB, Hey TB"), "");
  assert.equal(wakeCommand("Hey TB, hey TB, pause."), "pause.");
  for (const text of [
    "Tell him hey TB",
    "She said hey TB, open calculator",
    "Hey TV, pause",
    "Hey TBird",
    "hey, pause",
  ]) {
    assert.equal(wakeCommand(text), undefined, text);
  }
});

test("room conversation keeps the current task running; the wake phrase takes one command", async () => {
  const heard = [
    "Open the other folder",
    "Hey, TB.",
    "Pause",
    "Open the other tab",
  ];
  const commands = [];
  const states = [];
  const listener = new WakePhrase({
    transcribe: async () => heard.shift(),
    command: (text) => commands.push(text),
    armed: (value) => states.push(value),
  });
  for (let i = 0; i < 4; i++) {
    speak(listener);
    await flush();
    assert.deepEqual(commands, i < 2 ? [] : ["Pause"]);
  }
  assert.deepEqual(states, [true, false]);
  listener.reset();
});

test("a delayed wake result and a command after expiry cannot take over", async () => {
  let now = 0;
  const delayed = Promise.withResolvers();
  const heard = [delayed.promise, "Hey TB", "Close it", "Hey TB, resume"];
  const commands = [];
  const listener = new WakePhrase({
    transcribe: async () => heard.shift(),
    command: (text) => commands.push(text),
    now: () => now,
  });
  speak(listener);
  listener.reset();
  delayed.resolve("Hey TB, stop");
  await flush();
  speak(listener);
  await flush();
  now = 9000;
  speak(listener);
  await flush();
  assert.deepEqual(commands, []);
  speak(listener);
  await flush();
  assert.deepEqual(commands, ["resume"]);
  listener.reset();
});
