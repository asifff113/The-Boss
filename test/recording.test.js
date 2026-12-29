const test = require("node:test");
const assert = require("node:assert/strict");
const {
  messages,
  names,
  record,
  recordingCommand,
  startsRecording,
} = require("../app/recording");
const { needsReview } = require("../app/controls/guard");
const { question } = require("../app/controls/question");
const { cost } = require("../app/controls/cost");
const { complete } = require("../app/complete");
const [start, withMic, withoutMic, stop] = names;

test("words for the recorder of Windows", () => {
  for (const [name, list] of [
    [
      start,
      [
        "start screen recording",
        "Start the screen recording.",
        "record my screen",
        "record 3",
        "In the meantime, start screen recording and continue your previous task",
      ],
    ],
    [
      withMic,
      [
        "screen recording with microphone",
        "start recording the screen and use my mic",
      ],
    ],
    [
      withoutMic,
      [
        "screen recording without microphone",
        "start screen recording and don’t use the microphone",
      ],
    ],
    [stop, ["stop the screen recording", "Stop recording and carry on"]],
    [
      undefined,
      [
        "stop",
        "play the recording",
        "open the screen recordings folder",
        "start a recording of the meeting in Teams",
        "use the microphone",
      ],
    ],
  ])
    for (const text of list) assert.equal(recordingCommand(text), name, text);
});

test("“start screen recording” waits for “with my microphone”", () => {
  const step = (text) => ({ peek: () => ({ action: "open", text }) });
  assert(!complete("start screen recording", step(start)));
  assert(complete("screen recording with microphone", step(withMic)));
  assert(complete("stop recording", step(stop)));
});

test("an AI that starts it is reviewed like any recording", () => {
  const step = { action: "open", text: withMic, effect: "none" };
  assert(startsRecording(step) && needsReview(step));
  assert.equal(cost(step, {}), "record");
  assert(!needsReview({ action: "open", text: stop }));
  assert.equal(typeof question, "function");
});

// The Snipping Tool as TB sees it.
function recorder({ state = "none", mic = false, access = true, dead } = {}) {
  const seen = { state, mic, log: [] };
  const signal = new AbortController().signal;
  const run = (name) =>
    record(name, {
      signal,
      wait: async () => {},
      press: async () => {
        seen.log.push("shortcut");
        if (!dead) seen.state = "choosing";
      },
      drag: async () => {
        seen.log.push("drag");
        seen.state = "ready";
      },
      ask: async (what) => {
        if (what === "look")
          return {
            state: seen.state,
            mic: `Microphone ${seen.mic ? "unmuted" : "muted"}. Select.`,
            open: seen.state !== "recording",
          };
        seen.log.push(what);
        if (what === "mic" && access) seen.mic = !seen.mic;
        if (what === "start") seen.state = "recording";
        if (what === "stop" || what === "cancel") seen.state = "none";
        return { pressed: true };
      },
    });
  return { seen, run };
}

test("it records the whole screen and stops with the recorder's own buttons", async () => {
  const { seen, run } = recorder();
  assert.deepEqual(await run(start), { text: messages.started, ok: true });
  assert.deepEqual(seen.log, ["shortcut", "drag", "start"]);
  // A second one isn't started.
  assert.equal((await run(start)).text, messages.already);
  assert.equal(recordingCommand("use the microphone"), withMic);
  assert.equal((await run(withMic)).text, messages.fixed);
  assert.deepEqual(await run(stop), { text: messages.stopped, ok: true });
  assert.equal(seen.log.at(-1), "stop");
  assert.equal(recordingCommand("use the microphone"), undefined);
  assert.equal((await run(stop)).text, messages.none);
});

test("the microphone is on or off as asked, or nothing is recorded", async () => {
  for (const [name, mic, presses] of [
    [withMic, false, 1],
    [withMic, true, 0],
    [withoutMic, true, 1],
    [withoutMic, false, 0],
    [start, true, 0],
  ]) {
    const { seen, run } = recorder({ mic });
    assert((await run(name)).ok);
    assert.equal(seen.log.filter((what) => what === "mic").length, presses);
    assert.equal(seen.mic, name === start ? mic : name === withMic);
    await run(stop);
  }
  const blocked = recorder({ access: false });
  const { text, ok } = await blocked.run(withMic);
  assert.deepEqual([text, ok], [messages.blocked, false]);
  assert.equal(blocked.seen.log.at(-1), "cancel");
  assert(!blocked.seen.log.includes("start"));
});

test("a recorder that never opens is reported, and nothing is dragged", async () => {
  const { seen, run } = recorder({ dead: true });
  assert.deepEqual(await run(start), { text: messages.failed, ok: false });
  assert.deepEqual(seen.log, ["shortcut", "cancel"]);
});
