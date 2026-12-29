// The apps in the Windows Start menu, so “open Claude” works for any of them,
// also while the taskbar is hidden. The list stays on this computer. Only an
// exact entry from it can be started, never a path or a command.
const { execFile, spawn } = require("node:child_process");
const { once } = require("node:events");
const { win32: path } = require("node:path");
const {
  beside,
  choose,
  listed,
  whichWindow,
  written,
} = require("./which-window");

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
    .replace(/(?: (?:desktop|app|application|browser))+$/, "");

// Windows of these are never brought forward by name either.
const barredFile =
  /terminal|powershell|^(?:cmd|pwsh|conhost|openconsole|wsl|bash|mintty|putty|regedit|mmc|explorer|applicationframehost|shellexperiencehost|searchhost|textinputhost)\.exe$|setup|install/i;

let listWindows = () => require("./open-windows").list();
// What tells one window of an app from another.
let about = {
  active: () => require("./open-windows").active(),
  title: (window) => require("./open-windows").title(window),
};
let apps = [],
  loading,
  loadedAt = -Infinity;
function keep(list, windows, facts) {
  if (windows) listWindows = windows;
  if (facts) about = facts;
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
    apps.find(({ key }) => short(key) === name) ??
    // Speech can come back as “chat GPT”.
    apps.find(({ key }) => joined(key) === joined(name));
  if (found || exact) return found;
  // “Puku” is Puku Editor, as long as nothing else starts that way.
  const starts = apps.filter(({ key }) => key.startsWith(name + " "));
  return new Set(starts.map(({ key }) => key)).size === 1
    ? starts[0]
    : undefined;
}
const joined = (key) => key.replace(/ /g, "");
const program = (file) => words(file.replace(/\.exe$/i, ""));
// Its window that was used last. Only the names of the program files are
// compared, so a page or a file with the same name can't be taken for the app.
function windowsOf(app) {
  if (!apps.length) return [];
  const own = /\.exe$/i.test(app.id) && path.basename(app.id).toLowerCase();
  return listWindows().filter(
    ({ file }) =>
      !barredFile.test(file) &&
      (own
        ? file.toLowerCase() === own
        : app.id
          ? inList(program(file)) === app
          : program(file) === app.key),
  );
}
const windowOf = (app) => windowsOf(app)[0];
// “ChatGPT, window 2”: which app that is and how a step writes it down.
// `appName` gives the built-in name of an app that has one.
function findAppWindow(text, { exact = false, appName = (name) => name } = {}) {
  const { app: name, pick } = whichWindow(text) ?? {};
  if (!name) return;
  const known = appName(short(name));
  if (Object.hasOwn(listed, known))
    return { app: known, pick, text: written(known, pick) };
  const app = findStartApp(name, { exact });
  return app && { app: app.name, pick, text: written(app.name, pick) };
}
// Goes to that window. It never opens a new one instead.
async function openAppWindow(
  text,
  { bring = (window) => require("./open-windows").bring(window) } = {},
) {
  const { app, pick } = findAppWindow(text, { exact: true }) ?? {};
  if (!app) throw Error("Unsupported app");
  if (pick === "all") throw Error("Unsupported app");
  const open = Object.hasOwn(listed, app)
    ? listWindows().filter(({ file }) => file.toLowerCase() === listed[app])
    : windowsOf(findStartApp(app, { exact: true }));
  const name = app.replace(/^\w/, (c) => c.toUpperCase());
  if (!open.length) throw Error(name + " isn’t open.");
  const found = choose(open, pick, {
    active: about.active(),
    title: about.title,
  });
  if (!found)
    throw Error(
      pick.title
        ? `No open ${name} window has “${pick.title}” in its title.`
        : open.length === 1
          ? name + " has only one window open."
          : `${name} has only ${open.length} windows open.`,
    );
  if (!(await bring(found.window)))
    throw Error("Could not switch to that " + name + " window.");
  return found.file;
}
// These have a longer name in the Start menu and the taskbar than people say.
const fullNames = {
  chrome: "Google Chrome",
  edge: "Microsoft Edge",
  vscode: "Visual Studio Code",
  teams: "Microsoft Teams",
  notes: "Notepad",
  textedit: "Notepad",
};
// Which icon shows all windows of an app. Nothing if the text isn't about that.
function windowsIcon(text) {
  const { app, pick } = findAppWindow(text, { exact: true }) ?? {};
  if (pick !== "all") return;
  const name = fullNames[app] ?? app.replace(/^\w/, (c) => c.toUpperCase());
  const { id = "" } = findStartApp(name, { exact: true }) ?? {};
  return { id, name };
}
// Goes to the window after or before the one in front.
async function openNextWindow(
  step,
  { bring = (window) => require("./open-windows").bring(window) } = {},
) {
  const open = listWindows().filter(({ file }) => !/^tb\.exe$/i.test(file));
  if (open.length < 2) throw Error("No other window is open.");
  const found = beside(open, about.active(), step);
  if (!(await bring(found.window)))
    throw Error("Could not switch to the next window.");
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

const names = () => apps.map(({ name }) => name);
module.exports = {
  names,
  findAppWindow,
  openAppWindow,
  openNextWindow,
  windowsIcon,
  findStartApp,
  keep,
  load,
  openStartApp,
  openWindow,
  refresh,
};
