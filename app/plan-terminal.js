// Install the maker's own program for a plan, or sign in to it, in a terminal
// that the person can see. They answer its questions there. TB runs nothing else
// and never reads what the window says. Every command here is fixed.
const { spawn } = require("node:child_process");
const { homedir } = require("node:os");
const { basename, dirname, join } = require("node:path");
const { takeProviderEnvironment } = require("./providers");

const packages = {
  claude: "Anthropic.ClaudeCode",
  antigravity: "Google.AntigravityCLI",
};
// The Puku CLI isn't there. Its maker offers it through npm.
const installs = { puku: "npm install --global @puku/puku-cli" };
const signIns = {
  claude: "auth login",
  antigravity: "login",
  puku: "auth login",
};

// Windows Package Manager puts a link in one folder. Without the right to make
// links, the program stays in a folder of its own. A new PATH reaches TB only
// after it starts again, so look in both.
function wingetFolders(id, env = process.env) {
  if (process.platform !== "win32" || !env.LOCALAPPDATA) return [];
  const root = join(env.LOCALAPPDATA, "Microsoft", "WinGet");
  return [
    join(root, "Links"),
    join(
      root,
      "Packages",
      packages[id] + "_Microsoft.Winget.Source_8wekyb3d8bbwe",
    ),
  ];
}
// The program runs from its own folder, so no path has to be quoted.
function terminalCommand(id, program) {
  if (!Object.hasOwn(signIns, id)) throw Error("Unknown connection.");
  if (!program)
    return {
      cwd: homedir(),
      command:
        installs[id] ??
        `winget install --id ${packages[id]} --exact --source winget`,
    };
  const name = basename(program);
  if (!/^[a-z-]+\.(?:exe|cmd)$/i.test(name)) throw Error("Unknown connection.");
  return { cwd: dirname(program), command: `.\\${name} ${signIns[id]}` };
}
function openTerminal(id, program, start = spawn) {
  const { cwd, command } = terminalCommand(id, program);
  const env = { ...process.env };
  // Keys saved for TB are none of that program's business.
  takeProviderEnvironment(env);
  return new Promise((resolve, reject) => {
    const child = start(
      "cmd.exe",
      ["/d", "/s", "/c", `"start "TB" cmd.exe /d /k ${command}"`],
      {
        cwd,
        env,
        windowsHide: true,
        windowsVerbatimArguments: true,
        stdio: "ignore",
      },
    );
    child.once("error", reject);
    child.once("close", (code) =>
      code === 0 ? resolve() : reject(Error("The terminal didn’t open.")),
    );
  });
}
module.exports = { openTerminal, terminalCommand, wingetFolders };
