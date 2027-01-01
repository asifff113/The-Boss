const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const path = require("node:path");
const {
  openTerminal,
  terminalCommand,
  wingetFolders,
} = require("../app/plan-terminal");

const skip = process.platform !== "win32" && "Windows only";

test("only fixed commands reach the terminal", { skip }, () => {
  assert.match(
    terminalCommand("claude").command,
    /^winget install --id Anthropic\.ClaudeCode --exact --source winget$/,
  );
  assert.match(
    terminalCommand("antigravity").command,
    /Google\.AntigravityCLI/,
  );
  // A folder can have any name. It never becomes part of the command.
  const folder = "C:\\Users\\A & B %PATH%\\bin";
  assert.deepEqual(terminalCommand("claude", folder + "\\claude.exe"), {
    cwd: folder,
    command: ".\\claude.exe auth login",
  });
  assert.equal(
    terminalCommand("antigravity", folder + "\\agy.exe").command,
    ".\\agy.exe login",
  );
  for (const args of [
    ["chatgpt"],
    ["__proto__"],
    ["claude", folder + "\\a & calc.exe"],
  ])
    assert.throws(() => terminalCommand(...args), /Unknown connection/);
});

test(
  "the terminal gets no keys, and a failure is reported",
  { skip },
  async () => {
    process.env.OPENAI_API_KEY = "synthetic";
    let seen;
    const start = (code) => (file, args, options) => {
      seen = { file, args, options };
      const child = new EventEmitter();
      setImmediate(() => child.emit("close", code));
      return child;
    };
    try {
      await openTerminal("claude", undefined, start(0));
    } finally {
      delete process.env.OPENAI_API_KEY;
    }
    assert.equal(seen.file, "cmd.exe");
    assert(!JSON.stringify(seen.options.env).includes("synthetic"));
    await assert.rejects(openTerminal("claude", undefined, start(1)), /open/);
  },
);

test(
  "a program from Windows Package Manager is found without a restart",
  { skip },
  () => {
    const [links, own] = wingetFolders("claude", { LOCALAPPDATA: "C:\\L" });
    assert.equal(links, path.join("C:\\L", "Microsoft", "WinGet", "Links"));
    assert.match(own, /Packages\\Anthropic\.ClaudeCode_/);
    assert.deepEqual(wingetFolders("claude", {}), []);
  },
);
