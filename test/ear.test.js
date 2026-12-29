const test = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { EventEmitter } = require("node:events");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { Ear, model, modelDigest } = require("../app/ear");
const { samples } = require("../app/ear-worker");
const { Speech } = require("../app/speech");

const folder = join(__dirname, "../packaging/hearing");
const block = (level = 0, rate = 16000) => {
  const data = Buffer.alloc(rate / 25);
  for (let i = 0; i < data.length; i += 2) data.writeInt16LE(level, i);
  return data;
};
// A process that answers when told to.
function setup(options) {
  const state = { now: 0, started: 0 };
  const ear = new Ear({
    engine: "engine",
    folder,
    now: () => state.now,
    fork: (cwd) => {
      const child = new EventEmitter();
      Object.assign(child, {
        cwd,
        sent: [],
        postMessage: (message) => child.sent.push(message),
        kill: () => (child.killed = true),
      });
      state.started++;
      return (state.child = child);
    },
    ...options,
  });
  state.say = (speaking) =>
    state.child.emit("message", { id: ear.sent, speaking });
  return { ear, state };
}

test("the detector that ships is the one Silero published", () => {
  const data = readFileSync(join(folder, model));
  assert.equal(createHash("sha256").update(data).digest("hex"), modelDigest);
});

test("its answers count while they keep coming", () => {
  const { ear, state } = setup();
  ear.push(block(), 16000);
  assert.equal(state.child.cwd, folder);
  assert.deepEqual(state.child.sent, [{ load: "engine" }]);
  assert(!ear.trusted);
  state.child.emit("message", { ready: true });
  ear.push(block(5), 16000);
  // Nobody speaks until it says so.
  assert(ear.trusted && !ear.speaking);
  state.say(true);
  assert(ear.trusted && ear.speaking);
  // A copy of its own, not a view of a shared pool.
  assert.equal(state.child.sent[1].audio.buffer.byteLength, 640);
  // A busy computer answers late. That's fine for a moment.
  for (let i = 0; i < 40; i++) ear.push(block(), 16000);
  state.now = 1000;
  assert(ear.trusted);
  state.now = 1600;
  assert(!ear.trusted);
  state.say(false);
  assert(ear.trusted && !ear.speaking);
  ear.close();
  assert(state.child.killed && !ear.trusted);
  ear.push(block(), 16000);
  assert.equal(state.started, 1);
});

test("without the detector, TB goes by loudness and doesn't keep trying", () => {
  const { ear, state } = setup();
  for (let i = 0; i < 6; i++) {
    ear.start();
    if (i % 2) state.child.emit("exit");
    else state.child.emit("message", { error: "broken" });
    assert(!ear.trusted);
  }
  assert.equal(state.started, 3);
  const broken = setup({
    fork: () => {
      throw Error("no process");
    },
  });
  broken.ear.push(block(), 16000);
  assert(!broken.ear.trusted);
});

test("listening waits for the detector, but not for one that doesn't start", async () => {
  const { ear, state } = setup();
  let open = false;
  const opening = ear.listen().then(() => (open = true));
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert(!open);
  state.child.emit("message", { ready: true });
  await opening;
  await ear.listen();
  ear.stop();
  const broken = ear.listen();
  state.child.emit("exit");
  await broken;
  await ear.listen(5);
  ear.close();
  await ear.listen();
});

test("a lone “uh” isn't a request", async () => {
  for (const [said, text] of [
    ["Uh", ""],
    ["Um, uh.", ""],
    ["Mm-hmm.", ""],
    ["Ah", ""],
    ["Oh yeah", "Oh yeah"],
    ["Um, open Chrome", "Um, open Chrome"],
    ["Home", "Home"],
    ["Ha", "Ha"],
  ]) {
    const speech = new Speech(
      () => {},
      () => {},
    );
    speech.useLocalTranscription(async () => said);
    assert.equal(await speech.recognize(), text, said);
  }
});

test("it ends when nobody has listened for a while", async () => {
  const { ear, state } = setup({ idle: 5 });
  ear.start();
  await new Promise((resolve) => setTimeout(resolve, 40));
  assert(state.child.killed);
  ear.start();
  assert.equal(state.started, 2, "That isn't a failure");
  ear.close();
});

test("sound at another rate is brought to the model's", () => {
  assert.equal(samples(block(0, 24000), 24000).length, 320);
  const same = samples(block(16384), 16000);
  assert.equal(same.length, 320);
  assert(same.every((value) => value === 0.5));
});

// How loud and whether it's a voice, for each stretch of blocks. “Hits” are loud
// for 100 ms, with gaps between them.
function listen(t, plan, { ear = true } = {}) {
  const heard = { trusted: true, speaking: false, push() {} };
  Speech.ear = ear ? heard : null;
  t.after(() => (Speech.ear = null));
  const state = { starts: 0, clips: [] };
  const speech = new Speech(
    () => {
      state.starts++;
      speech.reset();
    },
    (audio) =>
      state.clips.push(
        (Buffer.from(audio.split(",")[1], "base64").length - 44) / 640,
      ),
    null,
    16000,
  );
  speech.useLocalTranscription(
    async () => "words",
    () => {},
  );
  for (const [blocks, loud, voice] of plan)
    for (let i = 0; i < blocks; i++) {
      heard.speaking = voice;
      speech.push(block((loud === "hits" ? i % 12 < 5 : loud) ? 5000 : 0));
    }
  return state;
}

test("noise neither begins a request nor keeps one from ending", (t) => {
  const plan = [
    [200, "hits", false],
    [30, true, true],
    [300, "hits", false],
  ];
  const { starts, clips } = listen(t, plan);
  assert.equal(starts, 1);
  assert.equal(clips.length, 1);
  // It has what was said before anyone could be sure, and ends after the pause.
  assert(clips[0] > 60 && clips[0] < 140, String(clips[0]));
  // By loudness alone, it starts with the noise.
  assert(listen(t, [[200, "hits", false]], { ear: false }).starts > 0);
  // A voice in the next room isn't loud enough.
  assert.equal(listen(t, [[200, false, true]]).starts, 0);
});

test("a short word counts, although the detector needs a moment", (t) => {
  const { starts, clips } = listen(t, [
    [50, false, false],
    [6, true, false],
    [6, false, true],
    [120, false, false],
  ]);
  assert.equal(starts, 1);
  assert.equal(clips.length, 1);
});
