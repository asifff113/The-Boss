const test = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { Voices, base, small } = require("../app/voices");
const { ready, usePackagedWhisper } = require("../app/local-services");
const { DownloadedWhisper, model, modelDigest } = require("../app/whisper");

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
  const smallFiles = small.files;
  const data = Buffer.from("synthetic model");
  base.files = [
    {
      name: model,
      size: data.length,
      digest: createHash("sha256").update(data).digest("hex"),
    },
  ];
  small.files = [{ ...base.files[0], name: smallFiles[0].name }];
  t.after(() => {
    Object.assign(base, { files, source });
    small.files = smallFiles;
  });
  const folders = {
    whisper: path.join(root, "whisper"),
    parakeet: path.join(root, "parakeet"),
    small: path.join(root, "whisper-small"),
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
  const smallFile = path.join(folders.small, small.files[0].name);
  const third = {
    available: () => fs.existsSync(smallFile),
    stop: () => stopped.push("small"),
    close() {},
    start: async () => "http://127.0.0.1:2",
  };
  const state = { config: { whisperDeleted: deleted }, used: null, saves: 0 };
  const voices = new Voices({
    servers: { whisper, parakeet: better, small: third },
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
    third,
    smallFile,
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

test("Whisper Small can be downloaded, used and deleted", async (t) => {
  const { voices, state, whisper, third, smallFile, data, stopped } = setup(t, {
    shared: false,
  });
  await voices.start();
  assert(!voices.state().small.here);
  assert.throws(() => voices.check("small"), /Download this voice model first/);
  await voices.act("download", "small");
  await voices.files.small.job;
  assert.deepEqual(fs.readFileSync(smallFile), data);
  // Whoever downloads it wants to use it. Whisper is its backup.
  assert.equal(state.config.voiceModel, "small");
  assert.equal(voices.state().chosen, "small");
  assert.equal(state.used, third);
  assert.equal(third.spare, whisper);
  voices.check("small");
  // Whisper is quicker, so it stays to show the words while somebody talks.
  assert.equal(third.helper, whisper);
  stopped.length = 0;
  voices.choose();
  assert(!stopped.includes("whisper"));
  assert(stopped.includes("parakeet"));
  // Whoever chooses another one keeps only that one in memory.
  state.config.voiceModel = "";
  voices.choose();
  assert(stopped.includes("small"));
  state.config.voiceModel = "small";
  voices.choose();
  const after = await voices.act("remove", "small");
  assert(!fs.existsSync(smallFile));
  assert.equal(after.chosen, "whisper");
  assert.equal(state.config.voiceModel, "");
  assert.equal(state.used, whisper);
});

test("deleting a model that isn’t in use changes nothing else", async (t) => {
  const { voices, state, better } = setup(t);
  await voices.start();
  await voices.act("download", "small");
  await voices.files.small.job;
  state.config.voiceModel = "parakeet";
  voices.choose();
  const after = await voices.act("remove", "small");
  assert.equal(after.chosen, "parakeet");
  assert.equal(state.config.voiceModel, "parakeet");
  assert.equal(state.used, better);
});

test("Whisper Small is enough on its own, and then it stays", async (t) => {
  const { voices, state, third, file } = setup(t, { shared: false });
  await voices.start();
  await voices.act("download", "small");
  await voices.files.small.job;
  await voices.act("remove", "whisper");
  assert(!fs.existsSync(file));
  assert.equal(state.used, third);
  assert.equal(third.spare, null);
  assert(!voices.state().small.removable);
  await assert.rejects(voices.act("remove", "small"), /only voice/);
  // An older choice that's gone doesn't leave anyone without a voice.
  state.config.voiceModel = "parakeet";
  voices.choose();
  assert.equal(voices.state().chosen, "small");
});

test("the downloaded model runs from its own folder", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "tb-small-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const programs = path.join(root, "programs");
  const folder = path.join(root, "Zoë 日本");
  fs.mkdirSync(programs);
  fs.mkdirSync(folder);
  const file = { name: "small.bin", size: 4 };
  const server = new DownloadedWhisper(programs, { folder, file });
  assert(!server.available());
  fs.writeFileSync(path.join(programs, server.programs[0]), "");
  fs.writeFileSync(path.join(folder, file.name), "123");
  assert(!server.available());
  fs.writeFileSync(path.join(folder, file.name), "1234");
  assert(server.available());
  assert.equal(server.folder(), folder);
  const args = server.args(1, "/secret");
  // Never a full path, which could hold characters the program can't open.
  assert.equal(args[args.indexOf("--model") + 1], "small.bin");
});

test("TinyASR works on its own when Whisper Base, Small and Parakeet are absent", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "tb-tinyasr-alone-"));
  t.after(() => {
    usePackagedWhisper(null);
    fs.rmSync(root, { recursive: true, force: true });
  });
  const folders = {
    whisper: path.join(root, "whisper"),
    tinyasr: path.join(root, "tinyasr"),
    parakeet: path.join(root, "parakeet"),
    small: path.join(root, "small"),
  };
  for (const dir of Object.values(folders)) fs.mkdirSync(dir);
  const whisper = {
    available: () => false,
    stop() {},
    close() {},
    start: async () => {
      throw Error("Whisper missing");
    },
  };
  const tinyasr = {
    available: () => true,
    ready: () => true,
    borrows: () => false,
    stop() {},
    close() {},
    start: async () => {},
    read: async () => "Hey TB",
  };
  const parakeet = {
    available: () => false,
    ready: () => false,
    borrows: () => false,
    stop() {},
    close() {},
    start: async () => {
      throw Error("Parakeet missing");
    },
  };
  const smallServer = {
    available: () => false,
    stop() {},
    close() {},
    start: async () => {
      throw Error("Small missing");
    },
  };
  const state = { config: { voiceModel: "tinyasr" }, used: null };
  const voices = new Voices({
    servers: { whisper, tinyasr, parakeet, small: smallServer },
    folders,
    config: () => state.config,
    save: (changes) => {
      state.config = { ...state.config, ...changes };
    },
    use(server) {
      state.used = server;
      usePackagedWhisper(server);
    },
  });
  await voices.start();
  assert.equal(state.used, tinyasr);
  assert.equal(voices.chosen, "tinyasr");
  assert.equal(whisper.incomplete, true);
  const reported = voices.state();
  assert.ok(reported);
  assert.equal(reported.chosen, "tinyasr");
  assert.equal(reported.tinyasr.here, true);
  assert.equal(reported.whisper.here, false);
  assert.equal(reported.tinyasr.removable, false);
});
