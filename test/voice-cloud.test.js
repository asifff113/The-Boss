const test = require("node:test");
const assert = require("node:assert/strict");
const {
  CloudVoice,
  services,
  sharedKey,
  voiceKey,
  withVoiceKey,
} = require("../app/voice-cloud");
const {
  canPreviewSpeech,
  ready,
  transcribe,
  usePackagedWhisper,
} = require("../app/local-services");
const { wave } = require("../app/speech");
const { Voices } = require("../app/voices");
const { setOption } = require("../app/options");

// Nothing here reaches a real service. The keys are made up.
const clip = wave(Buffer.alloc(32000), 16000);
const storage = {
  isEncryptionAvailable: () => true,
  encryptString: (text) => Buffer.from("locked:" + text),
  decryptString: (data) => data.toString().replace(/^locked:/, ""),
};
const signal = () => new AbortController().signal;
const answer = (text) => async () => Response.json({ text });
function online(request, options = {}) {
  const sent = [];
  let now = 0;
  const voice = new CloudVoice({
    id: "groq",
    key: () => "gsk_synthetic",
    now: () => now,
    ...options,
    request: (url, init) => {
      sent.push({ url, ...init });
      return request(url, init);
    },
  });
  return { voice, sent, later: (ms) => (now += ms) };
}
const local = (text = "from this computer") => {
  const server = {
    clips: 0,
    inferenceMs: 100,
    start: async () => {},
    read: async () => (server.clips++, text),
    stop() {},
  };
  return server;
};
test.afterEach(() => usePackagedWhisper(null));

test("a service gets the clip, the key and nothing about this computer", async () => {
  for (const [id, url, fields] of [
    [
      "groq",
      "https://api.groq.com/openai/v1/audio/transcriptions",
      { model: "whisper-large-v3-turbo", language: "en" },
    ],
    [
      "openai",
      "https://api.openai.com/v1/audio/transcriptions",
      { model: "gpt-transcribe", "languages[]": "en" },
    ],
  ]) {
    const { voice, sent } = online(answer("Open Chrome."), { id });
    usePackagedWhisper(voice);
    assert.equal(await transcribe(clip, fetch, signal()), "Open Chrome");
    assert.equal(sent.length, 1);
    const [{ url: to, method, headers, body, redirect }] = sent;
    assert.deepEqual([to, method, redirect], [url, "POST", "error"]);
    assert.deepEqual(headers, { Authorization: "Bearer gsk_synthetic" });
    for (const [name, value] of Object.entries(fields))
      assert.equal(body.get(name), value);
    assert.equal(body.get("file").size, 32044);
    assert.equal(body.get("file").name, "command.wav");
    const known = ["file", "model", "language", "temperature", "prompt"];
    known.push("languages[]", "keywords[]");
    for (const name of body.keys()) assert(known.includes(name), name);
    // OpenAI refuses the whole request for these.
    for (const word of body.getAll("keywords[]"))
      assert.doesNotMatch(word, /[<>\r\n]/);
  }
});

test("words that nobody said are left out", async () => {
  for (const said of ["Thank you.", " you", "[Music]"]) {
    usePackagedWhisper(online(answer(said)).voice);
    assert.equal(await transcribe(clip, fetch, signal()), "");
  }
});

test("a model on this computer takes over when the service can’t answer", async () => {
  for (const [request, problem] of [
    [async () => new Response("", { status: 401 }), /doesn’t accept/],
    [async () => new Response("", { status: 429 }), /reached a limit/],
    [async () => new Response("", { status: 500 }), /couldn’t answer \(500\)/],
    [async () => Response.json({ nothing: 1 }), /couldn’t answer/],
    [async () => Promise.reject(TypeError("fetch failed")), /can’t reach Groq/],
  ]) {
    let told = 0;
    const { voice, sent, later } = online(request, { changed: () => told++ });
    voice.spare = local();
    usePackagedWhisper(voice);
    assert.equal(await transcribe(clip, fetch, signal()), "from this computer");
    assert.match(voice.problem, problem);
    assert.doesNotMatch(voice.problem, /gsk_/);
    assert.equal(told, 1);
    // The next clip doesn't wait for the same problem again.
    await transcribe(clip, fetch, signal());
    assert.equal(sent.length, 1);
    later(60001);
    await transcribe(clip, fetch, signal());
    assert.equal(sent.length, 2);
    // Without one, people hear what's wrong.
    voice.spare = null;
    await assert.rejects(transcribe(clip, fetch, signal()), problem);
  }
});

test("a service that works again is used again", async () => {
  let up = false;
  const { voice, later } = online(async () =>
    up ? Response.json({ text: "online" }) : new Response("", { status: 503 }),
  );
  voice.spare = local();
  usePackagedWhisper(voice);
  await transcribe(clip, fetch, signal());
  up = true;
  later(60001);
  assert.equal(await transcribe(clip, fetch, signal()), "online");
  assert.equal(voice.problem, "");
});

test("Stop is never answered by the other model", async () => {
  const stop = new AbortController();
  const { voice } = online(async () => {
    stop.abort();
    throw stop.signal.reason;
  });
  voice.spare = local();
  usePackagedWhisper(voice);
  await assert.rejects(transcribe(clip, fetch, stop.signal), /abort/i);
  assert.equal(voice.spare.clips, 0);
  assert.equal(voice.problem, "");
});

test("answers, practice and words while talking stay on this computer", async () => {
  const { voice, sent } = online(answer("online"));
  usePackagedWhisper(voice);
  // Without a model here, there are none.
  assert(!canPreviewSpeech(300));
  const only = { local: true };
  assert.equal(
    await transcribe(clip, fetch, signal(), null, { preview: true }),
    "",
  );
  await assert.rejects(ready("whisper", fetch, signal(), only), /no voice/);
  await assert.rejects(
    transcribe(clip, fetch, signal(), null, only),
    /no voice/,
  );
  voice.spare = local();
  assert(canPreviewSpeech(300));
  await ready("whisper", fetch, signal(), only);
  for (const options of [only, { preview: true }])
    assert.equal(
      await transcribe(clip, fetch, signal(), null, options),
      "from this computer",
    );
  // One that can't start is no reason to send them away either.
  voice.spare.start = async () => {
    throw Error("synthetic");
  };
  await assert.rejects(
    transcribe(clip, fetch, signal(), null, only),
    /no voice/,
  );
  assert.equal(sent.length, 0);
});

test("a key belongs to its service and is stored encrypted", () => {
  const next = withVoiceKey({}, "groq", " gsk_abc ", storage, {});
  assert(!JSON.stringify(next).includes("gsk_abc"));
  assert.equal(voiceKey("groq", next, storage, {}), "gsk_abc");
  assert.equal(voiceKey("openai", next, storage, {}), "");
  assert.equal(
    voiceKey("groq", {}, storage, { GROQ_API_KEY: "gsk_env" }),
    "gsk_env",
  );
  for (const [id, key] of [
    ["groq", "sk-proj-1"],
    ["groq", ""],
    ["groq", "gsk_a b"],
    ["groq", null],
    ["openai", "gsk_1"],
    ["openai", "sk-or-1"],
    ["openai", "sk-ant-1"],
  ])
    assert.throws(() => withVoiceKey({}, id, key, storage, {}), /API key/);
  assert.throws(
    () =>
      withVoiceKey(
        {},
        "groq",
        "gsk_abc",
        { ...storage, isEncryptionAvailable: () => false },
        {},
      ),
    /key store/,
  );
  // OpenAI as the AI and as the voice share one key.
  assert(sharedKey("openai", "openai"));
  assert(!sharedKey("openai", "groq"));
  assert(!sharedKey("groq", "openai"));
});

test("a new key is checked without any sound", async () => {
  const good = online(async () => Response.json({ data: [] }));
  await good.voice.check("gsk_new");
  assert.equal(good.sent[0].url, services.groq.root + "/models");
  assert.equal(good.sent[0].body, undefined);
  // Some keys may only do speech.
  await online(async () => new Response("", { status: 403 })).voice.check("a");
  await assert.rejects(
    online(async () => new Response("", { status: 401 })).voice.check("a"),
    /doesn’t accept/,
  );
});

test("the model that was in use stands behind the service", async () => {
  const stopped = [];
  const server = (id, here) => ({
    here,
    available: () => here,
    stop: () => stopped.push(id),
    close() {},
  });
  const servers = {
    whisper: server("whisper", true),
    parakeet: { ...server("parakeet", true), ready: () => true },
    small: server("small", false),
  };
  let config = setOption({ voiceModel: "parakeet" }, "voiceModel", "groq");
  config.voiceBackup = "parakeet";
  let key = "";
  const { voice } = online(answer(""), { key: () => key });
  let used;
  const voices = new Voices({
    servers,
    cloud: { groq: voice },
    folders: { whisper: "a", parakeet: "b", small: "c" },
    config: () => config,
    save: (changes) => (config = { ...config, ...changes }),
    use: (next) => (used = next),
  });
  // Without a key, nothing goes to the service.
  voices.choose();
  assert.equal(used, servers.parakeet);
  assert.equal(voices.state().chosen, "parakeet");
  assert.throws(() => voices.check("groq"), /Add your Groq API key/);
  key = "gsk_synthetic";
  voices.check("groq");
  stopped.length = 0;
  voices.choose();
  assert.equal(used, voice);
  assert.equal(voice.spare, servers.parakeet);
  assert.deepEqual(stopped, ["whisper", "small"]);
  const { chosen, cloud } = voices.state();
  assert.equal(chosen, "groq");
  assert.deepEqual(cloud, { groq: { name: "Groq", ready: true, problem: "" } });
  // Going back uses nothing online.
  config = setOption(config, "voiceModel", "");
  voices.choose();
  assert.equal(used, servers.whisper);
  assert.equal(voices.service, "");
});
