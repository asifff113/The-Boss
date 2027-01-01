// Puku, in two ways. A plan works through the Puku CLI that the person installed
// and signed in to. A key works with Puku's own service.
const { existsSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { dirname, join } = require("node:path");
const { plans } = require("./ai");
const { ClaudeCode, run } = require("./claude");
const cli = require("./official-cli");
const { WhisperGateway } = require("./vercel");

const service = plans.puku.name;
const windows = process.platform === "win32";

// Puku was seen to drop the rules that a request carries in their usual place,
// without an error. So they also come first in what the person said.
const spoken = (rules) =>
  "<instructions>\n" + rules + "\n</instructions>\nFollow these instructions.";

// ---- With a plan ----

function program() {
  const found = windows
    ? cli.find("puku-cli.cmd", [join(process.env.APPDATA || "", "npm")])
    : cli.find("puku-cli", [
        ...cli.homeFolders(".local/bin"),
        "/opt/homebrew/bin",
        "/usr/local/bin",
      ]);
  if (!found) throw cli.missing(service);
  return found;
}
// npm on Windows adds a script that only a terminal can start. Start Node with
// the program that this script would.
function launch() {
  const file = program();
  if (!windows) return { file, first: [] };
  const folder = dirname(file);
  const main = join(folder, "node_modules/@puku/puku-cli/dist/cli.mjs");
  const node = cli.find("node", [
    folder,
    join(process.env.ProgramFiles || "", "nodejs"),
  ]);
  if (!node || !existsSync(main)) throw cli.missing(service);
  return { file: node, first: [main] };
}

const flags = ({ model, effort = "low", rulesFile, format }) => [
  "--print",
  "--verbose",
  ...["--model", model],
  ...["--effort", effort],
  ...["--input-format", "stream-json"],
  ...["--output-format", "stream-json"],
  ...["--tools", ""],
  ...["--setting-sources", ""],
  ...["--permission-mode", "dontAsk"],
  "--strict-mcp-config",
  "--disable-slash-commands",
  "--no-session-persistence",
  ...["--system-prompt-file", rulesFile],
  ...(format ? ["--json-schema", JSON.stringify(format)] : []),
];

// Returning structured output is the only tool it may have or use.
const structuredOutput = "StructuredOutput";
function reader(structured) {
  let ready = false,
    plan,
    result;
  return {
    line(text) {
      const event = JSON.parse(text);
      if (event.type === "system" && event.subtype === "init") {
        const { tools } = event;
        if (
          !Array.isArray(tools) ||
          tools.some((name) => name !== structuredOutput)
        )
          throw cli.usedTool(service);
        ready = true;
      }
      if (event.type === "assistant") {
        const { content } = event.message ?? {};
        for (const part of Array.isArray(content) ? content : []) {
          if (part?.type !== "tool_use") continue;
          if (part.name !== structuredOutput) throw cli.usedTool(service);
          plan = part.input;
        }
      }
      if (event.type !== "result") return;
      if (!ready || result) throw cli.failed(service);
      result = event;
    },
    message(code) {
      if (!result) throw cli.noAnswer(service);
      const text = typeof result.result === "string" ? result.result : "";
      if (result.is_error || code !== 0 || result.subtype !== "success") {
        if (/log(?:ged)? ?in|authenticat|oauth|expired|401/i.test(text))
          throw cli.signedOut(service);
        if (/limit|credit|429/i.test(text)) throw cli.overLimit(service);
        throw cli.failed(service);
      }
      const chosen = result.structured_output ?? plan;
      return structured && chosen ? cli.fromPlan(chosen) : cli.answer(text);
    },
  };
}
const maker = {
  service,
  folder: "tb-puku-",
  launch,
  flags,
  reader,
  spoken,
  // It would start itself a second time, and stopping it would miss that one.
  env: { PUKU_CLI_DISABLE_HEAP_RELAUNCH: "1" },
};

async function check(signal, start) {
  const { code, output } = await run(["auth", "status", "--json"], {
    maker,
    start,
    cwd: tmpdir(),
    signal: AbortSignal.any([
      AbortSignal.timeout(15000),
      ...(signal ? [signal] : []),
    ]),
  });
  let status;
  try {
    status = JSON.parse(output);
  } catch {}
  if (code !== 0 || status?.loggedIn !== true) throw cli.signedOut(service);
}
const models = async () => plans.puku.models.map(({ id }) => ({ id }));

class Puku extends ClaudeCode {
  static label = service;
  static maker = maker;

  check(signal) {
    return check(signal, this.start);
  }
}

// ---- With a key ----

const base = "https://api.sdk.puku.sh/v1";
const endpoint = base + "/messages";
const headers = (key) => ({
  "x-api-key": key,
  "anthropic-version": "2023-06-01",
  "Content-Type": "application/json",
});

const picture = /^data:(image\/(?:jpeg|png));base64,([a-zA-Z0-9+/]+={0,2})$/;
function part(item) {
  if (item.type === "text") return { type: "text", text: item.text };
  const [, type, data] = picture.exec(item.image_url?.url) ?? [];
  if (!data) throw Error("Missing screen image.");
  return { type: "image", source: { type: "base64", media_type: type, data } };
}
function blocks({ role, content, tool_calls: calls, tool_call_id: id }) {
  if (role === "tool")
    return [{ type: "tool_result", tool_use_id: id, content }];
  if (calls?.length)
    return calls.map(({ id, function: { name, arguments: input } }) => ({
      type: "tool_use",
      id,
      name,
      input: JSON.parse(input),
    }));
  return typeof content === "string"
    ? [{ type: "text", text: content }]
    : content.map(part);
}
// The same conversation in the form that Puku takes. Two messages in a row from
// one side become one.
function request({ model, messages, tools }) {
  const rules = messages.find(({ role }) => role === "system")?.content ?? "";
  const turns = [
    { role: "user", content: [{ type: "text", text: spoken(rules) }] },
  ];
  for (const message of messages) {
    if (message.role === "system") continue;
    const role = message.role === "assistant" ? "assistant" : "user";
    const content = blocks(message);
    if (turns.at(-1).role === role) turns.at(-1).content.push(...content);
    else turns.push({ role, content });
  }
  return {
    model,
    max_tokens: 4096,
    system: rules,
    // Thinking first would make every click slower.
    thinking: { type: "disabled" },
    messages: turns,
    ...(tools && {
      tools: tools.map(({ function: { name, description, parameters } }) => ({
        name,
        description,
        input_schema: parameters,
      })),
    }),
  };
}
// Puku AI can write a list or a number as text, or leave out the list around a
// single step. That's the same plan, and TB checks it like any other.
const numbers = ["x", "y", "w", "h", "dy", "seconds"];
const parsed = (value) => {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
};
function tidy(value) {
  const input = parsed(value);
  if (!input || typeof input !== "object") return input;
  let steps = parsed(input.steps ?? (input.action ? input : undefined));
  if (steps?.action) steps = [steps];
  if (!Array.isArray(steps)) return input;
  return {
    steps: steps.map((item) => {
      const step = parsed(item);
      if (!step || typeof step !== "object") return step;
      const next = { ...step };
      for (const name of numbers)
        if (
          typeof next[name] === "string" &&
          /^-?\d+(?:\.\d+)?$/.test(next[name])
        )
          next[name] = Number(next[name]);
      return next;
    }),
  };
}
function response(result) {
  const content = Array.isArray(result?.content) ? result.content : [];
  const calls = content
    .filter(({ type }) => type === "tool_use")
    .map(({ id, name, input }) => ({
      id,
      type: "function",
      function: { name, arguments: JSON.stringify(tidy(input)) },
    }));
  const text = content
    .filter(({ type }) => type === "text")
    .map(({ text }) => text)
    .join("");
  return {
    choices: [
      {
        message: {
          role: "assistant",
          content: text || null,
          ...(calls.length && { tool_calls: calls }),
        },
        finish_reason:
          result?.stop_reason === "max_tokens"
            ? "length"
            : calls.length
              ? "tool_calls"
              : "stop",
      },
    ],
  };
}

class PukuKey extends WhisperGateway {
  static label = "Puku";
  static endpoint = endpoint;

  constructor(key, callbacks, send = fetch) {
    // Local speech recognition uses the same request function.
    super(key, callbacks, async (url, init) => {
      if (url !== endpoint) return send(url, init);
      const reply = await send(url, {
        ...init,
        headers: headers(key),
        body: JSON.stringify(request(JSON.parse(init.body))),
      });
      return reply.ok ? Response.json(response(await reply.json())) : reply;
    });
  }
}

module.exports = {
  Puku,
  PukuKey,
  check,
  flags,
  headers,
  launch,
  models,
  program,
  reader,
  request,
  response,
};
