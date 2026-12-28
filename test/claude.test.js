const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { PassThrough } = require("node:stream");
const { setTimeout: wait } = require("node:timers/promises");
const { ClaudeCode, Run, check, flags, reply } = require("../app/claude");
const cli = require("../app/official-cli");
const { desktopTool } = require("../app/zoom");

// The program has to exist somewhere, but it is never started here.
const folder = fs.mkdtempSync(path.join(os.tmpdir(), "tb-test-"));
const name = process.platform === "win32" ? "claude.exe" : "claude";
fs.writeFileSync(path.join(folder, name), "", { mode: 0o755 });
process.env.PATH = folder + path.delimiter + process.env.PATH;
test.after(() => fs.rmSync(folder, { recursive: true, force: true }));

const picture = "data:image/jpeg;base64,AAAA";
const init = {
  type: "system",
  subtype: "init",
  tools: ["StructuredOutput"],
  mcp_servers: [],
  apiKeySource: "none",
};
const result = (more) => ({
  type: "result",
  subtype: "success",
  is_error: false,
  ...more,
});
const signedIn = {
  loggedIn: true,
  authMethod: "claude.ai",
  apiProvider: "firstParty",
};
// Each reply takes the next script: what it prints, and how it ends. So does each
// check of the sign-in, from its own list if there is one.
function programs(...scripts) {
  const runs = [];
  const { checks } = scripts[0] ?? {};
  if (checks) scripts.shift();
  const next = { check: 0, reply: 0 };
  const start = (file, args, options) => {
    const checking = args[0] === "auth";
    const {
      lines = [],
      code = 0,
      hang,
    } = (checks
      ? checking
        ? checks[next.check++]
        : scripts[next.reply++]
      : scripts[runs.length]) ?? {};
    const child = Object.assign(new EventEmitter(), {
      stdin: new PassThrough(),
      stdout: new PassThrough(),
      killed: false,
      kill() {
        this.killed = true;
        setImmediate(() => this.emit("close", null));
      },
    });
    const run = { args, options, child, input: "" };
    runs.push(run);
    child.stdin.on("data", (text) => (run.input += text));
    child.stdin.on("end", () => {
      for (const line of lines) child.stdout.write(JSON.stringify(line) + "\n");
      if (!hang)
        setImmediate(() => setImmediate(() => child.emit("close", code)));
    });
    return child;
  };
  return { start, runs };
}
const messages = [
  { role: "system", content: "The rules" },
  {
    role: "user",
    content: [
      { type: "text", text: "Open it" },
      { type: "image_url", image_url: { url: picture } },
    ],
  },
];
const tool = desktopTool({});
const ask = (lines, more = {}) => {
  const { start, runs } = programs({ lines, ...more });
  const signal = more.signal ?? new AbortController().signal;
  return {
    runs,
    done: reply({ model: "sonnet", messages, tool, signal, start }),
  };
};

test("Claude Code gets the picture and the rules, and no tools, keys or settings", async () => {
  process.env.ANTHROPIC_API_KEY = "synthetic-key";
  process.env.CLAUDECODE = "1";
  process.env.OPENAI_API_KEY = "synthetic-other";
  let rules;
  const { start, runs } = programs({
    lines: [init, result({ structured_output: { reply: "Done" } })],
  });
  try {
    const message = await reply({
      model: "sonnet",
      messages,
      tool,
      signal: new AbortController().signal,
      start(file, args, options) {
        const at = args[args.indexOf("--system-prompt-file") + 1];
        rules = fs.readFileSync(at, "utf8");
        assert.equal(path.dirname(at), options.cwd);
        return start(file, args, options);
      },
    });
    assert.equal(message.content, "Done");
  } finally {
    delete process.env.ANTHROPIC_API_KEY;
    delete process.env.CLAUDECODE;
    delete process.env.OPENAI_API_KEY;
  }
  const [{ args, options, input }] = runs;
  assert.match(rules, /^The rules/);
  assert(!fs.existsSync(options.cwd), "The temporary folder must be deleted");
  assert(!/synthetic/.test(JSON.stringify(options.env)));
  assert(!Object.keys(options.env).some((n) => /^CLAUDECODE|KEY/i.test(n)));
  const value = (flag) => args[args.indexOf(flag) + 1];
  assert.equal(value("--tools"), "");
  assert.equal(value("--setting-sources"), "");
  assert.equal(value("--permission-mode"), "dontAsk");
  for (const flag of [
    "--strict-mcp-config",
    "--safe-mode",
    "--disable-slash-commands",
    "--no-session-persistence",
  ])
    assert(args.includes(flag), flag);
  assert(!args.some((arg) => arg.includes("Open it")));
  const { message } = JSON.parse(input);
  assert.deepEqual(message.content, [
    { type: "text", text: "Open it" },
    {
      type: "image",
      source: { type: "base64", media_type: "image/jpeg", data: "AAAA" },
    },
  ]);
});

test("steps come back as one desktop call with an ID that TB made", async () => {
  const steps = [{ action: "click", x: 1, y: 2, effect: "none" }];
  const lines = [
    init,
    result({ uuid: "same", structured_output: { steps, reply: "ignored" } }),
  ];
  const [one, two] = await Promise.all([ask(lines).done, ask(lines).done]);
  assert.deepEqual(JSON.parse(one.tool_calls[0].function.arguments), { steps });
  assert.notEqual(one.tool_calls[0].id, two.tool_calls[0].id);
  assert.equal(one.content, null);
});

test("any other tool or server ends Claude Code before its reply counts", async () => {
  const steps = [{ action: "click", x: 1, y: 2, effect: "none" }];
  const good = result({ structured_output: { steps } });
  for (const change of [
    { tools: ["StructuredOutput", "Bash"] },
    { tools: undefined },
    { mcp_servers: [{ name: "files" }] },
    { mcp_servers: undefined },
  ]) {
    const { done, runs } = ask([{ ...init, ...change }, good]);
    await assert.rejects(done, /tool of its own/);
    assert(runs[0].child.killed);
  }
  // A key would bill another account.
  await assert.rejects(
    ask([{ ...init, apiKeySource: "ANTHROPIC_API_KEY" }, good]).done,
    /Sign in to Claude Code/,
  );
  // Nothing counts without that report, or twice.
  await assert.rejects(ask([good]).done, /couldn’t answer/);
  await assert.rejects(ask([init, good, good]).done, /couldn’t answer/);
});

test("a run that fails never turns into steps, and its words stay private", async () => {
  const structured_output = {
    steps: [{ action: "click", x: 1, y: 2, effect: "none" }],
  };
  for (const [lines, code, text] of [
    [[init], 0, /without an answer/],
    [[init, result({ structured_output })], 1, /couldn’t answer/],
    [
      [init, result({ subtype: "error_max_turns", structured_output })],
      0,
      /couldn’t answer/,
    ],
    [
      [init, result({ is_error: true, result: "Not logged in: /home/ana" })],
      1,
      /^Sign in to Claude Code first/,
    ],
    [
      [init, result({ is_error: true, result: "5-hour limit reached" })],
      1,
      /usage limit reached/,
    ],
  ])
    await assert.rejects(ask(lines, { code }).done, (error) => {
      assert.match(error.message, text);
      assert(!error.message.includes("ana"));
      return true;
    });
});

test("Stop ends Claude Code and deletes its folder", async () => {
  const controller = new AbortController();
  const { done, runs } = ask([init], {
    hang: true,
    signal: controller.signal,
  });
  while (!runs.length) await wait(5);
  controller.abort(Error("Cancelled"));
  await assert.rejects(done, /Cancelled/);
  assert(runs[0].child.killed);
  assert(!fs.existsSync(runs[0].options.cwd));
});

test("only a Claude plan counts as signed in", async () => {
  const status = (line, code = 0) =>
    check(undefined, programs({ lines: [line], code }).start);
  await status(signedIn);
  for (const [change, code] of [
    [{ loggedIn: false }, 1],
    [{}, 1],
    [{ authMethod: "api_key" }],
    [{ apiProvider: "bedrock" }],
  ])
    await assert.rejects(
      status({ ...signedIn, ...change }, code),
      /Sign in to Claude Code first/,
    );
});

function client(scripts, more = {}) {
  const { start, runs } = programs(...scripts);
  const log = { done: [], errors: [], acts: [], frames: 0 };
  const bot = new ClaudeCode("unused", {
    start,
    model: "sonnet",
    preferences: "",
    arm() {},
    cancel() {},
    status() {},
    frame: async () => (log.frames++, picture),
    act: async (steps) => void log.acts.push(steps),
    error: (text) => log.errors.push(text),
    done: (text) => log.done.push(text),
    ...more,
  });
  return { bot, log, runs };
}

test("a request checks the sign-in once, acts, looks again and answers", async () => {
  const steps = [{ action: "scroll", dy: 600, effect: "none" }];
  const { bot, log, runs } = client([
    { checks: [{ lines: [signedIn] }] },
    { lines: [init, result({ structured_output: { steps } })] },
    { lines: [init, result({ structured_output: { reply: "Scrolled" } })] },
  ]);
  await bot.ask("Scroll down a bit");
  assert.deepEqual(log.errors, []);
  assert.deepEqual(log.acts, [steps]);
  assert.deepEqual(log.done, ["Scrolled"]);
  assert.equal(log.frames, 2);
  const checks = runs.filter(({ args }) => args[0] === "auth");
  assert.deepEqual(
    checks.map(({ args }) => args),
    [["auth", "status"]],
  );
  // One for each answer, and one that waits for the next request.
  const [first, second, waiting] = runs.filter((run) => !checks.includes(run));
  assert.match(first.input, /The person said: Scroll down a bit|Scroll down/);
  assert.match(second.input, /You returned these steps/);
  assert.equal(waiting.input, "");
  assert(!waiting.child.killed);
  bot.close();
  assert(waiting.child.killed);
});

test("a run that starts early gets nothing until the sign-in is checked, and one message only", async () => {
  const { start, runs } = programs(
    { checks: [{ lines: [signedIn], hang: true }] },
    { lines: [init, result({ structured_output: { reply: "Hello" } })] },
  );
  const { bot, log } = client([], { start });
  bot.begin();
  const [early, check] = runs;
  assert.equal(check.args[0], "auth");
  const asked = bot.ask("Say hello");
  await wait(30);
  // The same run and the same check serve the request.
  assert.equal(runs.length, 2);
  assert.equal(early.input, "");
  assert.equal(log.frames, 1);
  check.child.emit("close", 0);
  await asked;
  assert.deepEqual(log.done, ["Hello"]);
  assert.equal(early.input.trim().split("\n").length, 1);
  assert.match(early.input, /Say hello/);
  const { cwd } = early.options;
  assert(!fs.existsSync(cwd), "The folder of a finished run is deleted");
  // The next request is checked again and gets a run of its own.
  const later = runs.length;
  bot.begin();
  assert.equal(runs[later].args[0], "auth");
  bot.close();
});

test("a sign-in that failed early is checked again for the next request", async () => {
  const { start, runs } = programs(
    {
      checks: [
        { lines: [{ loggedIn: false }], code: 1 },
        { lines: [signedIn] },
      ],
    },
    { lines: [init, result({ structured_output: { reply: "Hello" } })] },
  );
  const { bot, log } = client([], { start });
  bot.begin();
  await wait(30);
  // Someone signs in now, and asks right away.
  await bot.ask("Say hello");
  assert.deepEqual(log.done, ["Hello"]);
  assert.equal(runs.filter(({ args }) => args[0] === "auth").length, 2);
  bot.close();
});

test("a run that started early is dropped if the rules or the model changed", async () => {
  const steps = [{ action: "wait", effect: "none" }];
  const good = { lines: [init, result({ structured_output: { steps } })] };
  const { start, runs } = programs(good, good);
  const signal = new AbortController().signal;
  const standby = new Run({ model: "haiku", rules: "Old rules", start });
  const answer = await reply({
    model: "sonnet",
    messages,
    tool,
    signal,
    start,
    standby,
  });
  assert(answer.tool_calls);
  assert(runs[0].child.killed);
  assert.equal(runs[0].input, "");
  assert.match(runs[1].input, /Open it/);
});

test("signed out, nothing is sent and the words say what to do", async () => {
  const { bot, log, runs } = client([
    { checks: [{ lines: [{ loggedIn: false }], code: 1 }] },
  ]);
  await bot.ask("Open the menu");
  // A run was ready, but it never got the request, and it's gone.
  const [waiting] = runs.filter(({ args }) => args[0] !== "auth");
  assert.equal(waiting.input, "");
  assert(waiting.child.killed);
  assert.deepEqual(log.acts, []);
  assert.deepEqual(log.errors, [
    "Sign in to Claude Code first, then try again.",
  ]);
});

test("programs are only found by whole paths, and get no secrets", () => {
  const env = { PATH: ["", ".", "relative", folder].join(path.delimiter) };
  assert.equal(cli.find("claude", [], env), path.join(folder, name));
  assert.equal(cli.find("claude", [], { PATH: "." }), undefined);
  assert.equal(cli.find("not-here", [folder], { PATH: "" }), undefined);
  assert.deepEqual(
    Object.keys(
      cli.environment({
        PATH: "p",
        HOME: "h",
        GEMINI_API_KEY: "k",
        CLAUDE_CODE_OAUTH_TOKEN: "t",
        ANTHROPIC_BASE_URL: "u",
        NODE_OPTIONS: "--require x",
      }),
    ).filter((n) => !/proxy/i.test(n)),
    ["PATH", "HOME"],
  );
  assert(!flags({ model: "m", rulesFile: "r" }).includes("--json-schema"));
});
