const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { VoiceModel, names, parakeet } = require("../app/voice-model");
const { samples, spelling } = require("../app/voice-worker");
const { OnDevice } = require("../app/on-device");
const { wave } = require("../app/speech");
const {
  canPreviewSpeech,
  transcribe,
  usePackagedWhisper,
} = require("../app/local-services");
const { setOption } = require("../app/options");

const settle = () => new Promise(setImmediate);
function folders(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "tb-voice-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  // Files of the right size, without the bytes on disk.
  const fill = (name) => {
    const dir = path.join(root, name);
    fs.mkdirSync(dir, { recursive: true });
    for (const { name, size } of parakeet.files) {
      fs.writeFileSync(path.join(dir, name), "");
      fs.truncateSync(path.join(dir, name), size);
    }
    return dir;
  };
  return { own: path.join(root, "own"), shared: path.join(root, "fv"), fill };
}
function setup(t, { text = "Go to Claude.", ...options } = {}) {
  const { own, shared, fill } = folders(t);
  fs.mkdirSync(shared);
  for (const { name, size } of parakeet.files.slice(1))
    fs.writeFileSync(path.join(shared, name), Buffer.alloc(size));
  const encoder = path.join(shared, parakeet.files[0].name);
  // Sparse files aren't certain everywhere, so only pretend it's that large.
  fs.writeFileSync(encoder, "");
  const { statSync } = fs;
  t.mock.method(fs, "statSync", (file, ...rest) =>
    file === encoder
      ? { size: parakeet.files[0].size }
      : statSync(file, ...rest),
  );
  const children = [];
  const fork = (cwd) => {
    const child = Object.assign(new EventEmitter(), {
      cwd,
      sent: [],
      auto: true,
      postMessage(message) {
        this.sent.push(message);
        if (this.auto) this.answer(message);
      },
      answer({ id }, reply = { text, took: 120 }) {
        setImmediate(() => this.emit("message", { id, ...reply }));
      },
      kill() {
        this.killed = true;
        setImmediate(() => this.emit("exit", 0));
      },
    });
    children.push(child);
    return child;
  };
  const model = new VoiceModel({
    folder: own,
    shared,
    fork,
    supported: true,
    engine: () => "engine",
    prioritize() {},
    words: () => ["Blender", "Paint"],
    ...options,
  });
  t.after(() => {
    model.close();
    usePackagedWhisper(null);
  });
  return { model, children, own, shared, fill };
}
const clip = () => wave(Buffer.alloc(16000, 1), 16000);

test("the chosen voice model reads speech instead of Whisper", async (t) => {
  const { model, children, own, shared } = setup(t);
  assert(model.ready());
  usePackagedWhisper(model);
  const never = async () => assert.fail("Nothing leaves this process");
  const signal = new AbortController().signal;
  assert.equal(await transcribe(clip(), never, signal), "Go to Claude");
  assert.equal(await transcribe(clip(), never, signal), "Go to Claude");
  assert.equal(children.length, 1);
  const [{ sent, cwd }] = children;
  assert.equal(cwd, own);
  assert.deepEqual(sent[0].load, { engine: "engine", model: shared });
  assert.equal(sent.length, 3);
  assert(sent[1].words.includes("Blender"));
  assert(!sent[1].words.includes("Paint"));
  assert(canPreviewSpeech(500));
});

test("clips are read one at a time, and one that’s given up is never sent", async (t) => {
  const { model, children } = setup(t);
  await model.start();
  const [child] = children;
  child.auto = false;
  const wav = Buffer.alloc(100);
  const first = model.read(wav, new AbortController().signal);
  const stop = new AbortController();
  const second = model.read(wav, stop.signal);
  const third = model.read(wav, new AbortController().signal);
  await settle();
  assert.equal(child.sent.length, 2);
  stop.abort();
  await assert.rejects(second, { name: "AbortError" });
  child.answer(child.sent[1]);
  assert.equal(await first, "Go to Claude.");
  await settle();
  assert.equal(child.sent.length, 3);
  child.answer(child.sent[2], { text: "third", took: 90 });
  assert.equal(await third, "third");
  assert.equal(model.inferenceMs, 90);
});

test("a crash or a stuck model ends the request, and the next one starts again", async (t) => {
  const { model, children } = setup(t);
  await model.start();
  children[0].auto = false;
  const wav = Buffer.alloc(100);
  const broken = model.read(wav, new AbortController().signal);
  await settle();
  children[0].emit("exit", 1);
  await assert.rejects(broken, /Voice stopped unexpectedly/);
  await model.start();
  assert.equal(children.length, 2);
  children[1].auto = false;
  await assert.rejects(model.read(wav, AbortSignal.timeout(20)), {
    name: "TimeoutError",
  });
  assert(children[1].killed);
});

test("if it can’t start, the voice that comes with TB takes over", async (t) => {
  const { model } = setup(t, {
    fork: () => {
      throw Error("synthetic");
    },
  });
  model.spare = { start: async () => "http://127.0.0.1:1/x" };
  usePackagedWhisper(model);
  const request = async (url) => {
    assert.equal(url, "http://127.0.0.1:1/x/inference");
    return Response.json({ text: "scroll down" });
  };
  const signal = new AbortController().signal;
  assert.equal(await transcribe(clip(), request, signal), "scroll down");
});

test("deleting TB’s copy never touches the one FreeVoice installed", async (t) => {
  const { model, shared, own } = setup(t);
  const device = new OnDevice({ folder: own, server: model, set: parakeet });
  assert.equal(device.state().state, "idle");
  assert.equal(
    device.state().total,
    parakeet.files.reduce((sum, { size }) => sum + size, 0),
  );
  fs.mkdirSync(own, { recursive: true });
  fs.writeFileSync(path.join(own, "tokens.txt"), "mine");
  fs.writeFileSync(path.join(own, "encoder.int8.onnx.part"), "mine");
  await device.remove();
  assert.deepEqual(fs.readdirSync(own), []);
  assert.equal(fs.readdirSync(shared).length, 4);
  assert(model.ready());
});

test("without an engine or its files, there’s nothing to choose", (t) => {
  const { own } = folders(t);
  const none = new VoiceModel({
    folder: own,
    shared: null,
    supported: true,
    engine: () => undefined,
  });
  assert(!none.available());
  assert(!none.ready());
  const empty = new VoiceModel({
    folder: own,
    shared: null,
    supported: true,
    engine: () => "engine",
  });
  assert(empty.available());
  assert(!empty.ready());
  assert.equal(setOption({}, "voiceModel", "parakeet").voiceModel, "parakeet");
  for (const value of ["other", null, "../x"])
    assert.throws(() => setOption({}, "voiceModel", value));
});

test("it knows names, but not everyday words", () => {
  const found = names([
    "Blender",
    "Microsoft Word",
    "Settings",
    "Zoë",
    "x",
    "Claude",
    "a/b:c",
  ]);
  assert(found.includes("Blender"));
  assert.equal(found.filter((name) => name === "Claude").length, 1);
  for (const name of ["Microsoft Word", "Settings", "Zoë", "x", "a/b:c"])
    assert(!found.includes(name), name);
});

test("the worker reads TB’s clips and lists the model’s pieces", () => {
  const sound = Buffer.from(new Int16Array([0, 16384, -32768]).buffer);
  const audio = Buffer.from(wave(sound, 16000).split(",")[1], "base64");
  const found = samples(audio);
  assert.equal(found.sampleRate, 16000);
  assert.deepEqual([...found.samples], [0, 0.5, -1]);
  assert.throws(() => samples(Buffer.alloc(60)), /Unsupported audio/);
  assert.equal(
    spelling("<unk> 0\n▁t 1\nin 4\n<blk> 1024\n"),
    "<unk>\t0\n▁t\t-1\nin\t-4\n<blk>\t0\n",
  );
});
