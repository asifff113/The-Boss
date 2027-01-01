// “Press Run whenever it asks” in a code editor or a terminal. The first Run
// always asks. After “Allow for this task”, TB reads each further command on
// this computer, and asks again if it could do damage or can't be read.
const { browsers, terminals } = require("./cost");

// Code editors with an AI of their own, next to the ones in `terminals`.
const editors = /puku|antigravity|kiro|trae|devin|positron/i;
const runsCommands = (app) =>
  !!app?.id && (terminals.test(app.id) || editors.test(app.id));

// “Allow for this task” on a message in a web browser covers more of them in the
// same window, such as the next prompt for an AI chat. A message to people always
// asks, and so does a button that says something else, such as “Publish”.
const people =
  /mail|outlook|inbox|messag|messenger|whats ?app|telegram|signal|slack|discord|teams|linkedin|facebook|instagram|twitter|tweet|\/ x\b|reddit|threads|tiktok|bluesky|mastodon|skype|zoom|meet|calendar|bank|pay|checkout|github|forms?\b/i;
const sendsMore = (app, item, title) =>
  !!title &&
  browsers.test(app?.id ?? "") &&
  !people.test(title) &&
  (!item?.name || /^(?:send|submit)\b/i.test(item.name));

// Better one question too many. This list can't be complete, so it's only for
// a task in which the person has already allowed a command.
const risky = RegExp(
  [
    // Deletes or overwrites.
    /\b(?:rm|rmdir|rd|del|erase|unlink|shred|srm|mkfs\S*|fdisk|diskpart|dd|truncate|drop|purge|prune|wipe|destroy|delete|remove|uninstall|overwrite)\b/,
    /\bformat\s+[a-z]:|\bgit\s+(?:clean|reset|checkout|restore|rebase|stash|filter\S*)\b|--(?:force|hard|delete|no-verify|yes)\b|\s-(?:rf?|fr?|y)\b/,
    // Sends, publishes or signs in.
    /\b(?:push|publish|deploy|release|upload|login|logout|ssh|scp|sftp|rsync|ftp|telnet|netcat|nc|mail|send\w*)\b/,
    // Installs, or runs something from the internet or hidden in the text.
    /\b(?:npm|pnpm|yarn|bun|pip3?|uv|poetry|cargo|go|gem|composer|dotnet|conda|brew|apt(?:-get)?|choco|winget|scoop)\s+(?:\S+\s+)?(?:i|ci|in|add|get|update)\b/,
    /\b(?:install|upgrade|npx|pipx|uvx|bunx|dlx|curl|wget|iwr|irm|iex|eval|exec|base64|encodedcommand|certutil|bitsadmin|mshta|rundll32|regsvr32)\b/,
    /\bhttps?:|\|\s*(?:ba|z|fi|da)?sh\b|\|\s*(?:python|node|powershell|pwsh|cmd)/,
    // Changes the computer, its rights or its settings.
    /\b(?:sudo|su|doas|runas|chmod|chown|icacls|takeown|attrib|reg|regedit|bcdedit|netsh|sc|schtasks|crontab|setx|shutdown|reboot|restart|kill|pkill|killall|taskkill|systemctl|service|wsl|docker|kubectl|terraform|passwd|useradd)\b/,
    /\b(?:remove|clear|set|new|stop|start|invoke|move|rename|register|unregister|disable|enable|format|out|add|send|copy)-[a-z]+/,
    // Secrets.
    /\b(?:password|passwd|secret|token|api[_ -]?key|credential\w*|id_rsa)\b|\.env\b/,
    // A command that isn't shown to its end.
    /…|\.{3}/,
  ]
    .map(({ source }) => source)
    .join("|"),
  "i",
);

// The part of the screen that belongs to a Run button: what's beside it and
// above it, and a little below. In thousandths, like a step, and no larger than a close-up can be.
function commandBox({ x, y }) {
  const left = Math.max(0, Math.round(x - 300)),
    top = Math.max(0, Math.round(y - 230));
  return {
    x: left,
    y: top,
    w: Math.min(1000, Math.round(x + 200)) - left,
    h: Math.min(1000, Math.round(y + 70)) - top,
  };
}
// The words in that part, or null if too much of it can't be read for sure.
function clearText(result) {
  const words = (result?.words ?? []).filter(({ text }) =>
    /[\p{L}\p{N}]/u.test(text),
  );
  const sure = words.filter(({ confidence }) => confidence >= 0.6);
  if (sure.length < 3 || sure.length < words.length * 0.7) return null;
  return result.words.map(({ text }) => text).join(" ");
}
const mayRepeat = (text) => typeof text === "string" && !risky.test(text);

async function readCommand(image, signal, read = readSharp) {
  return clearText(image && (await read(image, signal)));
}
// Small text reads far better at twice its size.
function readSharp(image, signal) {
  const { nativeImage } = require("electron");
  const { readWords } = require("../pointing");
  let picture = nativeImage.createFromDataURL(image);
  const { width, height } = picture.getSize();
  const scale = Math.min(2, Math.sqrt(3_900_000 / (width * height || 1)));
  if (scale > 1)
    picture = picture.resize({
      width: Math.floor(width * scale),
      quality: "best",
    });
  return readWords(picture.toDataURL(), signal, { plain: true, timeout: 4000 });
}
module.exports = {
  runsCommands,
  sendsMore,
  commandBox,
  clearText,
  mayRepeat,
  readCommand,
};
