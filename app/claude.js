// Claude, through the Claude Code that the person installed and signed in to.
// Each reply is one run of the program, without tools, settings or history.
const { spawn } = require("node:child_process");
const { mkdtemp, rm, writeFile } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { plans } = require("./ai");
const cli = require("./official-cli");

const service = "Claude Code";
const mostOutput = 4 * 1024 * 1024;

function program() {
  const found = cli.find("claude", [
    ...cli.homeFolders(".local/bin", ".claude/local"),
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
function run(args, { cwd, input = "", signal, line, start = spawn }) {
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    const child = start(program(), args, {
      cwd,
      env: cli.environment(),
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

const flags = ({ model, rulesFile, format }) => [
  "--print",
  "--verbose",
  ...["--model", model],
  ...["--effort", "low"],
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

async function reply({ model, messages, tool, signal, start }) {
  const folder = await mkdtemp(join(tmpdir(), "opensky-claude-"));
  try {
    const rulesFile = join(folder, "rules.txt");
    await writeFile(rulesFile, cli.rules(messages, tool), { mode: 0o600 });
    const content = cli.turns(messages).map(({ text, image }) =>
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
    const events = reader(!!tool);
    const { code } = await run(
      flags({ model, rulesFile, format: tool && cli.schema(tool) }),
      {
        cwd: folder,
        input:
          JSON.stringify({
            type: "user",
            message: { role: "user", content },
          }) + "\n",
        signal,
        line: events.line,
        start,
      },
    );
    return events.message(code);
  } finally {
    await rm(folder, { recursive: true, force: true, maxRetries: 5 }).catch(
      () => {},
    );
  }
}

// Every plan has these.
const models = async () => plans.claude.models.map(({ id }) => ({ id }));

class ClaudeCode extends cli.OfficialClient {
  static label = service;

  check(signal) {
    return check(signal, this.start);
  }
  reply(request) {
    return reply({ ...request, start: this.start });
  }
}
module.exports = { ClaudeCode, check, flags, models, reader, reply, run };
