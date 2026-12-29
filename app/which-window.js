// One of several windows of the same app: “the second window of ChatGPT”, or
// the one with some words in its title. Titles are only read when somebody asks
// for one, on this computer, and are never kept or sent.
const listed = {
  chrome: "chrome.exe",
  edge: "msedge.exe",
  word: "winword.exe",
  excel: "excel.exe",
  vscode: "code.exe",
  teams: "ms-teams.exe",
  notepad: "notepad.exe",
  notes: "notepad.exe",
  textedit: "notepad.exe",
  spotify: "spotify.exe",
  slack: "slack.exe",
  discord: "discord.exe",
};
const numbers = [
  /^(?:1|1st|first|one)$/,
  /^(?:2|2nd|second|two)$/,
  /^(?:3|3rd|third|three)$/,
  /^(?:4|4th|fourth|four)$/,
  /^(?:5|5th|fifth|five)$/,
  /^(?:6|6th|sixth|six)$/,
  /^(?:7|7th|seventh|seven)$/,
  /^(?:8|8th|eighth|eight)$/,
  /^(?:9|9th|ninth|nine)$/,
];
function place(word) {
  if (/^(?:other|next)$/.test(word)) return "other";
  if (word === "last") return "last";
  const at = numbers.findIndex((number) => number.test(word));
  return at < 0 ? undefined : at + 1;
}
const order =
  "\\d(?:st|nd|rd|th)?|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|last|other|next";
const count = "\\d|one|two|three|four|five|six|seven|eight|nine";
const forms = [
  // “all the ChatGPT windows”, “both windows of Chrome”, “ChatGPT, all windows”
  /^(?<all>all|both|every)(?: of)?(?: the| my)?(?: open)? windows? (?:of|for|from|in) (?<app>.+)$/,
  /^(?<all>all|both|every)(?: of)?(?: the| my)? (?<app>.+?)(?:’s|'s)? windows?$/,
  /^(?<app>.+?),? (?<all>all) windows$/,
  // “the ChatGPT windows”
  /^(?:the |my )?(?<all>)(?<app>.+?)(?:’s|'s)? windows$/,
  // “the first window of the ChatGPT app”
  new RegExp(`^(?:the )?(?<at>${order}) window (?:of|for|from|in) (?<app>.+)$`),
  // “the second ChatGPT window”
  new RegExp(`^(?:the )?(?<at>${order}) (?<app>.+) window$`),
  // “ChatGPT, other window”, “ChatGPT window 2”
  new RegExp(`^(?<app>.+?),? (?<at>${order}) window$`),
  new RegExp(`^(?<app>.+?),? window (?:number )?(?<at>${count})$`),
  // “ChatGPT, window "budget"”, “the ChatGPT window about budget”
  /^(?<app>.+?),? window [“"](?<title>[^”"]{1,200})[”"]$/,
  /^(?<app>.+?) window (?:called|named|titled|about|with) (?<title>.{1,200})$/,
];
// The app and which of its windows, or nothing if the text isn't about one.
function whichWindow(text) {
  if (typeof text !== "string" || text.length > 400) return;
  const plain = text.trim().replace(/\s+/g, " ").toLowerCase();
  for (const form of forms) {
    const { all, app, at, title } = form.exec(plain)?.groups ?? {};
    if (!app) continue;
    if (all !== undefined)
      return { app: app.replace(/^(?:the|my) /, ""), pick: "all" };
    const pick = title ? { title: title.trim() } : place(at);
    if (pick) return { app: app.replace(/^(?:the|my) /, ""), pick };
  }
}
// How a step names it. Reading this again gives the same window.
const written = (app, pick) =>
  app +
  (pick.title
    ? `, window “${pick.title}”`
    : pick === "all"
      ? ", all windows"
      : typeof pick === "number"
        ? `, window ${pick}`
        : `, ${pick} window`);

// Windows doesn't tell in which order windows were opened. New ones get the
// next number, so a window keeps its place while others come to the front.
const numbered = new Map();
let highest = 0;
function note(windows, exists = () => true) {
  const known = new Set(windows.map(({ window }) => window));
  for (const window of numbered.keys())
    if (!known.has(window) && !exists(window)) numbered.delete(window);
  // The list starts with the window used last, so the oldest is at the end.
  for (const { window } of [...windows].reverse())
    if (!numbered.has(window)) numbered.set(window, ++highest);
}
const words = (text) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}+#]+/gu, " ")
    .trim();
// `windows` are those of one app, the one used last first.
function choose(windows, pick, { active, title = () => "" } = {}) {
  if (pick === "other")
    return windows.find(({ window }) => window !== active) ?? null;
  if (pick.title) {
    const wanted = words(pick.title);
    const found = windows.filter(({ window }) =>
      ` ${words(title(window))} `.includes(` ${wanted} `),
    );
    return (wanted && found[0]) || null;
  }
  const inOrder = [...windows].sort(
    (a, b) => numbered.get(a.window) - numbered.get(b.window),
  );
  return inOrder.at(pick === "last" ? -1 : pick - 1) ?? null;
}
// The window that was opened after this one, or before it. After the last one
// comes the first one again.
function beside(windows, active, step) {
  const inOrder = [...windows].sort(
    (a, b) => numbered.get(a.window) - numbered.get(b.window),
  );
  // While TB itself is in front, start from the window used last.
  const from = inOrder.findIndex(({ window }) =>
    windows.some((w) => w.window === active)
      ? window === active
      : window === windows[0].window,
  );
  return inOrder.at((from + step) % inOrder.length) ?? null;
}
module.exports = { beside, choose, listed, note, whichWindow, written };
