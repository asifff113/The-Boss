const test = require("node:test");
const assert = require("node:assert/strict");
const { VoiceSession } = require("../app/voice-session");

const rate = 16000;
const block = Buffer.alloc(rate / 25);
for (let i = 0; i < block.length; i += 2) block.writeInt16LE(4000, i);
const quiet = Buffer.alloc(block.length);

function session(options = {}) {
  const heard = [];
  const failures = [];
  const mic = new VoiceSession({
    transcribe: options.transcribe ?? (async () => ""),
    onUtterance: (utterance) => heard.push(utterance),
    onFailure: (error) => failures.push(error),
    rate,
    now: options.now,
  });
  return { mic, heard, failures };
}
const feed = (mic, id, data, count) => {
  for (let i = 0; i < count; i++) mic.audio(id, data);
};
const settle = () => new Promise((resolve) => setImmediate(resolve));

test("one opening carries several commands without reopening capture", async () => {
  const said = ["Open Antigravity", "Now open its settings"];
  const { mic, heard } = session({
    transcribe: async () => said[heard.length] ?? "",
  });
  const id = mic.start(1);
  for (let i = 0; i < 2; i++) {
    feed(mic, id, block, 30);
    feed(mic, id, quiet, 90);
    await settle();
    await settle();
  }
  assert.equal(mic.open, true);
  assert.equal(mic.id, id);
  assert.deepEqual(
    heard.map((u) => u.text),
    ["Open Antigravity", "Now open its settings"],
  );
  assert.deepEqual(
    heard.map((u) => u.session),
    [id, id],
  );
  assert.notEqual(heard[0].utterance, heard[1].utterance);
});

test("bytes from a closed opening never reach a newer one", async () => {
  const { mic, heard } = session({ transcribe: async () => "Open the file" });
  const first = mic.start(1);
  mic.stop(first);
  const second = mic.start(2);
  feed(mic, first, block, 30);
  feed(mic, first, quiet, 90);
  await settle();
  assert.deepEqual(heard, []);
  feed(mic, second, block, 30);
  feed(mic, second, quiet, 90);
  await settle();
  await settle();
  assert.equal(heard.length, 1);
  assert.equal(heard[0].session, second);
});

test("a transcript that arrives after Stop cannot affect a new session", async () => {
  let release;
  const slow = new Promise((resolve) => (release = resolve));
  let first = true;
  const { mic, heard } = session({
    transcribe: async () => {
      if (first) {
        first = false;
        await slow;
        return "Delete everything";
      }
      return "Open calculator";
    },
  });
  const one = mic.start(1);
  feed(mic, one, block, 30);
  feed(mic, one, quiet, 90);
  mic.stop(one);
  const two = mic.start(2);
  feed(mic, two, block, 30);
  feed(mic, two, quiet, 90);
  release();
  await settle();
  await settle();
  await settle();
  assert.deepEqual(
    heard.map((u) => u.text),
    ["Open calculator"],
  );
  assert.equal(heard[0].session, two);
});

test("a flush drops what is still being read, without closing capture", async () => {
  let release;
  const slow = new Promise((resolve) => (release = resolve));
  const { mic, heard } = session({
    transcribe: async () => {
      await slow;
      return "Delete everything";
    },
  });
  const id = mic.start(1);
  feed(mic, id, block, 30);
  feed(mic, id, quiet, 90);
  // A review opens while the clip is still being turned into text.
  mic.flush();
  release();
  await settle();
  await settle();
  assert.deepEqual(heard, []);
  assert.equal(mic.open, true);
});

test("TB's own playback is never heard as a command", async () => {
  const { mic, heard } = session({ transcribe: async () => "Stop listening" });
  const id = mic.start(1);
  mic.suppress(true);
  feed(mic, id, block, 30);
  feed(mic, id, quiet, 90);
  await settle();
  assert.deepEqual(heard, []);
  mic.suppress(false);
  feed(mic, id, block, 30);
  feed(mic, id, quiet, 90);
  await settle();
  await settle();
  assert.equal(heard.length, 1);
});

test("a clip older than the buffer limit is stale", async () => {
  let clock = 0;
  const { mic, heard } = session({
    transcribe: async () => "Open the file",
    now: () => clock,
  });
  const id = mic.start(1);
  feed(mic, id, block, 30);
  clock = 20000;
  feed(mic, id, quiet, 90);
  await settle();
  await settle();
  assert.deepEqual(heard, []);
});

test("large wall-clock timestamps do not mark a fresh clip as stale", async () => {
  let clock = 1_800_000_000_000;
  const { mic, heard } = session({
    transcribe: async () => "Hey TB",
    now: () => clock,
  });
  const id = mic.start(1);
  feed(mic, id, block, 30);
  clock += 1000;
  feed(mic, id, quiet, 90);
  await settle();
  await settle();
  assert.deepEqual(
    heard.map((u) => u.text),
    ["Hey TB"],
  );
});

test("a recognizer failure is reported once and leaves capture open", async () => {
  const { mic, heard, failures } = session({
    transcribe: async () => {
      throw Error("no local speech");
    },
  });
  const id = mic.start(1);
  feed(mic, id, block, 30);
  feed(mic, id, quiet, 90);
  await settle();
  await settle();
  assert.deepEqual(heard, []);
  assert.equal(failures.length, 1);
  assert.equal(mic.open, true);
});

test("deliver always passes a valid AbortSignal and aborts it on stop", async () => {
  const signals = [];
  let release;
  const slow = new Promise((resolve) => (release = resolve));
  const { mic, heard } = session({
    transcribe: async (_audio, signal) => {
      assert.ok(signal instanceof AbortSignal);
      signals.push(signal);
      await slow;
      return "Delayed command";
    },
  });
  const id = mic.start(1);
  // Invoke deliver directly with pending=null (e.g. stale early guess discarded)
  const done = mic.deliver(id, 1, 1, mic.turns, "data:audio/wav;base64,", null);
  assert.equal(signals.length, 1);
  assert.equal(signals[0].aborted, false);
  mic.stop(id);
  assert.equal(signals[0].aborted, true);
  release();
  await done;
  assert.deepEqual(heard, []);
});
