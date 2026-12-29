const test = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Voices, base } = require("../app/voices");
const { ready, usePackagedWhisper } = require("../app/local-services");
const { model, modelDigest } = require("../app/whisper");

// Small files stand in for the real ones.
function setup(
  t,
  { deleted = false, own = false, shared = true, ...rest } = {},
) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "tb-voices-"));
  t.after(() => {
    usePackagedWhisper(null);
    fs.rmSync(root, { recursive: true, force: true });
  });
  const { files, source } = base;
  const data = Buffer.from("synthetic model");
  base.files = [
    {
      name: model,
      size: data.length,
      digest: createHash("sha256").update(data).digest("hex"),
    },
  ];
  t.after(() => Object.assign(base, { files, source }));
  const folders = {
    whisper: path.join(root, "whisper"),
    parakeet: path.join(root, "parakeet"),
  };
  for (const dir of Object.values(folders)) fs.mkdirSync(dir);
  const file = path.join(folders.whisper, model);
  fs.writeFileSync(file, data);
  fs.writeFileSync(path.join(folders.whisper, "LICENSE"), "keep");
  if (own)
    fs.writeFileSync(path.join(folders.parakeet, "tokens.txt.part"), "x");
  const facts = { own, shared };
  const stopped = [];
  const whisper = {
    available: () => fs.existsSync(file),
    stop: () => stopped.push("whisper"),
    close() {},
    start: async () => "http://127.0.0.1:1",
  };
  const better = {
    available: () => true,
    ready: () => facts.own || facts.shared,
    borrows: () => facts.shared,
    stop: () => stopped.push("parakeet"),
    close() {},
    start: async () => {},
  };
  const state = { config: { whisperDeleted: deleted }, used: null, saves: 0 };
  const voices = new Voices({
    whisper,
    better,
    folders,
    config: () => state.config,
    save: (changes) => {
      state.saves++;
      state.config = { ...state.config, ...changes };
    },
    use(server) {
      state.used = server;
      usePackagedWhisper(server);
    },
    request: async () => new Response(data),
    ...rest,
  });
  return {
    voices,
    state,
    whisper,
    better,
    facts,
    file,
    folders,
    stopped,
    data,
  };
}

test("Whisper can be deleted while another model does the work", async (t) => {
  const { voices, state, better, file, folders } = setup(t);
  await voices.start();
  assert.equal(voices.state().chosen, "whisper");
  assert(voices.state().whisper.removable);
  const after = await voices.act("remove", "whisper");
  assert(!fs.existsSync(file));
  // Only the model goes. The program can use it again later.
  assert.deepEqual(fs.readdirSync(folders.whisper), ["LICENSE"]);
  assert.equal(after.chosen, "parakeet");
  assert(!after.whisper.here);
  assert(!after.whisper.removable);
  assert.equal(state.used, better);
  assert.equal(state.config.whisperDeleted, true);
  assert.equal(better.spare, null);
  assert.throws(() => voices.check(""), /Download this voice model first/);
});

test("the only voice model can’t be deleted", async (t) => {
  const alone = setup(t, { shared: false });
  await alone.voices.start();
  assert(!alone.voices.state().whisper.removable);
  await assert.rejects(alone.voices.act("remove", "whisper"), /only voice/);
  assert(fs.existsSync(alone.file));
  assert(!alone.state.config.whisperDeleted);
});

test("a copy of TB that runs from its source keeps its files", async (t) => {
  const { voices, file } = setup(t, { installed: false });
  await voices.start();
  await assert.rejects(voices.act("remove", "whisper"), /only voice/);
  assert(fs.existsSync(file));
});

test("Whisper can be downloaded again, and the choice stays", async (t) => {
  const { voices, state, whisper, better, file, data } = setup(t);
  state.config.voiceModel = "parakeet";
  await voices.start();
  await voices.act("remove", "whisper");
  await voices.act("download", "whisper");
  await voices.files.whisper.job;
  assert.deepEqual(fs.readFileSync(file), data);
  assert.equal(state.config.whisperDeleted, false);
  assert.equal(voices.state().chosen, "parakeet");
  // It's the backup again.
  assert.equal(better.spare, whisper);
  voices.check("");
});

test("an update doesn’t bring a deleted Whisper back", async (t) => {
  const { voices, state, better, file } = setup(t, { deleted: true });
  await voices.start();
  assert(!fs.existsSync(file));
  assert.equal(state.used, better);
  assert.equal(state.config.whisperDeleted, true);
});

test("but it stays if there’s nothing else to hear with", async (t) => {
  const { voices, state, whisper, file } = setup(t, {
    deleted: true,
    shared: false,
  });
  await voices.start();
  assert(fs.existsSync(file));
  assert.equal(state.used, whisper);
  assert.equal(state.config.whisperDeleted, false);
});

test("if deleting fails, Whisper stays in use", async (t) => {
  const { voices, state, whisper, file } = setup(t);
  await voices.start();
  t.mock.method(fs.promises, "rm", async () => {
    throw Error("synthetic");
  });
  await assert.rejects(voices.act("remove", "whisper"), /still in use/);
  assert(fs.existsSync(file));
  assert.equal(state.config.whisperDeleted, false);
  assert.equal(state.used, whisper);
});

test("without any model, TB says what to do", async (t) => {
  const { voices, facts } = setup(t);
  await voices.start();
  await voices.act("remove", "whisper");
  // Somebody uninstalls FreeVoice.
  facts.shared = false;
  voices.choose();
  await assert.rejects(ready("whisper"), /Download one in Settings, Voice/);
  assert(!voices.state().whisper.removable);
});

test("only known models and the pinned file are used", async (t) => {
  assert.equal(base.files[0].size, 59707625);
  assert.equal(base.files[0].digest, modelDigest);
  const { readFileSync } = fs;
  const script = readFileSync(require.resolve("../scripts/whisper.js"), "utf8");
  assert(script.includes(base.source));
  const { voices } = setup(t);
  await voices.start();
  for (const id of ["other", "__proto__", undefined])
    await assert.rejects(voices.act("remove", id), /Unknown voice model/);
});
