// One tab of a browser: “the second Grok tab in Brave”. With many tabs open, only
// their icons are visible, so an AI would have to guess where to click. Windows
// knows their names and their order.
const browsers = {
  brave: ["brave.exe"],
  chrome: ["chrome.exe"],
  edge: ["msedge.exe"],
  firefox: ["firefox.exe"],
  opera: ["opera.exe"],
  vivaldi: ["vivaldi.exe"],
};
// Whichever was used last.
browsers.browser = Object.values(browsers).flat();
const names = {
  "google chrome": "chrome",
  "microsoft edge": "edge",
  "mozilla firefox": "firefox",
  web: "browser",
  internet: "browser",
};
const known = [...Object.keys(browsers), ...Object.keys(names)].join("|");
const browser = `(?:(?:the|my) )?(?<app>${known})(?:(?: web)? browser)?(?: app| window)?`;
const ordinals = [
  "first|1st|one",
  "second|2nd|two",
  "third|3rd|three",
  "fourth|4th|four",
  "fifth|5th|five",
  "sixth|6th|six",
  "seventh|7th|seven",
  "eighth|8th|eight",
  "ninth|9th|nine",
  "tenth|10th|ten",
];
const order = `\\d{1,2}(?:st|nd|rd|th)?|last|other|${ordinals.join("|")}`;
function place(word) {
  if (!word || word === "last" || word === "other") return word || undefined;
  const at = ordinals.findIndex((all) => all.split("|").includes(word));
  return at < 0 ? parseInt(word, 10) || undefined : at + 1;
}
const about = "of|for|from|with|about|called|named|titled";
const forms = [
  // How TB writes it: “brave, tab 2 "grok"”
  new RegExp(`^tab(?: (?:number )?(?<at>${order}))? [“"](?<title>[^”"]+)[”"]$`),
  new RegExp(`^(?:the )?tab (?:number )?(?<at>${order})$`),
  new RegExp(`^(?:the )?(?<at>${order}) tab$`),
  // “the second tab of Grok”, “the second tab with Grok in it”
  new RegExp(`^(?:the )?(?<at>${order}) tab (?:${about}) (?<title>.+)$`),
  // “the second Grok tab”, “Grok, second tab”, “the Grok tab number 2”
  new RegExp(`^(?:the |my )?(?<at>${order}) (?<title>.+) tab$`),
  new RegExp(`^(?:the |my )?(?<title>.+?),? (?<at>${order}) tab$`),
  new RegExp(`^(?:the |my )?(?<title>.+) tab (?:number )?(?<at>${order})$`),
  new RegExp(`^(?:the )?tab (?:${about}) (?<title>.+)$`),
  /^(?:the |my )?(?<title>.+) tab$/,
];
// These are about something else than going to a tab that's open.
const others =
  /^(?:(?:a|an|another|new|next|previous|current|this|that|same|right|left|private|incognito|closed|all|every|each|both)\b.*|)$/;
const clean = (title) =>
  title
    .replace(/^[“"]|[”"]$/g, "")
    .replace(/^(?:the|my|open) /, "")
    .replace(/ in it$/, "")
    .replace(/\.(?:com|org|net|ai|io|co)\b/g, "")
    .trim();
// The browser, the words in the tab's title and which of those tabs. `named` says
// whether the text names the browser.
function whichTab(text) {
  if (typeof text !== "string" || text.length > 300) return;
  let rest = text
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase()
    .replace(/[.!?]+$/, "");
  if (!/\btabs?\b/.test(rest)) return;
  let app;
  const after = new RegExp(
    `^(?<rest>.+?),? (?:in|on|of|from|inside)(?: the| my)? ${browser}$`,
  ).exec(rest);
  const before = new RegExp(
    `^${browser}(?:’s|'s)?(?:,| and| then)*(?: (?:go|switch) to| open| select| click(?: on)?)? (?<rest>(?:.*\\b)?tabs?\\b.*)$`,
  ).exec(rest);
  const found = after ?? before;
  if (found) {
    app = names[found.groups.app] ?? found.groups.app;
    ({ rest } = found.groups);
  }
  const named = !!app;
  app ??= "browser";
  if (/^(?:the |my )?(?:all(?: the| my)? tabs|tabs)$/.test(rest))
    return named ? { app, named, all: true } : undefined;
  for (const form of forms) {
    const { at, title } = form.exec(rest)?.groups ?? {};
    if (at === undefined && title === undefined) continue;
    const words = title === undefined ? undefined : clean(title);
    if (words !== undefined && others.test(words)) return;
    return {
      app,
      named,
      ...(place(at) && { at: place(at) }),
      ...(words && { title: words }),
    };
  }
}
// How a step names it. Reading this again gives the same tab.
const written = ({ app, at, title, all }) =>
  all
    ? app + ", all tabs"
    : `${app}, tab${at ? " " + at : ""}${title ? ` “${title}”` : ""}`;

// Browsers add things that aren't part of the title.
const extras =
  / - (?:(?:high )?memory usage - .*|(?:audio|video) (?:playing|muted).*|inactive tab.*|part of (?:unnamed )?group.*|camera or microphone.*|(?:un)?pinned)$/i;
function label(name) {
  let text = name.replace(/\s+/g, " ").trim();
  while (extras.test(text)) text = text.replace(extras, "");
  return text;
}
const words = (text) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}+#]+/gu, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
// One letter more, less or different, as in “Grock” for Grok. Another number is
// always something else.
function similar(a, b) {
  if (a === b) return true;
  if (/\p{N}/u.test(a + b)) return false;
  if (Math.min(a.length, b.length) < 4 || Math.abs(a.length - b.length) > 1)
    return false;
  let i = 0;
  while (a[i] === b[i]) i++;
  const [x, y] = [a.slice(i), b.slice(i)];
  return x.slice(1) === y.slice(1) || x.slice(1) === y || x === y.slice(1);
}
// The tabs with these words in their titles. Without one that has them all, a
// spoken word may be spelled a little differently.
function matching(tabs, title) {
  const wanted = words(title);
  const joined = wanted.join("");
  const ways = [
    (has) => wanted.every((word) => has.includes(word)),
    (has) => joined.length > 4 && has.join("").includes(joined),
    (has) => wanted.every((word) => has.some((other) => similar(word, other))),
  ];
  if (!joined) return [];
  for (const way of ways) {
    const found = tabs.filter(({ name }) => way(words(label(name))));
    if (found.length) return found;
  }
  return [];
}
// `windows` has the tabs of each window, the one used last first. A number alone
// counts in that one. With a title, it counts the tabs that match.
function findTab(windows, { at, title }) {
  const all = title
    ? matching(windows.flat(), title)
    : (windows.find((tabs) => tabs.length) ?? []);
  let tab;
  if (at === "last") tab = all.at(-1);
  else if (at === "other") tab = all.find(({ selected }) => !selected);
  else if (at) tab = all[at - 1];
  // Stay if it's in front already.
  else tab = windows[0]?.find((one) => one.selected && all.includes(one));
  if (!at) tab ??= all[0];
  return { tab, matches: all };
}
module.exports = { browsers, findTab, label, whichTab, written };
