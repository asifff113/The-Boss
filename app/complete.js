const { navigation, spoken } = require("./commands");
const { startsRecording } = require("./recording");
const { numberCommand } = require("./controls/numbers");

// Are these words a whole built-in command, so TB can act after a short
// pause? This only decides how long to wait. It never runs anything.
// “Click” can go on with “the second tab”, and typed words or a pressed key
// may be only the start. Those wait, and so does anything for the AI.
function complete(text, shortcuts) {
  if (["show", "hide"].includes(numberCommand(text))) return true;
  if (shortcuts.keeps?.(text)?.sure) return true;
  const step = shortcuts.peek(text);
  // “… with my microphone” can still follow.
  if (startsRecording(step)) return / with(?:out)? microphone$/.test(step.text);
  if (["scroll", "open", "copy_region"].includes(step?.action)) return true;
  return (
    step?.action === "press" &&
    (navigation(step) || !/^press\b/.test(spoken(text)))
  );
}
module.exports = { complete };
