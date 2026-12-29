const test = require("node:test");
const assert = require("node:assert/strict");
const { LocalCommands, validateModel } = require("../app/commands");
const { complete } = require("../app/complete");
const {
  keepScrolling,
  same,
  scrollToEnd,
  stopsScrolling,
} = require("../app/scrolling");

test("words for scrolling that goes on", () => {
  for (const [text, direction, pace = "normal"] of [
    ["Continue scroll up.", -1],
    ["continue scrolling up", -1],
    ["Continue to scroll up", -1],
    ["Keep scrolling down", 1],
    ["please keep on scrolling up", -1],
    ["start scrolling down the page", 1],
    ["scroll up continuously", -1],
    ["Scroll down slowly", 1, "slow"],
    ["scroll down until I say stop", 1],
    ["keep scrolling up fast", -1, "fast"],
    ["scroll up and don’t stop", -1],
  ]) {
    const commands = new LocalCommands();
    assert.deepEqual(
      commands.keeps(text),
      { direction, pace, sure: true },
      text,
    );
    // It starts after the short pause.
    assert(complete(text, commands), text);
  }
  for (const text of [
    "scroll up",
    "scroll down 400",
    "scroll up a little",
    "scroll to the top",
    "scroll down and click Save",
    "keep scrolling until you find the price",
    "continue to the next page",
    "keep going",
    "faster",
  ])
    assert.equal(new LocalCommands().keeps(text), undefined, text);
});

test("“keep going” and “faster” are about the last scroll, for a while", () => {
  let now = 0;
  const commands = new LocalCommands(() => now);
  commands.completed({ action: "scroll", dy: -600 });
  assert.deepEqual(commands.keeps("keep going"), {
    direction: -1,
    pace: "normal",
  });
  assert.equal(commands.keeps("keep scrolling").direction, -1);
  // One step has no speed.
  assert.equal(commands.keeps("faster"), undefined);
  commands.completed({ action: "scroll", dy: -200 }, "normal");
  assert.equal(commands.keeps("faster").pace, "fast");
  assert.equal(commands.keeps("go slower").pace, "slow");
  assert.equal(commands.keeps("the other way").direction, 1);
  now = 15000;
  assert.equal(commands.keeps("keep going"), undefined);
});

test("it goes on until something ends it", async () => {
  const run = async ({ pictures, taken, abort } = {}) => {
    let now = 0;
    const sent = [];
    const controller = new AbortController();
    const why = await keepScrolling(
      { direction: -1, pace: "normal" },
      {
        signal: controller.signal,
        now: () => now,
        wait: async (ms) => {
          now += ms;
        },
        scroll: async (dy) => {
          sent.push(dy);
          if (sent.length === abort) controller.abort();
        },
        look: async () => pictures?.(now) ?? null,
        taken: () => !!taken && now >= taken,
      },
    ).catch((error) => error.name);
    return { why, sent, now };
  };
  const picture = (value) => new Uint8Array(4000).fill(value);
  // Far more than the one step it was before.
  const long = await run();
  assert.equal(long.why, "time");
  assert(long.sent.length > 1000);
  assert(long.sent.every((dy) => dy === -120));
  // The page stops moving after ten seconds.
  const end = await run({
    pictures: (now) => picture(now < 10000 ? (now / 25) % 250 : 7),
  });
  assert.equal(end.why, "end");
  assert(end.now >= 11000 && end.now < 15000, String(end.now));
  const taken = await run({ taken: 3000 });
  assert.equal(taken.why, "taken");
  assert(taken.now < 3400);
  // Stop, or something new that was said. Not one more step.
  const stopped = await run({ abort: 5 });
  assert.equal(stopped.why, "AbortError");
  assert.equal(stopped.sent.length, 5);
});

test("a small change isn’t a page that moves, and a missing picture isn’t an end", () => {
  const a = new Uint8Array(40000);
  const b = a.slice();
  b.fill(255, 0, 40);
  assert(same(a, b));
  b.fill(255, 0, 4000);
  assert(!same(a, b));
  assert(!same(null, null));
  assert(!same(a, null));
});

test("words that end only the scrolling", () => {
  for (const text of ["stop", "okay stop", "stop scrolling", "that's enough"])
    assert(stopsScrolling(text), text);
  for (const text of ["stop listening", "stop the video", "wait for it"])
    assert(!stopsScrolling(text), text);
});

test("the words before it don’t matter", () => {
  for (const text of [
    "Okay, scroll down, continuously.",
    "I want you to continuously scroll down",
    "so continuously scroll down",
    "now keep scrolling down",
    "scroll down and keep scrolling",
    "scroll this page down continuously",
    "scroll continuously",
  ])
    assert.deepEqual(
      new LocalCommands().keeps(text),
      { direction: 1, pace: "normal", sure: true },
      text,
    );
  for (const text of [
    "so scroll down",
    "scroll down then go to the next page",
    "search hi and then scroll down continuously",
    "scroll down and continue to the next page",
  ])
    assert.equal(new LocalCommands().keeps(text), undefined, text);
});

test("one step of the AI goes to the end of a page", async () => {
  const run = async (look, abort) => {
    let now = 0,
      sent = 0;
    const controller = new AbortController();
    const why = await scrollToEnd({
      signal: controller.signal,
      now: () => now,
      wait: async (ms) => void (now += ms),
      scroll: async () => {
        if (++sent === abort) controller.abort();
      },
      look: async () => look(sent),
    }).catch((error) => error.name);
    return { why, sent };
  };
  const picture = (value) => new Uint8Array(4000).fill(value);
  const end = await run((sent) => picture(Math.min(sent, 6) * 30));
  assert.equal(end.why, "end");
  assert.equal(end.sent, 8);
  // It never moved, so nobody knows that this is the end.
  assert.equal((await run(() => picture(1))).why, "same");
  assert.deepEqual(await run(() => null), { why: "blind", sent: 5 });
  assert.equal((await run((sent) => picture((sent % 8) * 30))).why, "more");
  assert.deepEqual(await run((sent) => picture((sent % 8) * 30), 3), {
    why: "AbortError",
    sent: 3,
  });
});

test("a scroll to the end needs no amount", () => {
  const steps = validateModel([
    { action: "scroll", to: "end" },
    { action: "scroll", to: "end", dy: -5 },
  ]);
  assert.deepEqual(
    steps.map(({ dy }) => dy),
    [3000, -3000],
  );
  assert.throws(() => validateModel([{ action: "scroll" }]), /scroll amount/);
});
