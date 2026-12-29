const test = require("node:test");
const assert = require("node:assert/strict");
const { setImmediate: tick } = require("node:timers/promises");
const { Speech, wave } = require("../app/speech");
const { setOption } = require("../app/options");
const {
  canPreviewSpeech,
  previewsElsewhere,
  transcribe,
  usePackagedWhisper,
} = require("../app/local-services");

// `said` is what each clip turns out to be, in the order they are read.
function setup({ said = [], pause = "", ...hooks } = {}) {
  const state = { busy: false, acted: false, asked: [], shown: [], starts: 0 };
  const speech = new Speech(
    () => {
      state.starts++;
      speech.reset();
    },
    (audio, pending) => {
      state.busy = true;
      speech
        .transcript(audio, pending.controller.signal, pending)
        .then((text) => state.asked.push(text))
        .catch(() => {});
    },
    null,
    16000,
    () => state.busy,
  );
  let last = "";
  speech.useLocalTranscription(
    async (_audio, _signal, options) => {
      state.reads = (state.reads ?? 0) + 1;
      // A request is read more than once. The words only change with new ones.
      last = typeof said === "function" ? said(options) : (said[0] ?? last);
      return last;
    },
    (text) => state.shown.push(text),
    (text) => text === "scroll down",
    {
      pause: () => pause,
      joins: () => state.busy && !state.acted,
      alone: (text) => text === "stop",
      ...hooks,
    },
  );
  const frame = (loud) => Buffer.alloc(640, loud ? 20 : 0);
  const push = async (blocks, loud) => {
    for (let i = 0; i < blocks; i++) {
      speech.push(frame(loud));
      if (i % 5 === 4) await tick();
    }
    await tick();
  };
  return {
    state,
    speech,
    talk: async (text, blocks = 30) => {
      if (text) said[0] = text;
      await push(blocks, true);
    },
    quiet: (seconds) => push(Math.round(seconds * 50), false),
  };
}

test("a pause of more than a second doesn’t end a sentence", async () => {
  for (const [pause, still, over] of [
    ["short", 1, 1.3],
    ["", 1.8, 2.1],
    ["long", 3.3, 3.6],
  ]) {
    const { state, talk, quiet } = setup({ pause });
    await talk("open the file");
    await quiet(still);
    assert.deepEqual(state.asked, [], pause);
    // The words are there while TB waits.
    assert.equal(state.shown.at(-1), "open the file");
    // Going on makes it one longer sentence, read as a whole.
    await talk("open the file called notes");
    await quiet(still);
    assert.deepEqual(state.asked, []);
    await quiet(over - still);
    assert.deepEqual(state.asked, ["open the file called notes"]);
    assert.equal(state.starts, 1);
  }
});

test("words that can’t be the end get more time", async () => {
  for (const text of ["open Chrome and", "go to the", "I want, um...", "so,"]) {
    const { state, talk, quiet } = setup();
    await talk(text);
    await quiet(3.3);
    assert.deepEqual(state.asked, [], text);
    await quiet(0.4);
    assert.deepEqual(state.asked, [text]);
  }
  for (const text of ["turn it on", "log in.", "What is that?"]) {
    const { state, talk, quiet } = setup();
    await talk(text);
    await quiet(2.1);
    assert.deepEqual(state.asked, [text]);
  }
});

test("a whole command still runs at once", async () => {
  const { state, talk, quiet } = setup({ pause: "long" });
  await talk("scroll down");
  await quiet(0.3);
  assert.deepEqual(state.asked, ["scroll down"]);
});

test("a spoken stop doesn’t wait for the longer pause", async () => {
  for (const pause of ["", "long"]) {
    const { state, talk, quiet } = setup({ pause });
    await talk("stop");
    await quiet(1.3);
    assert.deepEqual(state.asked, ["stop"]);
  }
});

test("going on after the pause joins the request, if nothing was done yet", async () => {
  const { state, talk, quiet } = setup();
  await talk("open the file");
  await quiet(2.1);
  assert.deepEqual(state.asked, ["open the file"]);
  await quiet(1.5);
  await talk("and make it bigger");
  await quiet(1);
  // The box keeps the first words and adds the new ones.
  assert.equal(state.shown.at(-1), "open the file and make it bigger");
  assert(!state.shown.includes("and make it bigger"));
  await quiet(1.1);
  assert.equal(state.asked.at(-1), "open the file and make it bigger");
  // A third part goes behind both.
  await talk("then save it");
  await quiet(2.1);
  assert.equal(
    state.asked.at(-1),
    "open the file and make it bigger then save it",
  );
});

test("a new instruction stays on its own", async () => {
  for (const [text, change] of [
    ["stop", () => {}],
    ["scroll down", () => {}],
    // TB clicked something already, so the first words must not run again.
    ["and make it bigger", (state) => (state.acted = true)],
    // An answer or a finished request isn't waiting for more.
    ["and make it bigger", (state) => (state.busy = false)],
  ]) {
    const { state, talk, quiet } = setup();
    await talk("open the file");
    await quiet(2.1);
    change(state);
    await quiet(0.5);
    await talk(text);
    await quiet(2.1);
    assert.equal(state.asked.at(-1), text);
  }
  // Much later, it's a new thought.
  const { state, talk, quiet } = setup();
  await talk("open the file");
  await quiet(2.1);
  await quiet(4.5);
  await talk("what is the weather");
  await quiet(2.1);
  assert.equal(state.asked.at(-1), "what is the weather");
});

test("words that are still being read aren’t lost when somebody goes on", async () => {
  const slow = Promise.withResolvers();
  let reads = 0,
    later = false;
  const { state, talk, quiet } = setup({
    said: (options) =>
      later
        ? "and make it bigger"
        : options?.preview
          ? ""
          : reads++
            ? assert.fail()
            : slow.promise,
  });
  await talk();
  await quiet(2.1);
  assert.deepEqual(state.asked, []);
  later = true;
  await talk();
  await quiet(0.5);
  slow.resolve("open the file");
  await tick();
  await quiet(2);
  assert.equal(state.asked.at(-1), "open the file and make it bigger");
});

test("a slow model lets a quicker one show the words", async () => {
  const server = (text, inferenceMs) => ({
    inferenceMs,
    reads: 0,
    async start() {},
    async read() {
      this.reads++;
      return text;
    },
  });
  const helper = server("quick", 700);
  const slow = Object.assign(server("careful", 6000), { helper });
  const clip = wave(Buffer.alloc(32000), 16000);
  const { signal } = new AbortController();
  usePackagedWhisper(slow);
  try {
    assert(previewsElsewhere());
    assert(canPreviewSpeech(5000));
    assert.equal(
      await transcribe(clip, fetch, signal, null, { preview: true }),
      "quick",
    );
    assert.equal(await transcribe(clip, fetch, signal), "careful");
    assert.deepEqual([helper.reads, slow.reads], [1, 1]);
    // In a longer sentence, the words come from the quick one.
    const { state, talk, quiet } = setup({
      said: (options) => (options?.preview ? "quick" : "careful"),
    });
    await talk(null, 90);
    assert.equal(state.shown.at(-1), "quick");
    await quiet(2.1);
    assert.deepEqual(state.asked, ["careful"]);
    // Without another one, it does both, if there's time.
    slow.helper = null;
    assert(!previewsElsewhere());
    assert(!canPreviewSpeech(5000));
  } finally {
    usePackagedWhisper(null);
  }
});

test("a service gets a sentence once, when it’s over", async () => {
  const reads = { online: 0, here: 0 };
  let words = "open the file";
  const spare = {
    inferenceMs: 700,
    async start() {},
    async read() {
      reads.here++;
      return words;
    },
  };
  const online = {
    cloud: true,
    resting: () => false,
    async start() {},
    async read() {
      reads.online++;
      return words + ", please";
    },
    spare,
  };
  usePackagedWhisper(online);
  const { signal } = new AbortController();
  const clip = wave(Buffer.alloc(32000), 16000);
  const said = (options) => transcribe(clip, fetch, signal, null, options);
  try {
    const { state, talk, quiet } = setup({ said });
    for (let i = 0; i < 3; i++) {
      await talk();
      await quiet(1.5);
    }
    assert.equal(reads.online, 0);
    assert(reads.here > 0);
    assert.equal(state.shown.at(-1), "open the file");
    await quiet(0.6);
    assert.deepEqual(state.asked, ["open the file, please"]);
    assert.equal(reads.online, 1);
    // A whole command and “stop” don't need it at all.
    for (words of ["scroll down", "stop"]) {
      const other = setup({ said });
      await other.talk();
      await other.quiet(1.3);
      assert.deepEqual(other.state.asked, [words]);
    }
    // Nor does a noise.
    words = "";
    const noise = setup({ said });
    await noise.talk();
    await noise.quiet(2.1);
    assert.deepEqual(noise.state.asked, [""]);
    assert.equal(reads.online, 1);
    // Without a model here, the service still gets the whole sentence.
    online.spare = null;
    words = "open the file";
    const alone = setup({ said });
    await alone.talk();
    await alone.quiet(1.8);
    assert.deepEqual(alone.state.asked, []);
    await alone.quiet(0.3);
    assert.deepEqual(alone.state.asked, ["open the file, please"]);
    assert.deepEqual(alone.state.shown, []);
    assert.equal(reads.online, 2);
  } finally {
    usePackagedWhisper(null);
  }
});

test("only the three choices can be saved", () => {
  for (const value of ["", "short", "long"])
    assert.equal(setOption({}, "speechPause", value).speechPause, value);
  for (const value of ["10", 5, null, undefined])
    assert.throws(() => setOption({}, "speechPause", value));
});
