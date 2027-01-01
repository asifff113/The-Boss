const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { PassThrough } = require("node:stream");

const windows = process.platform === "win32";
// The program has to exist somewhere, but it is never started here.
const folder = fs.mkdtempSync(path.join(os.tmpdir(), "tb-test-"));
const main = path.join(folder, "node_modules/@puku/puku-cli/dist/cli.mjs");
fs.mkdirSync(path.dirname(main), { recursive: true });
for (const file of windows
  ? [path.join(folder, "puku-cli.cmd"), path.join(folder, "node.exe"), main]
  : [path.join(folder, "puku-cli")])
  fs.writeFileSync(file, "", { mode: 0o755 });
process.env.PATH = folder + path.delimiter + process.env.PATH;
if (windows) process.env.APPDATA = folder;
test.after(() => fs.rmSync(folder, { recursive: true, force: true }));

const {
  Puku,
  PukuKey,
  check,
  launch,
  models,
  reader,
  request,
} = require("../app/puku");
const { checkKey, inspectServer } = require("../app/connections");
const { recognize, serviceName, knownEfforts, plans } = require("../app/ai");
const { terminalCommand } = require("../app/plan-terminal");

const picture = "data:image/jpeg;base64,AAAA";
const init = {
  type: "system",
  subtype: "init",
  tools: ["StructuredOutput"],
  mcp_servers: [],
};
const done = { type: "result", subtype: "success", is_error: false };
const read = (lines, code = 0, structured = true) => {
  const events = reader(structured);
  for (const line of lines) events.line(JSON.stringify(line));
  return events.message(code);
};
const uses = (name, input) => ({
  type: "assistant",
  message: { content: [{ type: "tool_use", name, input }] },
});
function program(lines, code = 0) {
  const runs = [];
  const start = (file, args, options) => {
    const child = Object.assign(new EventEmitter(), {
      stdin: new PassThrough(),
      stdout: new PassThrough(),
      kill() {
        setImmediate(() => this.emit("close", null));
      },
    });
    const run = { file, args, options, input: "" };
    const flag = args.indexOf("--system-prompt-file");
    if (flag > 0) run.rules = fs.readFileSync(args[flag + 1], "utf8");
    runs.push(run);
    const status = args.includes("auth");
    child.stdin.on("data", (text) => (run.input += text));
    child.stdin.on("end", () => {
      const said = status ? [{ loggedIn: true }] : lines;
      for (const line of said) child.stdout.write(JSON.stringify(line) + "\n");
      setImmediate(() =>
        setImmediate(() => child.emit("close", status ? 0 : code)),
      );
    });
    return child;
  };
  return { start, runs };
}
const callbacks = (more) => ({
  model: "puku-ai-2.8",
  preferences: "",
  arm() {},
  status() {},
  cancel() {},
  frame: async () => picture,
  ...more,
});

test("the Puku CLI is started without a shell, keys or tools", async () => {
  process.env.PUKU_API_KEY = "synthetic-key";
  const { start, runs } = program([
    init,
    { ...done, structured_output: { reply: "Finished" } },
  ]);
  const answer = Promise.withResolvers();
  const client = new Puku(
    null,
    callbacks({ effort: "medium", done: answer.resolve, fail: answer.reject }),
  );
  client.start = start;
  try {
    client.ask("Open the settings");
    assert.equal(await answer.promise, "Finished");
  } finally {
    client.close();
    delete process.env.PUKU_API_KEY;
  }
  const { file, first } = launch();
  if (windows) {
    assert.equal(path.basename(file), "node.exe");
    assert.deepEqual(first, [main]);
  }
  const run = runs.find(({ input }) => input);
  assert.equal(run.file, file);
  const args = run.args.slice(first.length);
  const value = (flag) => args[args.indexOf(flag) + 1];
  assert.equal(value("--model"), "puku-ai-2.8");
  assert.equal(value("--effort"), "medium");
  assert.equal(value("--tools"), "");
  assert.equal(value("--setting-sources"), "");
  assert.equal(value("--permission-mode"), "dontAsk");
  assert(!run.options.shell);
  assert(!JSON.stringify(run.options.env).includes("synthetic-key"));
  assert.equal(run.options.env.PUKU_CLI_DISABLE_HEAP_RELAUNCH, "1");
  // Its service was seen to drop the rules from their usual place.
  const { content } = JSON.parse(run.input).message;
  assert(run.rules.length > 100);
  assert(content[0].text.includes(run.rules));
  assert(content.some(({ type }) => type === "image"));
});

test("the Puku CLI may only return steps or an answer", () => {
  const steps = [{ action: "wait", seconds: 1 }];
  const inOutput = read([init, { ...done, structured_output: { steps } }]);
  const inCall = read([init, uses("StructuredOutput", { steps }), done]);
  for (const message of [inOutput, inCall])
    assert.deepEqual(
      JSON.parse(message.tool_calls[0].function.arguments).steps,
      steps,
    );
  assert.equal(read([init, { ...done, result: "Hello" }]).content, "Hello");
  assert.throws(
    () => read([{ ...init, tools: ["Bash"] }, done]),
    /tool of its own/,
  );
  assert.throws(() => read([init, uses("Bash", {}), done]), /tool of its own/);
  assert.throws(() => read([done]), /couldn’t answer/);
  assert.throws(() => read([init]), /without an answer/);
});

test("what went wrong in the Puku CLI is explained", async () => {
  const fails = (result) => () =>
    read([init, { ...done, is_error: true, result }], 1);
  assert.throws(fails("Not logged in · Please run /login"), /Sign in to Puku/);
  assert.throws(fails("Credit balance is too low"), /limit reached/);
  assert.throws(fails("Something else"), /couldn’t answer/);
  const status = (value, code) => (file, args) => {
    const { start } = program([]);
    const child = start(
      file,
      args.filter((arg) => arg !== "auth"),
      {},
    );
    child.stdout.write(JSON.stringify(value));
    child.stdin.removeAllListeners("end");
    setImmediate(() => setImmediate(() => child.emit("close", code)));
    return child;
  };
  await check(undefined, status({ loggedIn: true }, 0));
  await assert.rejects(
    check(undefined, status({ loggedIn: false }, 1)),
    /Sign in to Puku/,
  );
});

test("Puku plans have three models, each with efforts", async () => {
  assert.deepEqual(
    (await models()).map(({ id }) => id),
    ["puku-ai-2.8", "puku-ai-2.7", "claude-opus-4-8"],
  );
  assert.deepEqual(knownEfforts("puku"), ["low", "medium", "high", "max"]);
  assert.equal(serviceName("puku"), plans.puku.name);
  assert.equal(serviceName("pukukey"), "Puku");
});

test(
  "the terminal installs and signs in to the Puku CLI",
  { skip: !windows },
  () => {
    assert.equal(
      terminalCommand("puku").command,
      "npm install --global @puku/puku-cli",
    );
    assert.deepEqual(terminalCommand("puku", "C:\\A & B\\puku-cli.cmd"), {
      cwd: "C:\\A & B",
      command: ".\\puku-cli.cmd auth login",
    });
  },
);

test("a request is rewritten in the form that Puku takes", () => {
  const body = request({
    model: "opus-4.8",
    messages: [
      { role: "system", content: "The rules" },
      { role: "user", content: "Before" },
      { role: "assistant", content: "Sure" },
      {
        role: "user",
        content: [
          { type: "text", text: "Open it" },
          { type: "image_url", image_url: { url: picture } },
        ],
      },
      {
        role: "assistant",
        content: null,
        tool_calls: [
          { id: "a", function: { name: "desktop", arguments: '{"steps":[]}' } },
        ],
      },
      { role: "tool", tool_call_id: "a", content: "Executed" },
      { role: "user", content: [{ type: "text", text: "Updated" }] },
    ],
    tools: [
      { function: { name: "desktop", description: "D", parameters: { a: 1 } } },
    ],
  });
  assert.deepEqual(
    body.messages.map(({ role }) => role),
    ["user", "assistant", "user", "assistant", "user"],
  );
  assert.match(body.messages[0].content[0].text, /The rules/);
  assert.deepEqual(body.messages[2].content[1].source, {
    type: "base64",
    media_type: "image/jpeg",
    data: "AAAA",
  });
  assert.deepEqual(body.messages[3].content, [
    { type: "tool_use", id: "a", name: "desktop", input: { steps: [] } },
  ]);
  assert.deepEqual(body.messages[4].content, [
    { type: "tool_result", tool_use_id: "a", content: "Executed" },
    { type: "text", text: "Updated" },
  ]);
  assert.deepEqual(body.tools[0].input_schema, { a: 1 });
});

test("a Puku key works a request through to the end", async () => {
  const sent = [];
  const replies = [
    [
      {
        type: "tool_use",
        id: "one",
        name: "desktop",
        input: { steps: [{ action: "press", text: "down", effect: "none" }] },
      },
    ],
    [{ type: "text", text: "Finished" }],
  ];
  const ran = [];
  const answer = Promise.withResolvers();
  const client = new PukuKey(
    "synthetic-key",
    callbacks({
      act: async (steps) => {
        ran.push(steps);
        return "Executed";
      },
      done: answer.resolve,
      fail: (message) => answer.reject(Error(message)),
    }),
    async (url, { headers, body, redirect }) => {
      sent.push({ url, headers, body: JSON.parse(body), redirect });
      const content = replies.shift();
      const calls = content[0].type === "tool_use";
      return Response.json({
        content,
        stop_reason: calls ? "tool_use" : "end_turn",
      });
    },
  );
  client.ask("Press the down key twice in this window");
  assert.equal(await answer.promise, "Finished");
  client.close();
  assert.equal(ran.length, 1);
  assert.equal(sent.length, 2);
  for (const { url, headers, redirect } of sent) {
    assert.equal(url, "https://api.sdk.puku.sh/v1/messages");
    assert.equal(headers["x-api-key"], "synthetic-key");
    assert(!Object.keys(headers).some((name) => /authorization/i.test(name)));
    assert.equal(redirect, "error");
  }
  assert.equal(sent[1].body.messages.at(-1).content[0].type, "tool_result");
});

test("a refused Puku key is reported without the key", async () => {
  const answer = Promise.withResolvers();
  const client = new PukuKey(
    "synthetic-key",
    callbacks({ done: answer.reject, fail: answer.resolve }),
    async () => new Response("synthetic-key", { status: 401 }),
  );
  client.ask("Open the settings");
  assert.equal(await answer.promise, "Check your Puku API key.");
  client.close();
});

test("checking a Puku key runs no model", async () => {
  const seen = [];
  const answers = (status) => async (url, init) => {
    seen.push({ url, ...init });
    return new Response("", { status });
  };
  // The key is checked before anything else, so these come after a good one.
  for (const status of [200, 400, 404])
    await checkKey("pukukey", "puku-ai-2.8", "synthetic-key", answers(status));
  await assert.rejects(
    checkKey("pukukey", "puku-ai-2.8", "synthetic-key", answers(401)),
    /Puku didn’t accept this key/,
  );
  await assert.rejects(
    checkKey("pukukey", "puku-ai-2.8", "synthetic-key", answers(402)),
    /out of credit/,
  );
  for (const { url, headers } of seen) {
    assert.match(url, /^https:\/\/api\.sdk\.puku\.sh\/.*\/count_tokens$/);
    assert.equal(headers["x-api-key"], "synthetic-key");
    assert.equal(headers.Authorization, undefined);
  }
});

test("a Puku key is recognized, and its address isn’t taken for a server", async () => {
  assert.deepEqual(recognize("pk_0123456789"), { service: "Puku" });
  for (const address of ["https://api.puku.sh/v1", "https://api-cli.puku.sh"])
    await assert.rejects(
      inspectServer(address, "synthetic-key", () =>
        assert.fail("Nothing may be sent."),
      ),
      /Use an API key/,
    );
});
