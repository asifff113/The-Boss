// “Start screen recording” means the recorder that comes with Windows, the
// Snipping Tool. TB marks the whole screen and presses its own buttons, so the
// video is saved where Windows always saves it.
const start = "screen recording";
const withMic = start + " with microphone";
const withoutMic = start + " without microphone";
const stop = "stop " + start;
const names = [start, withMic, withoutMic, stop];

const mic = "(?:(?:the|my|a|any) )?(?:microphone|mic|mike)";
const off = new RegExp(
  `,? ?(?:(?:and|but) )?(?:without(?: using)?|with no|no|(?:don'?t|do not) use|not using|mute|turn off) ${mic}$|,? ?(?:and |but )?with ${mic} (?:off|muted)$`,
);
const on = new RegExp(
  `,? ?(?:and )?(?:with(?: using)?|using|use|unmute|turn on) ${mic}(?: on)?$`,
);
// What people say around it.
const lead =
  /^(?:(?:ok(?:ay)?|and|also|now|so|then|please|just|(?:in the )?mean ?(?:while|time)|(?:can|could) you|i (?:want|need) you to),? )+/;
const tail =
  /,? (?:and|then|and then) (?:continue|carry on|keep going|go on|resume|go back)(?: (?:with|to|doing))?(?: (?:it|that|this|what you were doing|(?:(?:the|your|its|my) )?(?:(?:previous|last|other|same) )?(?:tasks?|work|steps?|job|scrolling)))?$/;
const begins = [
  /^(?:(?:start|begin|open|launch|do|run|turn on|make|take)(?: up)? )?(?:(?:a|the|my|new|default|windows(?:'s?)?) )*screen[- ]?(?:recording|recorder|record)$/,
  /^(?:start|begin) (?:(?:a|the|my) )?record(?:ing)?(?: (?:(?:the|my|this|whole|entire) )*(?:screen|desktop))?$/,
  /^record (?:(?:the|my|this|whole|entire) )*(?:screen|desktop)$/,
  /^record \d+(?: seconds?)?$/,
];
const ends =
  /^(?:stop|end|finish|turn off|close) (?:(?:a|the|my|this|windows(?:'s?)?) )*(?:screen[- ]?)?(?:recording|recorder|record)(?: (?:the|my|this) (?:screen|desktop))?$/;

// Whether TB started one that should still be running.
let running = false;
const active = () => running;

// The name of what these words ask for, or nothing.
function recordingCommand(words) {
  let text = words
    .toLowerCase()
    .replaceAll("’", "'")
    .replace(/[.!?]+$/, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(lead, "")
    .replace(tail, "")
    .trim();
  if (names.includes(text)) return text;
  if (ends.test(text)) return stop;
  const muted = off.test(text);
  const heard = !muted && on.test(text);
  const wanted = muted ? withoutMic : heard ? withMic : start;
  if (muted || heard) {
    const rest = (" " + text).replace(muted ? off : on, "").trim();
    // “Use the microphone” is only about a recording while there is one.
    if (!rest) return running ? wanted : undefined;
    text = rest;
  }
  if (begins.some((form) => form.test(text))) return wanted;
}

const messages = {
  started: "Recording the screen",
  withMic: "Recording the screen with your microphone",
  withoutMic: "Recording the screen without your microphone",
  already: "The screen is being recorded already.",
  stopped: "Recording saved in Videos, Screen Recordings",
  none: "The screen isn’t being recorded.",
  failed:
    "Windows’ screen recorder didn’t start. Try it once with Windows+Shift+R.",
  blocked:
    "Nothing was recorded, because Windows doesn’t let the Snipping Tool use your microphone. Turn it on in Windows Settings → Privacy & security → Microphone, then ask again.",
  unsure:
    "Nothing was recorded, because TB couldn’t tell if the microphone is on. Start it once with Windows+Shift+R.",
  fixed:
    "The microphone can’t be changed during a recording. Stop the recording, then start it again with or without the microphone.",
  stuck: "TB couldn’t stop the recording. Press Stop at the top of the screen.",
};
// Only the button's name says it. The name is in the language of Windows.
const micState = (name) =>
  /\bunmuted\b/i.test(name ?? "")
    ? true
    : /\bmuted\b/i.test(name ?? "")
      ? false
      : undefined;

// `ask` reads the recorder, or presses one of its buttons: "look", "start",
// "stop", "mic" or "cancel". It answers { state, mic, open } or null.
// `state` is "none", "choosing", "ready" or "recording".
// Returns the message, and whether it worked.
async function record(name, { ask, press, drag, signal, wait }) {
  const say = (key, ok) => ({ text: messages[key], ok: !!ok });
  const until = async (states, tries = 25) => {
    for (let i = 0; i < tries; i++) {
      const now = await ask("look");
      signal.throwIfAborted();
      if (states.includes(now?.state)) return now;
      await wait(200);
      signal.throwIfAborted();
    }
  };
  const now = await ask("look");
  signal.throwIfAborted();
  const recording = now?.state === "recording";
  running = recording;
  if (name === stop) {
    if (!recording) return say("none");
    await ask("stop");
    if (!(await until(["none"]))) return say("stuck");
    running = false;
    return say("stopped", true);
  }
  const wanted = name === withMic ? true : name === withoutMic ? false : null;
  // Presses the switch if it's the other way round.
  const setMic = async (seen) => {
    if (wanted === null || micState(seen.mic) === wanted) return;
    // Without access, it's off anyway.
    if (!seen.open) return recording ? "fixed" : wanted ? "blocked" : undefined;
    if (micState(seen.mic) === undefined) return "unsure";
    await ask("mic");
    for (let i = 0; i < 8; i++) {
      await wait(150);
      signal.throwIfAborted();
      if (micState((await ask("look"))?.mic) === wanted) return;
    }
    return wanted ? "blocked" : "unsure";
  };
  const started = () =>
    say(wanted === null ? "started" : wanted ? "withMic" : "withoutMic", true);
  if (recording) {
    if (wanted === null) return say("already", true);
    const problem = await setMic(now);
    return problem ? say(problem) : started();
  }
  let open = false;
  try {
    if (now?.state !== "ready") {
      open = true;
      if (now?.state !== "choosing") {
        await press();
        if (!(await until(["choosing", "ready"]))) return say("failed");
      }
      // It takes a moment before it notices the mouse.
      await wait(300);
      signal.throwIfAborted();
      await drag();
    }
    open = true;
    const ready = await until(["ready"], 15);
    if (!ready) return say("failed");
    const problem = await setMic(ready);
    if (problem) return say(problem);
    await ask("start");
    if (!(await until(["recording"]))) return say("failed");
    open = false;
    running = true;
    return started();
  } finally {
    // Never leave its dark screen open.
    if (open) await ask("cancel").catch(() => {});
  }
}
const startsRecording = (step) =>
  step?.action === "open" && names.includes(step.text) && step.text !== stop;
module.exports = {
  active,
  messages,
  names,
  record,
  recordingCommand,
  startsRecording,
  stop,
};
