// Claude, through the Claude Code that the person installed and signed in to.
// Each reply is one run of the program, without tools, settings or history.
// Starting it takes longer than some answers, so the next run starts early and
// waits. It holds the rules until then, and never a request or a picture.
const { spawn } = require("node:child_process");
const { mkdtempSync, rmSync, writeFileSync } = require("node:fs");
const { rm } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { plans } = require("./ai");
const cli = require("./official-cli");
const { wingetFolders } = require("./plan-terminal");
const { quickInstructions } = require("./realtime");
const { desktopTool } = require("./zoom");

const service = "Claude Code";
const mostOutput = 4 * 1024 * 1024;

function program() {
  const found = cli.find("claude", [
    ...cli.homeFolders(".local/bin", ".claude/local"),
    ...wingetFolders("claude"),
    ...(process.platform === "win32"
      ? [
          join(
            process.env.APPDATA || "",
            "npm/node_modules/@anthropic-ai/claude-code/bin",
          ),
        ]
      : ["/opt/homebrew/bin", "/usr/local/bin"]),
  ]);
  if (!found) throw cli.missing(service);
  return found;
}

// Resolves once the program has ended, so its folder can be deleted. A line
// that shouldn't be there ends the program right away.
function run(
  args,
  { cwd, input = "", signal, line, start = spawn, maker = own },
) {
  const { service } = maker;
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const { file, first } = maker.launch();
    const child = start(file, [...first, ...args], {
      cwd,
      env: { ...cli.environment(), ...maker.env },
      windowsHide: true,
      stdio: ["pipe", "pipe", "ignore"],
    });
    let output = "",
      size = 0,
      problem;
    const stop = (error) => {
      problem ??= error;
      child.kill();
    };
    const abort = () => stop(signal.reason);
    signal?.addEventListener("abort", abort, { once: true });
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (text) => {
      if (problem) return;
      size += text.length;
      if (size > mostOutput) return stop(cli.failed(service));
      output += text;
      if (!line) return;
      const lines = output.split("\n");
      output = lines.pop();
      try {
        for (const text of lines) if (text.trim()) line(text);
      } catch (error) {
        stop(error);
      }
    });
    const end = (error, code) => {
      signal?.removeEventListener("abort", abort);
      if (error) return reject(error);
      try {
        // The last line may not end with a line break.
        if (line && output.trim()) line(output);
        resolve({ code, output });
      } catch (error) {
        reject(error);
      }
    };
    child.once("error", () => end(problem ?? cli.failed(service)));
    child.once("close", (code) => end(problem, code));
    child.stdin.on("error", () => {});
    child.stdin.end(input);
  });
}

// A plan sign-in only. With a key from the Claude Console every request would
// be billed there instead.
async function check(signal, start) {
  const { code, output } = await run(["auth", "status"], {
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
  if (
    code !== 0 ||
    status?.loggedIn !== true ||
    status.authMethod !== "claude.ai" ||
    status.apiProvider !== "firstParty"
  )
    throw cli.signedOut(service);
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
  ...["--permission-prompts", "none"],
  "--strict-mcp-config",
  "--safe-mode",
  "--disable-slash-commands",
  "--no-session-persistence",
  ...["--system-prompt-file", rulesFile],
  ...(format ? ["--json-schema", JSON.stringify(format)] : []),
];

// Claude Code first reports what it loaded. Its internal way of returning
// structured output is the only thing it may have.
function reader(structured) {
  let ready = false,
    result;
  return {
    line(text) {
      const event = JSON.parse(text);
      if (event.type === "system" && event.subtype === "init") {
        const { tools, mcp_servers: servers, apiKeySource } = event;
        if (
          !Array.isArray(tools) ||
          tools.some((name) => name !== "StructuredOutput") ||
          !Array.isArray(servers) ||
          servers.length
        )
          throw cli.usedTool(service);
        if (apiKeySource !== undefined && apiKeySource !== "none")
          throw cli.signedOut(service);
        ready = true;
      }
      if (event.type !== "result") return;
      if (!ready || result) throw cli.failed(service);
      result = event;
    },
    message(code) {
      if (!result) throw cli.noAnswer(service);
      if (result.is_error || code !== 0 || result.subtype !== "success") {
        const why = String(result.result ?? "");
        if (/log(?:ged)? ?in|authenticat|oauth|401/i.test(why))
          throw cli.signedOut(service);
        if (/limit|429/i.test(why)) throw cli.overLimit(service);
        throw cli.failed(service);
      }
      if (structured) return cli.fromPlan(result.structured_output);
      return cli.answer(typeof result.result === "string" ? result.result : "");
    },
  };
}

// What another maker's program does differently, when it works like this one.
const own = {
  service,
  folder: "tb-claude-",
  launch: () => ({ file: program(), first: [] }),
  flags,
  reader,
};

// One run that has started and waits for its only message.
class Run {
  constructor({
    model,
    effort = "low",
    rules,
    format,
    start = spawn,
    maker = own,
  }) {
    this.service = maker.service;
    this.key = JSON.stringify([model, effort, rules, format]);
    const { file, first } = maker.launch();
    this.folder = mkdtempSync(join(tmpdir(), maker.folder));
    this.events = maker.reader(!!format);
    this.finished = Promise.withResolvers();
    this.finished.promise.catch(() => {});
    let output = "",
      size = 0;
    const lines = (text) => {
      for (const line of text) if (line.trim()) this.events.line(line);
    };
    try {
      const rulesFile = join(this.folder, "rules.txt");
      writeFileSync(rulesFile, rules, { mode: 0o600 });
      const args = maker.flags({ model, effort, rulesFile, format });
      this.child = start(file, [...first, ...args], {
        cwd: this.folder,
        env: { ...cli.environment(), ...maker.env },
        windowsHide: true,
        stdio: ["pipe", "pipe", "ignore"],
      });
    } catch (error) {
      rmSync(this.folder, { recursive: true, force: true });
      throw error;
    }
    // Quitting doesn't wait for a program that was only standing by.
    this.quit = () => {
      this.child.kill();
      try {
        rmSync(this.folder, { recursive: true, force: true, maxRetries: 5 });
      } catch {}
    };
    process.once("exit", this.quit);
    this.child.stdout.setEncoding("utf8");
    this.child.stdout.on("data", (text) => {
      if (this.problem) return;
      size += text.length;
      if (size > mostOutput) return this.end(cli.failed(this.service));
      const parts = (output + text).split("\n");
      output = parts.pop();
      try {
        lines(parts);
      } catch (error) {
        this.end(error);
      }
    });
    this.child.stdin.on("error", () => {});
    this.child.once("error", () => this.close(cli.failed(this.service)));
    this.child.once("close", (code) => {
      if (this.problem) return this.close(this.problem);
      try {
        // The last line may not end with a line break.
        lines([output]);
        this.close(null, this.events.message(code));
      } catch (error) {
        this.close(error);
      }
    });
  }
  end(error = cli.noAnswer(this.service)) {
    this.problem ??= error;
    this.child.kill();
  }
  close(error, message) {
    if (this.closed) return;
    this.closed = true;
    process.off("exit", this.quit);
    rm(this.folder, { recursive: true, force: true, maxRetries: 5 })
      .catch(() => {})
      .then(() =>
        error
          ? this.finished.reject(this.problem ?? error)
          : this.finished.resolve(message),
      );
  }
  get usable() {
    return !this.closed && !this.problem && !this.asked;
  }
  async ask(content, signal) {
    this.asked = true;
    const abort = () => this.end(signal.reason);
    if (signal.aborted) abort();
    signal.addEventListener("abort", abort, { once: true });
    try {
      if (!signal.aborted)
        this.child.stdin.end(
          JSON.stringify({
            type: "user",
            message: { role: "user", content },
          }) + "\n",
        );
      return await this.finished.promise;
    } finally {
      signal.removeEventListener("abort", abort);
    }
  }
}

const shape = ({ model, effort, messages, tool, start, maker }) => ({
  model,
  effort: effort || "low",
  rules: cli.rules(messages, tool),
  format: tool && cli.schema(tool),
  start,
  maker,
});
// `standby` is a run that started early. It counts only if it got the very same
// model, rules and format.
async function reply(request) {
  const { messages, signal, standby } = request;
  signal.throwIfAborted();
  const options = shape(request);
  const { model, effort, rules, format } = options;
  const fits =
    standby?.usable &&
    standby.key === JSON.stringify([model, effort, rules, format]);
  if (!fits) standby?.end();
  const run = fits ? standby : new Run(options);
  const said = options.maker?.spoken
    ? [{ text: options.maker.spoken(rules) }]
    : [];
  const content = [...said, ...cli.turns(messages)].map(({ text, image }) =>
    image
      ? {
          type: "image",
          source: {
            type: "base64",
            media_type: image.type,
            data: image.data,
          },
        }
      : { type: "text", text },
  );
  return run.ask(content, signal);
}

// Every plan has these.
const models = async () => plans.claude.models.map(({ id }) => ({ id }));

class ClaudeCode extends cli.OfficialClient {
  static label = service;
  static maker = own;

  check(signal) {
    return check(signal, this.start);
  }
  // Start the run for the next reply. Without the program or a free process,
  // the reply itself tells what's wrong.
  standBy() {
    if (this.closed || this.standby?.usable) return;
    const messages = [
      {
        role: "system",
        content: quickInstructions + "\n" + this.preferences,
      },
    ];
    try {
      this.standby = new Run(
        shape({
          model: this.model,
          effort: this.effort,
          messages,
          tool: desktopTool(this),
          start: this.start,
          maker: this.constructor.maker,
        }),
      );
    } catch {
      this.standby = null;
    }
  }
  async reply(request) {
    const { standby } = this;
    this.standby = null;
    const answer = reply({
      ...request,
      effort: this.effort,
      start: this.start,
      maker: this.constructor.maker,
      standby,
    });
    // Most requests need another look, and the next one starts sooner too.
    if (request.tool) this.standBy();
    return answer;
  }
  close() {
    super.close();
    this.standby?.end();
    this.standby = null;
  }
}
module.exports = {
  ClaudeCode,
  Run,
  check,
  flags,
  models,
  program,
  reader,
  reply,
  run,
};
