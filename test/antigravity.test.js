const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { PassThrough } = require("node:stream");
const { runInNewContext } = require("node:vm");
const { setTimeout: wait } = require("node:timers/promises");
const { Antigravity, check, models, parse } = require("../app/antigravity");

const folder = fs.mkdtempSync(path.join(os.tmpdir(), "tb-test-"));
fs.writeFileSync(
  path.join(folder, process.platform === "win32" ? "agy.exe" : "agy"),
  "",
  { mode: 0o755 },
);
process.env.PATH = folder + path.delimiter + process.env.PATH;
test.after(() => fs.rmSync(folder, { recursive: true, force: true }));

const picture = "data:image/png;base64,AAAA";
const until = async (ready) => {
  for (let i = 0; i < 400 && !ready(); i++) await wait(5);
  assert(ready());
};
// A copy of the protocol, as far as TB uses it. “turn” answers a prompt.
function agent({ status = 0, turn, image = true, refuse } = {}) {
  const log = { starts: [], got: [], status: 0 };
  const start = (file, args, options) => {
    const child = Object.assign(new EventEmitter(), {
      kill() {
        if (child.gone) return;
        child.gone = true;
        setImmediate(() => child.emit("close", null));
      },
    });
    if (args[0] === "login") {
      log.status++;
      setImmediate(() => child.emit("close", status));
      return child;
    }
    child.stdin = new PassThrough();
    child.stdout = new PassThrough();
    const data = args[args.indexOf("--gemini-dir") + 1];
    log.starts.push({
      args,
      options,
      child,
      data,
      settings: JSON.parse(
        fs.readFileSync(path.join(data, "antigravity-cli/settings.json")),
      ),
    });
    const send = (message) =>
      child.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...message }) + "\n");
    let sessions = 0,
      rest = "";
    child.stdin.on("data", (text) => {
      const lines = (rest + text).split("\n");
      rest = lines.pop();
      for (const line of lines) {
        const { id, method, params } = JSON.parse(line);
        log.got.push({ method, params });
        const answer = (result) => send({ id, result });
        if (method === "initialize")
          answer({
            protocolVersion: 1,
            agentCapabilities: { promptCapabilities: { image } },
          });
        else if (method === "session/new")
          refuse
            ? send({ id, error: refuse })
            : answer({
                sessionId: "s" + ++sessions,
                models: {
                  availableModels: [
                    { modelId: "gemini-4-neon-low" },
                    { modelId: "gemini-pro-orchestrator" },
                  ],
                },
              });
        else if (method === "session/prompt")
          turn({
            say: (text) =>
              send({
                method: "session/update",
                params: {
                  sessionId: params.sessionId,
                  update: {
                    sessionUpdate: "agent_message_chunk",
                    content: { type: "text", text },
                  },
                },
              }),
            send,
            end: (stopReason = "end_turn") => answer({ stopReason }),
            round: log.got.filter((g) => g.method === method).length,
            params,
          });
        else if (id !== undefined) answer({});
      }
    });
    return child;
  };
  return { start, log };
}
function client(options) {
  const { start, log } = agent(options);
  const seen = { done: [], errors: [], acts: [] };
  const bot = new Antigravity("unused", {
    start,
    model: "gemini-4-neon-low",
    preferences: "",
    arm() {},
    cancel() {},
    status() {},
    frame: async () => picture,
    act: async (steps) => void seen.acts.push(steps),
    error: (text) => seen.errors.push(text),
    done: (text) => seen.done.push(text),
  });
  return { bot, log, seen };
}
const gone = ({ options }) =>
  until(() => !fs.existsSync(path.dirname(options.cwd)));

test("a request acts, looks again in a new session and answers", async () => {
  const steps = [{ action: "scroll", dy: 600, effect: "none" }];
  const { bot, log, seen } = client({
    turn({ say, end, round }) {
      const text = JSON.stringify(round === 1 ? { steps } : { reply: "Done" });
      say(text.slice(0, 9));
      say(text.slice(9));
      end();
    },
  });
  await bot.ask("Scroll down a bit");
  assert.deepEqual(seen, { done: ["Done"], errors: [], acts: [steps] });
  assert.equal(log.starts.length, 1, "One copy serves the whole request");
  assert.equal(
    log.status,
    1,
    "The sign-in is checked before the first picture",
  );
  const prompts = log.got.filter((g) => g.method === "session/prompt");
  assert.deepEqual(
    prompts.map((p) => p.params.sessionId),
    ["s1", "s2"],
  );
  assert.deepEqual(prompts[0].params.prompt.at(-1), {
    type: "image",
    mimeType: "image/png",
    data: "AAAA",
  });
  assert.deepEqual(
    log.got.find((g) => g.method === "session/set_model").params,
    { sessionId: "s1", modelId: "gemini-4-neon-low" },
  );
  bot.close();
  await gone(log.starts[0]);
});

test("Antigravity starts apart from the person's own, with every tool denied", async () => {
  process.env.GEMINI_API_KEY = "synthetic-key";
  try {
    const { bot, log } = client({
      turn({ say, end }) {
        say('{"reply":"Hi"}');
        end();
      },
    });
    await bot.ask("Describe the window");
    const [{ args, options, settings, data }] = log.starts;
    assert.equal(args[0], "acp");
    assert(args.includes("--sandbox"));
    assert(args.includes("--include-default-customizations=false"));
    assert(!args.some((arg) => /skip-permissions/.test(arg)));
    assert(path.relative(os.tmpdir(), data).startsWith("tb-antigravity-"));
    assert.equal(settings.toolPermission, "strict");
    assert.equal(settings.permissions.allow, undefined);
    for (const kind of [
      "command",
      "read_file",
      "write_file",
      "read_url",
      "mcp",
    ])
      assert(settings.permissions.deny.includes(kind + "(*)"));
    assert(!JSON.stringify(options.env).includes("synthetic-key"));
    const { clientCapabilities } = log.got[0].params;
    assert.deepEqual(clientCapabilities, {
      fs: { readTextFile: false, writeTextFile: false },
      terminal: false,
    });
    bot.close();
    await gone(log.starts[0]);
  } finally {
    delete process.env.GEMINI_API_KEY;
  }
});

test("the first sign of a tool ends Antigravity, and steps after it never run", async () => {
  const plan = '{"steps":[{"action":"click","x":1,"y":2,"effect":"none"}]}';
  for (const sign of [
    (sessionId) => ({
      method: "session/update",
      params: { sessionId, update: { sessionUpdate: "tool_call" } },
    }),
    (sessionId) => ({
      id: 7,
      method: "session/request_permission",
      params: { sessionId },
    }),
    (sessionId) => ({
      id: 8,
      method: "fs/read_text_file",
      params: { sessionId, path: "/etc/hosts" },
    }),
  ]) {
    const { bot, log, seen } = client({
      turn({ say, send, end, params }) {
        send(sign(params.sessionId));
        say(plan);
        end();
      },
    });
    await bot.ask("Open the menu");
    assert.deepEqual(seen.acts, []);
    assert.match(seen.errors[0], /tool of its own/);
    assert(log.starts[0].child.gone);
    await gone(log.starts[0]);
  }
});

test("a cut-off reply, a lost program and a refused account never act", async () => {
  const plan = '{"steps":[{"action":"click","x":1,"y":2,"effect":"none"}]}';
  for (const [options, message] of [
    [
      {
        turn({ say, end }) {
          say(plan);
          end("max_tokens");
        },
      },
      /without an answer/,
    ],
    [{ image: false }, /couldn’t answer/],
    [{ refuse: { code: -32000, message: "x" } }, /^Sign in to Antigravity/],
    [{ refuse: { code: 1, message: "Quota exhausted" } }, /usage limit/],
    [{ status: 1 }, /^Sign in to Antigravity/],
  ]) {
    const { bot, log, seen } = client(options);
    await bot.ask("Open the menu");
    assert.deepEqual(seen.acts, []);
    assert.match(seen.errors[0], message);
    if (options.status)
      assert(!log.got.some((g) => g.method === "session/prompt"));
    for (const run of log.starts) await gone(run);
  }
});

test("Stop cancels the turn at once and ignores what still arrives", async () => {
  let late;
  const { bot, log, seen } = client({ turn: (turn) => (late = turn) });
  const asked = bot.ask("Open the menu");
  await until(() => late);
  bot.interrupt();
  await asked;
  await until(() => log.got.some((g) => g.method === "session/cancel"));
  late.say('{"steps":[{"action":"click","x":1,"y":2,"effect":"none"}]}');
  late.end();
  await wait(20);
  assert.deepEqual(seen, { done: [], errors: [], acts: [] });
  bot.close();
  await gone(log.starts[0]);
});

test("steps count only as a whole reply of JSON", () => {
  const plan = '{"steps":[{"action":"click","x":1,"y":2,"effect":"none"}]}';
  assert.equal(parse("```json\n" + plan + "\n```").tool_calls.length, 1);
  assert.equal(parse(plan).tool_calls.length, 1);
  assert.equal(parse("Sure! " + plan).tool_calls, undefined);
  assert.equal(parse('{"reply":"Three"}').content, "Three");
  assert.equal(parse("Three").content, "Three");
  // Broken JSON goes back to the model, not to the person.
  assert.equal(
    parse('{"steps":[').tool_calls[0].function.arguments,
    '{"steps":[',
  );
});

test("the sign-in and the models come from the program itself", async () => {
  await check(undefined, agent().start);
  await assert.rejects(
    check(undefined, agent({ status: 1 }).start),
    /Sign in to Antigravity first/,
  );
  const { start, log } = agent();
  assert.deepEqual(await models(undefined, start), [
    { id: "gemini-4-neon-low" },
  ]);
  assert(log.starts[0].child.gone);
  await gone(log.starts[0]);
});

test("each model is one choice with every effort it has", () => {
  const { modelFamilies, modelName, plans } = require("../app/ai");
  const families = modelFamilies(
    [
      "gemini-helium-high",
      "gemini-helium-xhigh",
      "gemini-helium-medium",
      "gemini-helium-low",
      "claude-opus-5-5-low",
      "claude-opus-5-5-high",
      "gemini-4-carbon-low",
      "gemini-4-neon-xhigh",
      "gemini-4-neon-low",
      "something-new",
    ],
    plans.antigravity.models.map((m) => m.id),
  );
  assert.deepEqual(
    families.map(({ name, efforts }) => [name, ...efforts]),
    [
      ["Gemini Neon", "low", "xhigh"],
      ["Gemini Carbon", "low"],
      ["Gemini Helium", "low", "medium", "high", "xhigh"],
      ["Claude Opus 5.5", "low", "high"],
      ["something-new"],
    ],
  );
  assert.equal(families[2].base, "gemini-helium");
  assert.equal(modelName("gemini-helium-medium"), "Gemini Helium");
  assert.equal(modelName("google/gemini-new-low"), "google/gemini-new-low");
  assert.equal(modelName("gpt-oss-120b-medium"), "GPT-Oss 120b");
  assert.equal(modelName("gpt-6.1-terra"), "GPT-6.1 Terra");
});

// The real settings pages with only enough of a window around them.
function settings(listed) {
  const node = (tag, props, children) => ({
    tag,
    value: "",
    ...props,
    children: children.flat(Infinity).filter(Boolean),
    append() {},
    querySelector() {},
    addEventListener() {},
    replaceChildren(...next) {
      this.children = next;
    },
  });
  const h = (tag, props, ...children) => node(tag, props, children);
  const connected = [];
  const panel = h("panel");
  const context = {
    ...require("../app/ai"),
    h,
    panel,
    $: () => panel,
    window: panel,
    fail: assert.fail,
    reason: (e) => e.message,
    tr: (text) => text,
    tip: (text) => h("tip", { text }),
    opens: (title) => h("opens", { title }),
    row: (title) => h("row", { title }),
    toggles: (title) => h("toggles", { title }),
    segments: (label, list, current, change) =>
      h("segments", { label, list: list.map(([id]) => id), current, change }),
    choices: (label, list, current, change) =>
      h("choices", { label, list, current, change }),
    prefs: {
      provider: "antigravity",
      model: "gemini-helium-medium",
      models: {},
      configured: true,
      credentials: {},
      customBaseUrl: "",
    },
    sky: {
      invoke: (name, choice) => {
        if (name === "models") return listed;
        if (name === "connect") connected.push(choice);
        return new Promise(() => {});
      },
    },
  };
  const pages = runInNewContext(
    fs.readFileSync(require.resolve("../app/settings"), "utf8") + "\npages;",
    context,
  );
  const all = (nodes, tag) =>
    nodes
      .filter(Boolean)
      .flatMap((n) => [
        ...(n.tag === tag ? [n] : []),
        ...all(n.children ?? [], tag),
      ]);
  return { pages, all, connected };
}
const helium = ["high", "medium", "low"].map((e) => ({
  id: "gemini-helium-" + e,
}));

test("model and effort are apart before Antigravity’s list has arrived", () => {
  const { pages, all, connected } = settings(new Promise(() => {}));
  const page = pages.ai();
  const [models] = all(page, "choices");
  assert.deepEqual(
    Array.from(models.list, (m) => m.title),
    ["Gemini Neon", "Gemini Carbon", "Gemini Helium"],
  );
  assert.equal(models.current, "antigravity gemini-helium-medium");
  const [efforts] = all(page, "segments");
  assert.deepEqual(Array.from(efforts.list), ["low", "medium", "high"]);
  assert.equal(efforts.current, "medium");
  // Another model keeps the effort, and another effort keeps the model.
  models.change(models.list[1].value);
  efforts.change("high");
  assert.deepEqual(
    connected.map((c) => c.model),
    ["gemini-4-carbon-medium", "gemini-helium-high"],
  );
});

test("More models has one row for each model, not one for each effort", async () => {
  const listed = Promise.resolve([...helium, { id: "gemini-4-neon-low" }]);
  const { pages, all } = settings(listed);
  const page = pages.models();
  await listed;
  await new Promise(setImmediate);
  const [models] = all(page, "choices");
  assert.deepEqual(
    Array.from(models.list, (m) => [m.title, m.detail, m.value]),
    [
      ["Gemini Neon", "", "gemini-4-neon-low"],
      ["Gemini Helium", "", "gemini-helium-medium"],
    ],
  );
  assert.equal(models.current, "gemini-helium-medium");
});
