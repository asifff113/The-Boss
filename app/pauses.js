// Why TB paused or failed, for finding a problem on somebody's own computer. It keeps the
// last steps in memory and writes them down only when a request ends that way. Never a
// name, a text, a picture or an address, only kinds, numbers and yes or no.
const { readFileSync, writeFileSync } = require("node:fs");

const most = 200,
  kept = 5;
let file,
  compare,
  version = "",
  steps = [],
  unlike = null;

// A word such as "menuitem" or "chrome.exe", never a sentence.
const plain = (value) =>
  value == null || typeof value === "boolean"
    ? value
    : typeof value === "number"
      ? Math.round(value * 10) / 10
      : Array.isArray(value)
        ? value.slice(0, 12).map(plain)
        : typeof value === "string" && /^[\w.:-]{1,40}$/.test(value)
          ? value
          : "other";
function note(what, data = {}) {
  if (!file) return;
  // A picture from before this step has nothing to do with it.
  if (what === "step") unlike = null;
  const entry = { at: Math.round(performance.now()), what };
  for (const [key, value] of Object.entries(data)) entry[key] = plain(value);
  steps.push(entry);
  if (steps.length > most) steps.shift();
}
// The two pictures stay in memory until the next ones. Only the size and the
// place of what differs is ever written.
const picture = (...args) => {
  if (file) unlike = args;
};
// Which checks ended the step, such as "Guard.recheck guard.js:1487".
const places = (error) =>
  [
    ...(error.stack ?? "").matchAll(
      /at (?:async )?([\w.$<>]+) \(.*?([\w-]+\.js:\d+)/g,
    ),
  ]
    .slice(0, 5)
    .map(([, name, line]) => name + ":" + line);
function stopped(error, { again = false, looks } = {}) {
  if (!file) return;
  note(again ? "again" : "paused", { places: places(error), looks });
  if (unlike && compare)
    try {
      note("picture", compare(...unlike) ?? {});
    } catch {
      // It's only for finding a problem.
    }
  unlike = null;
  if (!again) save();
}
// What the person sees can also come from elsewhere, such as an AI that calls
// it done although its last step was never sent.
function shown(data) {
  if (!file || !steps.length) return;
  note("shown", { ...data, places: places(Error()).slice(1) });
  save();
}
// A request that failed for another reason, such as an AI's plan that can't run.
function failed(data) {
  if (!file) return;
  note("failed", data);
  save();
}
function save() {
  const pause = { version, when: new Date().toISOString(), steps };
  steps = [];
  let earlier = [];
  try {
    earlier = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    // The first one, or a damaged file.
  }
  if (!Array.isArray(earlier)) earlier = [];
  try {
    const all = [...earlier, pause].slice(-kept);
    writeFileSync(file, JSON.stringify(all, null, 1), { mode: 0o600 });
  } catch {
    // A full disk must not get in the way of the request.
  }
}
function open(options) {
  ({ file, compare, version = "" } = options);
  steps = [];
  unlike = null;
}
module.exports = { open, note, picture, stopped, shown, failed };
