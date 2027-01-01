// Gemini, through the Antigravity CLI that the person installed and signed in
// to. It speaks the Agent Client Protocol, which other programs may use to put
// their own interface on it. Antigravity has no switch that removes its tools,
// so TB denies them all and ends it as soon as it tries one.
const { spawn } = require("node:child_process");
const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = require("node:fs");
const { rm } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const cli = require("./official-cli");
const { wingetFolders } = require("./plan-terminal");

const service = "Antigravity";
const mostOutput = 4 * 1024 * 1024;
// “strict” asks before every tool, and nobody ever says yes to it here.
const settings = {
  toolPermission: "strict",
  enableTerminalSandbox: true,
  allowNonWorkspaceAccess: false,
  permissions: {
    deny: [
      "command(*)",
      "read_file(*)",
      "write_file(*)",
      "read_url(*)",
      "execute_url(*)",
      "download_url(*)",
      "mcp(*)",
    ],
  },
};

function program() {
  const found = cli.find("agy", [
    ...(process.env.LOCALAPPDATA
      ? [join(process.env.LOCALAPPDATA, "agy", "bin")]
      : []),
    ...cli.homeFolders(".local/bin", ".gemini/bin"),
    ...wingetFolders("antigravity"),
  ]);
  if (!found) throw cli.missing(service);
  return found;
}

// One running copy, in a folder of its own. It sees none of the person's
// Antigravity settings, plugins or conversations, and what it writes there,
// pictures included, is deleted when it ends.
class Agent {
  constructor(start = spawn) {
    const file = program();
    this.folder = mkdtempSync(join(tmpdir(), "tb-antigravity-"));
    this.work = join(this.folder, "work");
    const data = join(this.folder, "data");
    try {
      mkdirSync(this.work);
      mkdirSync(join(data, "antigravity-cli"), { recursive: true });
      writeFileSync(
        join(data, "antigravity-cli", "settings.json"),
        JSON.stringify(settings),
      );
      this.child = start(
        file,
        [
          "acp",
          "--sandbox",
          "--disable-telemetry=true",
          "--include-default-customizations=false",
          "--gemini-dir",
          data,
        ],
        {
          cwd: this.work,
          env: cli.environment(),
          windowsHide: true,
          stdio: ["pipe", "pipe", "ignore"],
        },
      );
    } catch (error) {
      rmSync(this.folder, { recursive: true, force: true });
      throw error;
    }
    // Quitting doesn't wait for the program to end, so delete it then as well.
    this.quit = () => {
      this.child.kill();
      try {
        rmSync(this.folder, {
          recursive: true,
          force: true,
          maxRetries: 10,
          retryDelay: 50,
        });
      } catch {}
    };
    process.once("exit", this.quit);
    this.waiting = new Map();
    this.sessions = new Map();
    this.seq = 0;
    let rest = "";
    this.child.stdout.setEncoding("utf8");
    this.child.stdout.on("data", (text) => {
      if (this.ended) return;
      const lines = (rest + text).split("\n");
      rest = lines.pop();
      if (rest.length > mostOutput) return this.end(cli.failed(service));
      try {
        for (const line of lines) if (line.trim()) this.read(JSON.parse(line));
      } catch {
        this.end(cli.failed(service));
      }
    });
    this.child.stdin.on("error", () => {});
    this.child.once("error", () => {
      this.end(cli.failed(service));
      this.clean();
    });
    this.child.once("close", () => {
      this.end(cli.noAnswer(service));
      this.clean();
    });
    this.ready = this.request("initialize", {
      protocolVersion: 1,
      clientInfo: { name: "tb", version: "1" },
      clientCapabilities: {
        fs: { readTextFile: false, writeTextFile: false },
        terminal: false,
      },
    }).then(({ protocolVersion, agentCapabilities }) => {
      if (
        protocolVersion !== 1 ||
        agentCapabilities?.promptCapabilities?.image !== true
      )
        throw cli.failed(service);
    });
    this.ready.catch(() => {});
  }
  write(message) {
    this.child.stdin.write(
      JSON.stringify({ jsonrpc: "2.0", ...message }) + "\n",
    );
  }
  request(method, params) {
    if (this.ended) return Promise.reject(this.ended);
    return new Promise((resolve, reject) => {
      const id = ++this.seq;
      this.waiting.set(id, { resolve, reject });
      this.write({ id, method, params });
    });
  }
  read({ id, method, params, result, error }) {
    if (method) {
      const update = params?.update;
      const kind = String(update?.sessionUpdate ?? "");
      // A request to us is always for a file, a terminal or a permission.
      if (id !== undefined || kind.startsWith("tool_call"))
        return this.end(cli.usedTool(service));
      if (kind === "agent_message_chunk" && update.content?.type === "text")
        this.sessions.get(params.sessionId)?.(update.content.text);
      return;
    }
    const waiting = this.waiting.get(id);
    if (!waiting) return;
    this.waiting.delete(id);
    if (!error) return waiting.resolve(result ?? {});
    const why = String(error.message ?? "");
    waiting.reject(
      error.code === -32000
        ? cli.signedOut(service)
        : /quota|limit|exhausted|429/i.test(why)
          ? cli.overLimit(service)
          : cli.failed(service),
    );
  }
  async session() {
    await this.ready;
    const { sessionId, models } = await this.request("session/new", {
      cwd: this.work,
      mcpServers: [],
    });
    if (typeof sessionId !== "string" || !sessionId) throw cli.failed(service);
    return { sessionId, models: models?.availableModels };
  }
  // Every reply gets a new session, so nothing carries over that TB
  // didn't send.
  async prompt({ model, prompt, signal }) {
    signal.throwIfAborted();
    const stopped = Promise.withResolvers();
    stopped.promise.catch(() => {});
    let sessionId;
    const abort = () => {
      if (sessionId)
        this.write({ method: "session/cancel", params: { sessionId } });
      stopped.reject(signal.reason);
    };
    signal.addEventListener("abort", abort, { once: true });
    const step = (work) => Promise.race([work, stopped.promise]);
    try {
      ({ sessionId } = await step(this.session()));
      await step(
        this.request("session/set_model", { sessionId, modelId: model }),
      );
      let text = "";
      this.sessions.set(sessionId, (more) => {
        text += more;
        if (text.length > mostOutput) this.end(cli.failed(service));
      });
      const { stopReason } = await step(
        this.request("session/prompt", { sessionId, prompt }),
      );
      // A reply that was cut off could still hold a whole step.
      if (stopReason !== "end_turn") throw cli.noAnswer(service);
      return text;
    } finally {
      signal.removeEventListener("abort", abort);
      this.sessions.delete(sessionId);
      if (sessionId && !this.ended)
        this.request("session/close", { sessionId }).catch(() => {});
    }
  }
  end(error = cli.noAnswer(service)) {
    if (this.ended) return;
    this.ended = error;
    for (const { reject } of this.waiting.values()) reject(error);
    this.waiting.clear();
    this.child.stdin.end();
    this.child.kill();
  }
  clean() {
    process.off("exit", this.quit);
    return rm(this.folder, {
      recursive: true,
      force: true,
      maxRetries: 5,
    }).catch(() => {});
  }
}

function check(signal, start = spawn) {
  return new Promise((resolve, reject) => {
    const child = start(program(), ["login", "--status"], {
      cwd: tmpdir(),
      env: cli.environment(),
      windowsHide: true,
      // It prints the address of the account. Nobody here needs to know it.
      stdio: "ignore",
      signal: AbortSignal.any([
        AbortSignal.timeout(15000),
        ...(signal ? [signal] : []),
      ]),
    });
    child.once("error", () =>
      reject(signal?.aborted ? signal.reason : cli.failed(service)),
    );
    child.once("close", (code) =>
      code === 0 ? resolve() : reject(cli.signedOut(service)),
    );
  });
}
// What this account offers. Orchestrators start other agents, so leave them out.
async function models(_, start) {
  const agent = new Agent(start);
  const timer = setTimeout(() => agent.end(cli.failed(service)), 30000);
  try {
    const { models: list } = await agent.session();
    return (Array.isArray(list) ? list : [])
      .map((m) => m?.modelId)
      .filter((id) => typeof id === "string" && !/orchestrator/.test(id))
      .map((id) => ({ id }));
  } finally {
    clearTimeout(timer);
    agent.end();
  }
}

// It answers in plain text, so the format is part of the request. Steps count
// only if they are the whole reply. JSON that doesn't parse is sent back once.
function parse(text) {
  const [, fenced] =
    /^```(?:json)?\s*([\s\S]*?)\s*```$/.exec(text.trim()) ?? [];
  const body = fenced ?? text.trim();
  if (!body.startsWith("{")) return cli.answer(body);
  try {
    return cli.fromPlan(JSON.parse(body));
  } catch {
    return cli.proposal(body);
  }
}
function request(messages, tool) {
  const format =
    tool &&
    '\n\nReply with one JSON object and nothing else, either {"steps":[…]} or {"reply":"…"}. It has to follow this JSON schema: ' +
      JSON.stringify(cli.schema(tool));
  return [
    { type: "text", text: cli.rules(messages, tool) + (format || "") },
    ...cli
      .turns(messages)
      .map(({ text, image }) =>
        image
          ? { type: "image", mimeType: image.type, data: image.data }
          : { type: "text", text },
      ),
  ];
}

class Antigravity extends cli.OfficialClient {
  static label = service;

  check(signal) {
    // Starting takes about five seconds, so don't wait for the check first.
    // Nothing is sent before it passes.
    this.agent();
    return check(signal, this.start);
  }
  agent() {
    if (!this.running || this.running.ended)
      this.running = new Agent(this.start);
    return this.running;
  }
  async reply({ model, messages, tool, signal }) {
    const text = await this.agent().prompt({
      model,
      prompt: request(messages, tool),
      signal,
    });
    return tool ? parse(text) : cli.answer(text);
  }
  close() {
    super.close();
    this.running?.end();
  }
}
module.exports = {
  Agent,
  Antigravity,
  check,
  models,
  parse,
  program,
  request,
  settings,
};
