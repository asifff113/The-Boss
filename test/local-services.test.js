const test = require("node:test");
const assert = require("node:assert/strict");
const {
  studioModel,
  verifyOllama,
  discover,
  transcribe,
} = require("../app/local-services");
const { wave } = require("../app/speech");
const { trouble } = require("../app/trouble");
const { translate } = require("../app/i18n");
const { marked } = require("./fixtures/marked");

const ok = (data) => ({ ok: true, json: async () => data });
const wav = "data:audio/wav;base64,UklGRg==";

test("studioModel and verifyOllama reject JSON null and non-array metadata cleanly", async () => {
  await assert.rejects(
    studioModel(async () => ok(null)),
    /MonstarX Studio/,
  );
  await assert.rejects(
    studioModel(async () => ok({ data: "bad" })),
    /MonstarX Studio/,
  );
  await assert.rejects(
    verifyOllama("qwen3-vl:2b", async () => ok(null)),
    /vision support/,
  );
  await assert.rejects(
    verifyOllama("qwen3-vl:2b", async () => ok({ capabilities: "vision" })),
    /vision support/,
  );
});

test("discover skips null or malformed Ollama model entries instead of failing discovery", async () => {
  const result = await discover(
    "ollama",
    async () =>
      ok({
        models: [
          null,
          { name: 123 },
          { name: "qwen3-vl:2b-instruct" },
          { name: "remote-tag", remote_host: "https://example.com" },
        ],
      }),
    false,
  );
  assert.equal(result.error, "");
  assert.deepEqual(result.models, ["qwen3-vl:2b-instruct"]);

  const nonArray = await discover(
    "ollama",
    async () => ok({ models: "bad" }),
    false,
  );
  assert.deepEqual(nonArray.models, []);
  assert.match(nonArray.error, /Install a local vision model/);
});

test("transcribe reports clean errors on JSON null and non-JSON 200 responses", async () => {
  await assert.rejects(
    transcribe(wav, async () => ok(null), new AbortController().signal),
    /Missing local transcript/,
  );
  await assert.rejects(
    transcribe(
      wav,
      async () => ({
        ok: true,
        json: async () => {
          throw new SyntaxError("Unexpected token <");
        },
      }),
      new AbortController().signal,
    ),
    /Local speech recognition failed/,
  );
});

test("transcribe explains a Whisper timeout instead of the abort message", async () => {
  const timedOut = async () => {
    throw new DOMException(
      "The operation was aborted due to timeout",
      "TimeoutError",
    );
  };
  await assert.rejects(
    transcribe(wav, timedOut, new AbortController().signal),
    /Local Whisper took more than 30 seconds/,
  );
});

test("a speech server that stops isn’t shown as a lost connection to the AI", async () => {
  const stopped = async () => {
    throw new TypeError("fetch failed");
  };
  const { message } = await transcribe(
    wav,
    stopped,
    new AbortController().signal,
  ).catch((error) => error);
  assert.match(message, /Restart whisper-server/);
  for (const connection of ["vercel", "chatgpt", "custom", "here"])
    for (const tr of [translate, marked]) {
      const page = trouble(message, { connection, platform: "linux", tr });
      assert.equal(page.text, tr(message));
      assert.equal(page.left.act, "dismiss");
      assert.equal(page.right.act, "retry");
    }
});

// The private AI stops for want of memory. Speech is another program, so closing
// other apps because of it would be the wrong advice.
test("any speech problem is about speech, also with the private AI", async () => {
  const { message: rejected } = await transcribe(
    wav,
    async () => ({ ok: false }),
    new AbortController().signal,
  ).catch((error) => error);
  assert.match(rejected, /^Local speech recognition failed/);
  for (const message of [
    rejected,
    "Voice couldn’t start. Try again, or reopen TB. You can still type.",
    "Voice stopped unexpectedly. Try again.",
  ])
    for (const connection of ["here", "ollama", "custom", "openai"])
      for (const tr of [translate, marked]) {
        const page = trouble(message, { connection, platform: "darwin", tr });
        assert.equal(page.text, tr(message), connection);
        assert.equal(page.right.act, "retry");
      }
});

test("Whisper can time out while reading the response body", async () => {
  const request = async () => ({
    ok: true,
    async json() {
      throw new DOMException("deadline", "TimeoutError");
    },
  });
  await assert.rejects(
    transcribe(wav, request, new AbortController().signal),
    /Local Whisper took more than 30 seconds/,
  );
});

test("an expired Whisper request cannot return a command even when the body resolves", async (t) => {
  const original = AbortSignal.timeout;
  let deadline;
  t.mock.method(AbortSignal, "timeout", (ms) =>
    ms === 30000 ? deadline.signal : original(ms),
  );
  for (const phase of ["headers", "body"]) {
    deadline = new AbortController();
    const expire = () =>
      deadline.abort(new DOMException("deadline", "TimeoutError"));
    let reads = 0;
    const request = async () => {
      if (phase === "headers") expire();
      return {
        ok: true,
        async json() {
          reads++;
          if (phase === "body") expire();
          return { text: "Scroll down." };
        },
      };
    };
    await assert.rejects(
      transcribe(wav, request, new AbortController().signal),
      /Local Whisper took more than 30 seconds/,
    );
    assert.equal(reads, phase === "headers" ? 0 : 1);
  }
});

test("Whisper gets 30 seconds for each half minute of speech", async (t) => {
  const limits = [];
  const original = AbortSignal.timeout;
  t.mock.method(AbortSignal, "timeout", (ms) => {
    limits.push(ms);
    return original(ms);
  });
  for (const seconds of [1, 30, 31, 120])
    await transcribe(
      wave(Buffer.alloc(seconds * 32000), 16000),
      async () => ok({ text: "Hello" }),
      new AbortController().signal,
    );
  assert.deepEqual(limits, [30000, 30000, 60000, 120000]);
});

test("transcribe keeps the original error when the caller cancelled", async () => {
  const controller = new AbortController();
  controller.abort();
  const timedOut = new DOMException(
    "The operation was aborted due to timeout",
    "TimeoutError",
  );
  await assert.rejects(
    transcribe(
      wav,
      async () => {
        throw timedOut;
      },
      controller.signal,
    ),
    (error) => error === timedOut,
  );
});

test("the hint has no commands in it", async () => {
  const { LocalCommands } = require("../app/commands");
  let hint;
  await transcribe(
    wav,
    async (_, { body }) => {
      hint = body.get("prompt");
      return ok({ text: "Scroll down" });
    },
    new AbortController().signal,
  );
  assert.match(hint, /tab, window/);
  // Without this word "Run workflow daily report" becomes one made-up name.
  assert.match(hint, /workflow/);
  const commands = new LocalCommands();
  for (const noun of [hint, ...hint.split(/[,.] ?/)].filter(Boolean))
    assert.equal(commands.match(noun), undefined, noun);
  assert.equal(
    await transcribe(
      wav,
      async () => ok({ text: hint }),
      new AbortController().signal,
    ),
    "",
  );
});

test("a request that Whisper splits into lines stays one line", async () => {
  const text = await transcribe(
    wav,
    async () => ok({ text: " Relabel the axes to\n month and signups.\n" }),
    new AbortController().signal,
  );
  assert.equal(text, "Relabel the axes to month and signups");
});
