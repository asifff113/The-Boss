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

test("only a leading, separate Hey TB or Hey TV counts as addressing TB", () => {
  assert.equal(wakeCommand("Hey, T. B., pause that."), "pause that.");
  assert.equal(wakeCommand("Hey, T.B., pause that."), "pause that.");
  assert.equal(wakeCommand("HeyTB, pause that."), "pause that.");
  assert.equal(wakeCommand("HeyTB"), "");
  assert.equal(wakeCommand("Hey TB!"), "");
  assert.equal(wakeCommand("Hey TB, Hey TB"), "");
  assert.equal(wakeCommand("Hey TB, hey TB, pause."), "pause.");

  // Equivalent TV spellings and intact remainder
  assert.equal(wakeCommand("Hey TV"), "");
  assert.equal(wakeCommand("HeyTV"), "");
  assert.equal(wakeCommand("Hey, T.V."), "");
  assert.equal(wakeCommand("Hey, T. V., pause that."), "pause that.");
  assert.equal(wakeCommand("Hey TV, open Calculator"), "open Calculator");
  assert.equal(wakeCommand("HeyTV, open Calculator"), "open Calculator");
  assert.equal(wakeCommand("Hey, T.V., open Calculator"), "open Calculator");
  assert.equal(wakeCommand("Hey TV, open TV settings"), "open TV settings");
  assert.equal(wakeCommand("HeyTV, open TV settings"), "open TV settings");
  assert.equal(wakeCommand("Hey, T.V., open TV settings"), "open TV settings");
  assert.equal(wakeCommand("Hey TB, Hey TV"), "");
  assert.equal(wakeCommand("Hey TV, Hey TB"), "");
  assert.equal(wakeCommand("Hey TB, Hey TV, pause."), "pause.");
  assert.equal(
    wakeCommand("Hey TV, Hey TV, open TV settings"),
    "open TV settings",
  );

  for (const text of [
    "Tell him hey TB",
    "She said hey TB, open calculator",
    "The TV is on",
    "Turn off the TV",
    "She said 'Hey TV'",
    'She said "Hey TV"',
    "She said ‘Hey TV’",
    "I told him hey TV open calculator",
    "Hey TVGuide",
    "Hey T.V.Guide",
    "Hey TV-guide",
    "Hey TVs",
    "Hey TBird",
    "hey, pause",
    "Hey TV show was great last night",
    "Hey, TV show was great last night",
    "Hey TV channel 5 is on",
    "Hey TV remote is missing",
  ]) {
    assert.equal(wakeCommand(text), undefined, text);
  }
});

test("WakePhrase rejects noise and filler after removing wake prefix without losing armed window or next command", async () => {
  let now = 0;
  const heard = [
    "Hey TB [noise]",
    "Hey TV um",
    "Hey TB, uh...",
    "Hey TV (cough)",
    "Hey TB ♪",
    "Hey TV, [noise] [cough]",
    "Hey TB, um [noise]",
    "Hey TV, open TV settings",
  ];
  const commands = [];
  const states = [];
  const listener = new WakePhrase({
    transcribe: async () => heard.shift(),
    command: (text) => commands.push(text),
    armed: (value) => states.push(value),
    now: () => now,
  });

  // Noise/filler after wake prefix produces zero commands and never arms.
  const totalNoise = heard.length - 1;
  for (let i = 0; i < totalNoise; i++) {
    speak(listener);
    await flush();
  }
  assert.deepEqual(commands, []);
  assert.deepEqual(states, []);

  // Control: real command immediately after still routes cleanly.
  speak(listener);
  await flush();
  assert.deepEqual(commands, ["open TV settings"]);

  // While wake window is already armed, wake+noise must not disarm or lose the following command.
  const follow = ["Hey TB", "Hey TB [noise]", "Hey TV um", "scroll down"];
  const followCmds = [];
  const followStates = [];
  const listener2 = new WakePhrase({
    transcribe: async () => follow.shift(),
    command: (text) => followCmds.push(text),
    armed: (value) => followStates.push(value),
    now: () => now,
  });
  speak(listener2);
  await flush();
  assert.deepEqual(followStates, [true]);
  speak(listener2);
  await flush();
  speak(listener2);
  await flush();
  assert.deepEqual(followCmds, []);
  assert.deepEqual(followStates, [true]);
  speak(listener2);
  await flush();
  assert.deepEqual(followCmds, ["scroll down"]);
  assert.deepEqual(followStates, [true, false]);
  listener.reset();
  listener2.reset();
});

test("WakePhrase handles Hey TV arming, inline command, repeated phrases, expiry, and negative cases", async () => {
  let now = 0;
  const heard = [
    "The TV is on",
    "She said 'Hey TV'",
    "Hey TVGuide",
    "Hey TV",
    "Hey TB, Hey TV",
    "Open Calculator",
    "Hey TV, open TV settings",
    "Hey, T.V.",
    "Too late command",
  ];
  const commands = [];
  const states = [];
  const listener = new WakePhrase({
    transcribe: async () => heard.shift(),
    command: (text) => commands.push(text),
    armed: (value) => states.push(value),
    now: () => now,
  });

  // Negative cases never wake or submit
  for (let i = 0; i < 3; i++) {
    speak(listener);
    await flush();
  }
  assert.deepEqual(commands, []);
  assert.deepEqual(states, []);

  // "Hey TV" arms; "Hey TB, Hey TV" re-arms without submitting a task
  speak(listener);
  await flush();
  assert.deepEqual(states, [true]);
  assert.deepEqual(commands, []);
  now = 5000;
  speak(listener);
  await flush();
  assert.deepEqual(commands, []);

  // Follow-up within 8 s of re-arming (t=10000 <= 5000+8000) submits once and disarms
  now = 10000;
  speak(listener);
  await flush();
  assert.deepEqual(commands, ["Open Calculator"]);
  assert.deepEqual(states, [true, false]);

  // Inline "Hey TV, open TV settings" submits remainder intact
  now = 12000;
  speak(listener);
  await flush();
  assert.deepEqual(commands, ["Open Calculator", "open TV settings"]);

  // "Hey, T.V." arms, then expires after 8 s so late utterance is ignored
  now = 15000;
  speak(listener);
  await flush();
  assert.deepEqual(states, [true, false, true]);
  now = 24000;
  speak(listener);
  await flush();
  assert.deepEqual(commands, ["Open Calculator", "open TV settings"]);
  listener.reset();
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
