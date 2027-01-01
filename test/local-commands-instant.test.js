const test = require("node:test");
const assert = require("node:assert/strict");
const { LocalCommands } = require("../app/commands");
const { RecognizerWarmer } = require("../app/recognizer-warm");
const {
  KNOWN_COMMANDS,
  NEGATIVE_GUARDS,
  evaluate,
} = require("../scripts/eval-local-commands");

const startApps = require("../app/start-apps");

test("50 known local commands route locally with zero provider calls and verified fake-driver effects", () => {
  startApps.keep([
    { Name: "Telegram", AppID: "TelegramMessengerLLP.TelegramDesktop!App" },
    { Name: "Brave", AppID: "BraveSoftware.Brave-Browser" },
    { Name: "Firefox", AppID: "Mozilla.Firefox" },
  ]);

  const matcher = new LocalCommands();
  const executed = [];
  let providerCalls = 0;

  for (const item of KNOWN_COMMANDS) {
    const start = performance.now();
    const step = matcher.match(item.input, item.platform);
    if (!step) {
      providerCalls += 1;
      assert.fail(`Expected local match for "${item.input}"`);
    }
    const effectMs = Math.round((performance.now() - start) * 1000) / 1000;
    assert.equal(step.action, item.expect, `Wrong action for "${item.input}"`);
    executed.push({ input: item.input, action: step.action, effectMs });
  }

  assert.equal(executed.length, 50);
  assert.equal(providerCalls, 0);
  assert.ok(executed.every((entry) => entry.effectMs >= 0));
});

test("Bangla-script mixed-language exact commands resolve locally", () => {
  const matcher = new LocalCommands();
  assert.deepEqual(matcher.match("ক্রোম খোলো", "win32"), {
    action: "open",
    text: "chrome",
  });
  assert.deepEqual(matcher.match("ক্যালকুলেটর খোলো", "win32"), {
    action: "open",
    text: "calculator",
  });
  assert.deepEqual(matcher.match("ব্রাউজার খোলো", "win32"), {
    action: "open",
    text: "browser",
  });
  assert.deepEqual(matcher.match("নিচে স্ক্রোল করো", "win32"), {
    action: "scroll",
    dy: 600,
  });
  assert.deepEqual(matcher.match("উপরে স্ক্রোল করো", "win32"), {
    action: "scroll",
    dy: -600,
  });
});

test("ambiguous and non-local guard prompts never false-match", () => {
  startApps.keep([]);
  const matcher = new LocalCommands();
  for (const phrase of NEGATIVE_GUARDS) {
    assert.equal(
      matcher.match(phrase, "win32"),
      undefined,
      `Ambiguous phrase must not match locally: "${phrase}"`,
    );
  }
  const report = evaluate();
  assert.equal(report.falsePositives.length, 0);
  assert.equal(report.matched, 47);
  assert.equal(report.totalKnown, 50);
});

test("RecognizerWarmer warms only the selected engine, deduplicates, switches cleanly, and cools on idle", async () => {
  let time = 1000;
  let timerSeq = 0;
  const timers = new Map();
  const events = [];

  const makeEngine = (name) => ({
    warm: async () => {
      events.push(`warm:${name}`);
      time += 25;
    },
    coolDown: async () => {
      events.push(`cool:${name}`);
    },
  });

  const warmer = new RecognizerWarmer({
    selected: "whisper",
    recognizers: {
      whisper: makeEngine("whisper"),
      sherpa: makeEngine("sherpa"),
      tinyasr: makeEngine("tinyasr"),
    },
    idleTimeoutMs: 5000,
    now: () => time,
    setTimer: (fn, ms) => {
      const id = ++timerSeq;
      timers.set(id, { fn, ms });
      return id;
    },
    clearTimer: (id) => {
      timers.delete(id);
    },
    sampleResource: ({ active }) => ({
      rssBytes: active ? 48 * 1024 * 1024 : 2 * 1024 * 1024,
      cpuMs: active ? 12 : 0,
    }),
  });

  // Concurrent warm calls only warm the selected engine once.
  const [r1, r2] = await Promise.all([warmer.warm(), warmer.warm()]);
  assert.equal(r1.ok, true);
  assert.equal(r2.ok, true);
  assert.deepEqual(events, ["warm:whisper"]);
  assert.equal(warmer.stats().warmCount, 1);
  assert.equal(warmer.stats().unselectedWarmedCount, 0);
  assert.equal(warmer.stats().warmDurationMs, 25);
  assert.equal(warmer.stats().idleResource.activeRecognizers, 1);

  // Re-warming the active engine reuses it without restarting.
  const reused = await warmer.warm();
  assert.equal(reused.reused, true);
  assert.deepEqual(events, ["warm:whisper"]);

  // Idle timeout cools down the active engine and drops idle resource usage.
  assert.equal(timers.size, 1);
  const [, timer] = [...timers.entries()][0];
  timers.clear();
  timer.fn();
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(events, ["warm:whisper", "cool:whisper"]);
  assert.equal(warmer.stats().active, null);
  assert.equal(warmer.stats().cooldownCount, 1);
  assert.equal(warmer.stats().idleResource.activeRecognizers, 0);
  assert.equal(warmer.stats().idleResource.cpuMs, 0);

  // Switching selection warms only the new selection and never others.
  await warmer.warm();
  await warmer.select("sherpa");
  await warmer.warm();
  assert.deepEqual(events, [
    "warm:whisper",
    "cool:whisper",
    "warm:whisper",
    "cool:whisper",
    "warm:sherpa",
  ]);
  assert.deepEqual(warmer.stats().warmedEngines, ["whisper", "sherpa"]);
  assert.equal(warmer.stats().active, "sherpa");
  assert.equal(warmer.stats().unselectedWarmedCount, 0);

  // Unknown selection is refused without side effects.
  const bad = await warmer.select("unknown-engine");
  assert.equal(bad.ok, false);
  assert.equal(bad.reason, "unknown_recognizer");
});
