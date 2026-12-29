// The apps in the Windows Start menu, so “open Claude” works for any of them,
// also while the taskbar is hidden. The list stays on this computer. Only an
// exact entry from it can be started, never a path or a command.
const { execFile, spawn } = require("node:child_process");
const { once } = require("node:events");
const { win32: path } = require("node:path");

// These run commands, change Windows itself or remove programs.
const barred =
  /\b(?:un)?install|\buninst|\bunins\d|\bprompt\b|powershell|\bterminal\b|\b(?:cmd|bash|wsl|zsh)\b|regedit|\bregistry\b|rundialog|^run$/i;
// Web pages, manuals, scripts and management consoles aren't apps.
const document =
  /^[a-z]+:\/\/|\.(?:url|html?|chm|hlp|txt|rtf|pdf|docx?|msc|cpl|bat|cmd|ps1|vbs|js|reg|lnk)$/i;
const usable = ({ Name: name, AppID: id } = {}) =>
  typeof name === "string" &&
  !!name.trim() &&
  typeof id === "string" &&
  // Explorer reads a comma as the end of its argument.
  /^[^",\p{Cc}]{1,400}$/u.test(id) &&
  !document.test(id) &&
  !barred.test(name) &&
  !barred.test(id);

const words = (text) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}+#]+/gu, " ")
    .trim();
// People say “the Claude desktop app” for an app that's called Claude.
const short = (name) =>
  name
    .replace(/^(?:the|my) /, "")
    .replace(/(?: (?:desktop|app|application))+$/, "");

// Windows of these are never brought forward by name either.
const barredFile =
  /terminal|powershell|^(?:cmd|pwsh|conhost|openconsole|wsl|bash|mintty|putty|regedit|mmc|explorer|applicationframehost|shellexperiencehost|searchhost|textinputhost)\.exe$|setup|install/i;

let listWindows = () => require("./open-windows").list();
let apps = [],
  loading,
  loadedAt = -Infinity;
function keep(list, windows) {
  if (windows) listWindows = windows;
  apps = (Array.isArray(list) ? list : [list])
    .filter(usable)
    .map(({ Name, AppID }) => ({
      name: Name.trim(),
      id: AppID,
      key: words(Name),
    }));
}
const command =
  "[Console]::OutputEncoding=[Text.Encoding]::UTF8;Get-StartApps|Select-Object Name,AppID|ConvertTo-Json -Compress";
function load(run = execFile, env = process.env) {
  loading ??= new Promise((resolve) => {
    run(
      path.join(
        env.SystemRoot || "C:\\Windows",
        "System32\\WindowsPowerShell\\v1.0\\powershell.exe",
      ),
      ["-NoProfile", "-NonInteractive", "-Command", command],
      { windowsHide: true, timeout: 20000, maxBuffer: 4 * 1024 * 1024 },
      (error, output) => {
        try {
          if (!error) keep(JSON.parse(output));
        } catch {
          // Without a list, only the built-in names work, as before.
        }
        loadedAt = performance.now();
        loading = null;
        resolve();
      },
    );
  });
  return loading;
}
// The one app somebody means, or nothing if that isn't certain.
function inList(text, exact) {
  if (typeof text !== "string" || /[\\/:"]/.test(text)) return;
  const whole = words(text);
  const name = short(whole);
  if (!name) return;
  const found =
    apps.find(({ key }) => key === whole) ??
    apps.find(({ key }) => short(key) === name);
  if (found || exact) return found;
  // “Puku” is Puku Editor, as long as nothing else starts that way.
  const starts = apps.filter(({ key }) => key.startsWith(name + " "));
  return new Set(starts.map(({ key }) => key)).size === 1
    ? starts[0]
    : undefined;
}
const program = (file) => words(file.replace(/\.exe$/i, ""));
// Its window that was used last. Only the names of the program files are
// compared, so a page or a file with the same name can't be taken for the app.
function windowOf(app) {
  if (!apps.length) return;
  const own = /\.exe$/i.test(app.id) && path.basename(app.id).toLowerCase();
  return listWindows().find(
    ({ file }) =>
      !barredFile.test(file) &&
      (own
        ? file.toLowerCase() === own
        : app.id
          ? inList(program(file)) === app
          : program(file) === app.key),
  );
}
// Some apps aren't in the Start menu, but they can be open.
function findStartApp(text, { exact = false } = {}) {
  const app = inList(text, exact);
  if (app || !apps.length || typeof text !== "string" || /[\\/:"]/.test(text))
    return app;
  const name = short(words(text));
  const open =
    name &&
    listWindows().find(
      ({ file }) => !barredFile.test(file) && program(file) === name,
    );
  return open
    ? { name: open.file.replace(/\.exe$/i, ""), id: "", key: name }
    : undefined;
}
const openWindow = (name) => {
  const app = findStartApp(name, { exact: true });
  return app && windowOf(app);
};
// Somebody may have installed it since the last look.
function refresh() {
  if (apps.length && performance.now() - loadedAt > 60000) load();
}
// Goes to its open window, or starts it if there is none. Returns the name of
// the program file if that's known.
async function openStartApp(
  name,
  {
    env = process.env,
    run = spawn,
    bring = (window) => require("./open-windows").bring(window),
  } = {},
) {
  const app = findStartApp(name, { exact: true });
  if (!app) throw Error("Unsupported app");
  const open = windowOf(app);
  if (open && (await bring(open.window))) return open.file;
  if (!app.id) throw Error("Could not open " + app.name + ".");
  try {
    const child = run(
      path.join(env.SystemRoot || "C:\\Windows", "explorer.exe"),
      ["shell:AppsFolder\\" + app.id],
      { detached: true, stdio: "ignore", shell: false },
    );
    await once(child, "spawn");
    child.unref();
  } catch {
    throw Error("Could not open " + app.name + ".");
  }
  return /\.exe$/i.test(app.id) ? path.basename(app.id) : undefined;
}

module.exports = {
  findStartApp,
  keep,
  load,
  openStartApp,
  openWindow,
  refresh,
};
