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
  }[sentence(text)];
}
module.exports = {
  instructions,
  withoutTrailingPunctuation,
  spokenStop,
  quickCommand,
};
