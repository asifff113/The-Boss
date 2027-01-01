// TB listens and answers in English. Speech is always read as English, because
// guessing the language takes a short request for the wrong one.
const instructions =
  "Requests are in English. Always reply in English, whatever language is on the screen. Use another language only in text you are asked to write or translate. Preserve literal text, names and UI labels. Keep tool names, parameters, app IDs and shortcut keys unchanged.";

function withoutTrailingPunctuation(text) {
  return text.replace(/[.。!！?？]+$/u, "");
}
const sentence = (text) =>
  withoutTrailingPunctuation(
    text.toLowerCase().replaceAll("’", "'").replace(/\s+/g, " ").trimEnd(),
  ).trim();
// Only the whole sentence counts.
const spokenStop = (text) =>
  ["stop", "stop listening"].includes(sentence(text));
// Never fuzzy-match a transcript or treat a fragment of a request as an action.
function quickCommand(text) {
  return {
    __proto__: null,
    "scroll up": { action: "scroll", dy: -600 },
    "scroll down": { action: "scroll", dy: 600 },
    "open calculator": { action: "open", text: "calculator" },
    "open browser": { action: "open", text: "browser" },
    "chrome kholo": { action: "open", text: "chrome" },
    "ক্রোম খোলো": { action: "open", text: "chrome" },
    "calculator kholo": { action: "open", text: "calculator" },
    "ক্যালকুলেটর খোলো": { action: "open", text: "calculator" },
    "browser kholo": { action: "open", text: "browser" },
    "ব্রাউজার খোলো": { action: "open", text: "browser" },
    "notes kholo": { action: "open", text: "notes" },
    "notepad kholo": { action: "open", text: "notes" },
    "niche scroll koro": { action: "scroll", dy: 600 },
    "নিচে স্ক্রোল করো": { action: "scroll", dy: 600 },
    "upore scroll koro": { action: "scroll", dy: -600 },
    "উপরে স্ক্রোল করো": { action: "scroll", dy: -600 },
    "notun tab kholo": { action: "press", text: "primary+t" },
    "tab bondho koro": { action: "press", text: "primary+w" },
    "porer tab e jao": { action: "press", text: "ctrl+tab" },
    "ager tab e jao": { action: "press", text: "ctrl+shift+tab" },
  }[sentence(text)];
}
module.exports = {
  instructions,
  withoutTrailingPunctuation,
  spokenStop,
  quickCommand,
};
