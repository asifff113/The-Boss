// Real Electron regression for "Keep listening until I stop".
// Exercises the real bar window, real AudioWorklet/MediaStream capture path,
// real IPC, VoiceSession, voiceGate, and main.js request routing without moving
// the real desktop mouse or keyboard.
process.on("uncaughtException", (error) => {
  console.error(error);
  process.exitCode = 1;
});
setTimeout(() => {
  console.error("Continuous voice regression timed out");
  process.exit(1);
}, 150000).unref();

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { setTimeout: wait } = require("node:timers/promises");
const {
  app,
  BrowserWindow,
  safeStorage,
  shell,
  systemPreferences,
} = require("electron");

// Allow controllable clock offset so we can verify pause behavior past the
// 20-second follow-up window without sleeping for 25 real seconds.
let clockOffset = 0;
const realDateNow = Date.now.bind(Date);
Date.now = () => realDateNow() + clockOffset;

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tb-continuous-voice-"));
app.setPath("userData", dir);
app.getPreferredSystemLanguages = () => ["en-US"];
delete process.env.OPENAI_API_KEY;
delete process.env.AI_GATEWAY_API_KEY;
delete process.env.DEEPSEEK_API_KEY;
delete process.env.OPENROUTER_API_KEY;
delete process.env.TRUSTEDROUTER_API_KEY;
delete process.env.GEMINI_API_KEY;
delete process.env.HYPRLAND_INSTANCE_SIGNATURE;
delete process.env.WAYLAND_DISPLAY;
delete process.env.TB_WAYLAND_LOCAL;
process.env.TB_CUSTOM_API_KEY = "synthetic-gateway-key";
process.env.TB_CUSTOM_BASE_URL = "https://gateway.example.com/team/v1/";
process.env.TB_WHISPER_PORT = "8178";

fs.writeFileSync(
  path.join(dir, "preferences.json"),
  JSON.stringify({
    onboarded: true,
    provider: "custom",
    models: { custom: "@org/vision" },
    customBaseUrl: "https://gateway.example.com/team/v1",
    voice: true,
    voiceMode: "keep",
    wakeVoice: true,
    wakeFree: true,
    autoListen: false,
    reviewMode: "never",
    automaticUpdates: false,
  }),
);

shell.openExternal = async () => {};
if (process.platform === "darwin") {
  systemPreferences.getMediaAccessStatus = () => "granted";
  systemPreferences.isTrustedAccessibilityClient = () => true;
  systemPreferences.askForMediaAccess = async () => true;
}
if (process.platform === "linux") {
  Object.assign(safeStorage, {
    isEncryptionAvailable: () => true,
    getSelectedStorageBackend: () => "gnome_libsecret",
    encryptString: (text) => Buffer.from(text).map((byte) => byte ^ 0x5a),
    decryptString: (data) =>
      Buffer.from(data)
        .map((byte) => byte ^ 0x5a)
        .toString(),
  });
}

// Intercept desktop driver and child_process.spawn so "Open Calculator" and
// "Scroll down" never touch the real desktop or spawn real apps.
const driver =
  process.platform === "linux"
    ? require("../app/linux").linux()
    : require("../app/native");
if (process.platform === "linux") require("../app/linux").linux = () => driver;
const routedActions = [];
let slowActionGate = null;
let failNextScroll = false;
driver.scroll = async (dy) => {
  routedActions.push({ kind: "scroll", dy });
  if (failNextScroll) {
    failNextScroll = false;
    throw Error("Simulated recoverable scroll failure");
  }
  if (slowActionGate) await slowActionGate;
};
driver.press = async (key) => {
  routedActions.push({ kind: "press", key });
  if (slowActionGate) await slowActionGate;
};
driver.launch = async (name) => {
  routedActions.push({ kind: "launch", name });
  if (slowActionGate) await slowActionGate;
};
driver.active = () => 101n;
driver.standing = () => true;
driver.passing = () => false;
driver.cloaked = () => false;
driver.latest = () => 101n;
driver.focus = () => true;
driver.point = () => ({ x: 400, y: 400 });
driver.steady = async () => {};
driver.beginInput = () => {};
driver.enterHeld = () => false;
driver.heldKeys = () => [];
driver.waitForEnterRelease = async () => {};
driver.takeover = () => false;
driver.typing = () => false;
driver.leftOut = () => true;

// Intercept calc.exe / app spawns cleanly.
const childProcess = require("node:child_process");
const realSpawn = childProcess.spawn.bind(childProcess);
childProcess.spawn = (command, args, options) => {
  if (/calc\.exe|notepad\.exe/i.test(String(command))) {
    routedActions.push({ kind: "open", target: String(command) });
    const EventEmitter = require("node:events");
    const fake = new EventEmitter();
    fake.unref = () => {};
    queueMicrotask(() => fake.emit("spawn"));
    return fake;
  }
  return realSpawn(command, args, options);
};
const realExecFile = childProcess.execFile.bind(childProcess);
childProcess.execFile = (file, args, ...rest) => {
  if (file === "/usr/bin/open") {
    routedActions.push({ kind: "open", target: args.join(" ") });
    const cb = rest.at(-1);
    if (typeof cb === "function") queueMicrotask(() => cb(null, "", ""));
    return;
  }
  return realExecFile(file, args, ...rest);
};

// Intercept AI provider requests so we can prove rejected audio causes ZERO
// provider calls.
let providerRequests = 0;
const vercel = require("../app/vercel");
vercel.CustomGateway = class extends vercel.CustomGateway {
  async ask(text) {
    providerRequests++;
    routedActions.push({ kind: "ai", text });
    this.status("Working…");
    if (slowActionGate) await slowActionGate;
    this.done("Done");
  }
};

// Stand-in local Whisper HTTP server: returns queued transcripts for real
// WAV clips delivered from the bar's AudioWorklet over IPC.
const transcriptQueue = [];
let transcribeCalls = 0;
let delayedInferenceRelease = null;
globalThis.fetch = async (address) => {
  const url = String(address);
  if (url.endsWith("/health")) return Response.json({ status: "ok" });
  if (url.endsWith("/inference")) {
    transcribeCalls++;
    const next = transcriptQueue.shift() ?? "";
    if (next && typeof next === "object" && next.delayed) {
      await new Promise((resolve) => {
        delayedInferenceRelease = resolve;
      });
      return Response.json({ text: next.text });
    }
    return Response.json({ text: typeof next === "string" ? next : "" });
  }
  throw Error("Unexpected network request: " + url);
};

require("../app/main");

async function until(check, label, limit = 10000) {
  const end = performance.now() + limit;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (performance.now() > end) throw Error("Timed out waiting for " + label);
    await wait(20);
  }
}

async function verify() {
  const bar = await until(
    () =>
      BrowserWindow.getAllWindows().find((win) =>
        win.webContents.getURL().endsWith("bar.html"),
      ),
    "bar window",
  );
  const run = (code) => bar.webContents.executeJavaScript(code, true);
  const ended = [];
  const accepted = [];
  const notes = [];
  const send = bar.webContents.send.bind(bar.webContents);
  bar.webContents.send = (channel, name, data) => {
    if (name === "end") ended.push(data);
    if (name === "listening-accepted") accepted.push(data);
    if (name === "listening-note") notes.push(data);
    return send(channel, name, data);
  };

  await until(() => run("!!prefs?.configured && settled"), "bar prefs ready");

  // Inject a real Web Audio MediaStream source into navigator.mediaDevices so
  // the bar opens a real AudioContext + AudioWorklet ("pcm") and streams real
  // 20 ms 16 kHz mono PCM16 frames through listeningAudio IPC.
  await run(`(() => {
    globalThis.__micOpens = 0;
    globalThis.__micStops = 0;
    const source = new AudioContext({ sampleRate: 16000 });
    const out = source.createMediaStreamDestination();
    const tone = source.createOscillator();
    globalThis.__voiceGain = source.createGain();
    tone.frequency.value = 320;
    __voiceGain.gain.value = 0;
    tone.connect(__voiceGain).connect(out);
    tone.start();
    navigator.mediaDevices.getUserMedia = async () => {
      globalThis.__micOpens++;
      await source.resume();
      const cloned = out.stream.clone();
      for (const track of cloned.getTracks()) {
        const origStop = track.stop.bind(track);
        track.stop = () => {
          globalThis.__micStops++;
          return origStop();
        };
      }
      return cloned;
    };
  })()`);

  const controlState = () =>
    run(`(() => ({
      hasMicOff: !!document.getElementById("mic-off"),
      goHidden: $("go").hidden,
      goTitle: $("go").title,
      goAria: $("go").getAttribute("aria-label"),
      goIsSquare: !!$("go").querySelector("rect[width='10'][height='10']"),
      goIsMic: !!$("go").querySelector("rect[width='6'][height='12']"),
      goArmed: $("go").classList.contains("armed"),
      stopHidden: $("stop").hidden,
      stopTitle: $("stop").title,
      mode,
      busy,
      persistentOpen: !!persistent,
      hint,
      opens: globalThis.__micOpens,
      stops: globalThis.__micStops,
    }))()`);

  // Push one real spoken utterance burst (tone -> silence) through AudioWorklet.
  async function speak(transcript, { waitForTranscribe = true } = {}) {
    const before = transcribeCalls;
    transcriptQueue.push(transcript);
    await run("__voiceGain.gain.value = 0.6; 0");
    await wait(350);
    await run("__voiceGain.gain.value = 0; 0");
    if (waitForTranscribe) {
      await until(
        () => transcribeCalls > before,
        "transcription of " + JSON.stringify(transcript),
      );
      // Allow end-of-utterance pause (1.2 s) and delivery to complete.
      await wait(1400);
    }
  }

  // 1. Verify initial state: no auto-opened capture, single mic control, no #mic-off.
  let state = await controlState();
  assert.equal(
    state.hasMicOff,
    false,
    "Second mic control #mic-off must be removed",
  );
  assert.equal(state.opens, 0, "Keep listening must not open mic before click");
  assert.equal(state.goHidden, false);
  assert.equal(state.goTitle, "Start listening");
  assert.equal(state.goIsMic, true);

  // 2. Click the mic ONCE through the real bar.
  await run('$("go").click()');
  await until(
    async () => (await controlState()).persistentOpen,
    "persistent capture on",
  );
  state = await controlState();
  assert.equal(state.opens, 1, "First click must open capture once");
  assert.equal(state.goHidden, false);
  assert.equal(state.goTitle, "Stop listening");
  assert.equal(state.goAria, "Stop listening");
  assert.equal(
    state.goIsSquare,
    true,
    "Active capture control must be a square",
  );

  // 3. First utterance bare/repeated wake arms without submitting a task, then
  // one command runs and disarms -> TB reaches Done -> square stays visible.
  ended.length = 0;
  const actionsBeforeFirstWake = routedActions.length;
  await speak("Hey TV");
  await until(
    async () => (await controlState()).goArmed,
    "first utterance Hey TV arms",
  );
  assert.equal((await controlState()).hint, "Listening for a command");
  assert.equal(
    routedActions.length,
    actionsBeforeFirstWake,
    "Bare Hey TV just after clicking mic must submit no task",
  );
  await speak("Hey TB, Hey TV");
  assert.equal(
    (await controlState()).goArmed,
    true,
    "Repeated wake just after clicking mic re-arms",
  );
  assert.equal(
    routedActions.length,
    actionsBeforeFirstWake,
    "Repeated wake just after clicking mic submits no task",
  );
  await speak("Scroll down");
  await until(() => ended.length >= 1, "command 1 Done");
  assert.equal(routedActions.at(-1).kind, "scroll");
  assert.equal(routedActions.at(-1).dy, 600);
  state = await controlState();
  assert.equal(state.goArmed, false, "Wake window disarms after one command");
  assert.equal(state.mode, "done");
  assert.equal(state.goHidden, false);
  assert.equal(state.goTitle, "Stop listening");
  assert.equal(state.goIsSquare, true);
  assert.equal(state.opens, 1);
  // Vague unaddressed follow-up after the single command submits nothing.
  const actionsAfterCmd1 = routedActions.length;
  await speak("Open the other tab");
  assert.equal(
    routedActions.length,
    actionsAfterCmd1,
    "At most one command runs per wake arming",
  );
  // Advance past chatterFor (20 s) so Step 4's unprefixed command runs in a clean session.
  clockOffset += 25_000;

  // 4. Command 2: unprefixed "Open Calculator" immediately after Done!
  ended.length = 0;
  await speak("Open Calculator");
  await until(() => ended.length >= 1, "command 2 Done");
  assert.ok(
    routedActions.some((a) => a.kind === "open" || a.kind === "launch"),
    "Open Calculator should route through the local open path",
  );
  // Let Done transition back to idle (2 s timer) and verify square stays visible.
  await until(
    async () => (await controlState()).mode === "idle",
    "return to idle after Done",
  );
  state = await controlState();
  assert.equal(state.goHidden, false);
  assert.equal(state.goTitle, "Stop listening");
  assert.equal(state.goIsSquare, true);
  assert.equal(state.opens, 1);

  // 5. Advance clock by 35 seconds (pause past 0.9.47's 20 s window) -> Command 3!
  clockOffset += 35_000;
  ended.length = 0;
  await speak("Scroll up");
  await until(() => ended.length >= 1, "command 3 Done after pause");
  assert.equal(routedActions.at(-1).kind, "scroll");
  assert.equal(routedActions.at(-1).dy, -600);
  state = await controlState();
  assert.equal(
    state.opens,
    1,
    "Exactly one capture opening across all 3 commands",
  );
  assert.equal(state.stops, 0);
  assert.equal(state.goIsSquare, true);
  assert.equal(state.goTitle, "Stop listening");

  // 6. Verify typing, switching apps (blur), and a recoverable task failure
  // do NOT tear down or re-arm capture.
  bar.blur();
  await wait(80);
  ended.length = 0;
  await run(
    'input.value = "scroll down"; input.oninput(); $("command").requestSubmit(); 0',
  );
  await until(() => ended.length >= 1, "typed command Done");
  state = await controlState();
  assert.equal(state.opens, 1);
  assert.equal(state.stops, 0);
  assert.equal(state.goTitle, "Stop listening");

  failNextScroll = true;
  ended.length = 0;
  await speak("Scroll down");
  await until(() => ended.length >= 1, "recoverable failure end");
  state = await controlState();
  assert.equal(
    state.persistentOpen,
    true,
    "Recoverable failure must keep capture open",
  );
  assert.equal(state.opens, 1);
  assert.equal(state.stops, 0);
  // Dismiss error notice if shown.
  await run('closeSheet(); show("idle"); 0');

  // 7. Interleaved side conversation, command-like speech, incidental "stop",
  // and room noise cause ZERO requests and leave an active task intact.
  let releaseTask;
  slowActionGate = new Promise((resolve) => {
    releaseTask = resolve;
  });
  ended.length = 0;
  const actionsBeforeBusy = routedActions.length;
  const providerBefore = providerRequests;
  await speak("Scroll down");
  await until(async () => (await controlState()).busy, "task becomes busy");
  state = await controlState();
  assert.equal(state.goHidden, false, "Square visible while Working");
  assert.equal(state.goTitle, "Stop listening");
  assert.equal(state.goIsSquare, true);
  assert.equal(state.stopHidden, false, "Task-cancel visible while Working");
  assert.equal(state.stopTitle, "Cancel task", "Task-cancel clearly distinct");

  for (const rejected of [
    "Can you pass me the charger",
    "Could you open the other tab?",
    "open the other tab",
    "click that",
    "Stop",
    "Stop the video",
    "The TV is on",
    "She said 'Hey TV'",
    "he said open calculator",
    "um",
  ]) {
    await speak(rejected);
  }
  assert.equal(
    routedActions.length,
    actionsBeforeBusy + 1,
    "Rejected speech must cause zero additional actions",
  );
  assert.equal(
    providerRequests,
    providerBefore,
    "Rejected speech must cause zero provider calls",
  );
  assert.equal(
    (await controlState()).busy,
    true,
    "Active task must remain intact",
  );

  // Bare "Hey TV" while busy arms wake without disturbing the running task.
  await speak("Hey TV");
  assert.equal(
    (await controlState()).goArmed,
    true,
    "Hey TV while busy arms wake",
  );
  assert.equal(
    routedActions.length,
    actionsBeforeBusy + 1,
    "Bare Hey TV while busy submits no extra action",
  );
  assert.equal(
    (await controlState()).busy,
    true,
    "Active task stays busy after bare Hey TV",
  );
  // Expire the 8 s wake window while keeping recent side talk inside chatterFor (20 s / 60 s).
  clockOffset += 9000;

  // Release the busy task and let it finish cleanly.
  releaseTask();
  slowActionGate = null;
  await until(() => ended.length >= 1, "busy task finishes intact");

  // 8. Ambiguous plausible request ("Open Calculator" right after side talk):
  // leaves task alone, asks for voice confirmation, declines on "No", confirms on "Yes".
  const actionsBeforeAmbig = routedActions.length;
  notes.length = 0;
  await speak("Open Calculator");
  assert.equal(
    routedActions.length,
    actionsBeforeAmbig,
    "Ambiguous request after side talk must not auto-execute",
  );
  assert.ok(
    notes.some((n) => /Did you mean.*Open Calculator/i.test(String(n))),
    "Ambiguous request must prompt for voice confirmation",
  );
  await speak("No");
  assert.equal(
    routedActions.length,
    actionsBeforeAmbig,
    "Declining must not execute",
  );

  // Ask again -> confirm hands-free by saying "Yes" (no mouse click!).
  ended.length = 0;
  await speak("Open Calculator");
  assert.equal(routedActions.length, actionsBeforeAmbig);
  await speak("Yes");
  await until(() => ended.length >= 1, "confirmed command executes");
  assert.ok(
    routedActions.length > actionsBeforeAmbig,
    "Voice 'Yes' must route the command",
  );

  // 9. "Hey TB" and "Hey TV" alias: inline, TinyASR variants, two-turn,
  // repeated arming, 8-second expiry, negative cases, and disabled wakeVoice.
  ended.length = 0;
  await speak("Hey TB, scroll down");
  await until(() => ended.length >= 1, "Hey TB inline command");
  assert.equal(routedActions.at(-1).dy, 600);

  ended.length = 0;
  await speak("HeyTB, scroll up");
  await until(() => ended.length >= 1, "HeyTB TinyASR variant command");
  assert.equal(routedActions.at(-1).dy, -600);

  ended.length = 0;
  await speak("Hey TB");
  await until(
    async () => (await controlState()).goArmed,
    "Hey TB visible acknowledgement",
  );
  assert.equal((await controlState()).hint, "Listening for a command");
  await speak("Scroll down");
  await until(() => ended.length >= 1, "Hey TB followed by one command");
  assert.equal(routedActions.at(-1).dy, 600);

  // "Hey TV" alone shows identical visible acknowledgement, "Hey TB, Hey TV"
  // re-arms without submitting a task, and mic stays open afterward.
  const actionsBeforeTv = routedActions.length;
  await speak("Hey TV");
  await until(
    async () => (await controlState()).goArmed,
    "Hey TV visible acknowledgement",
  );
  assert.equal((await controlState()).hint, "Listening for a command");
  assert.equal(routedActions.length, actionsBeforeTv);

  await speak("Hey TB, Hey TV");
  assert.equal((await controlState()).goArmed, true, "Hey TB, Hey TV re-arms");
  assert.equal(
    routedActions.length,
    actionsBeforeTv,
    "Repeated wake submits no task",
  );

  ended.length = 0;
  await speak("Open Calculator");
  await until(() => ended.length >= 1, "command after Hey TV");
  assert.equal(
    (await controlState()).persistentOpen,
    true,
    "Mic stays open after Hey TV",
  );

  // "Hey TV, open TV settings" keeps the rest of the transcript intact.
  ended.length = 0;
  await speak("Hey TV, open TV settings");
  await until(() => ended.length >= 1, "Hey TV inline preserves remainder");
  assert.equal(routedActions.at(-1).kind, "ai");
  assert.equal(routedActions.at(-1).text, "open TV settings");

  // "Hey TV" followed by >8 s expiry does not execute an unaddressed phrase.
  await speak("Hey TV");
  await until(
    async () => (await controlState()).goArmed,
    "Hey TV armed before expiry",
  );
  clockOffset += 9000;
  const actionsBeforeExpired = routedActions.length;
  await speak("Open the other tab");
  assert.equal(
    routedActions.length,
    actionsBeforeExpired,
    "Expired Hey TV window ignores unaddressed speech",
  );

  // Negative TV cases (including TV conversation and wake+noise/filler) never wake or submit.
  const actionsBeforeNeg = routedActions.length;
  for (const neg of [
    "The TV is on",
    "She said 'Hey TV'",
    "Hey TVGuide",
    "Hey TV show was great last night",
    "Hey TB [noise]",
    "Hey TV um",
  ]) {
    await speak(neg);
  }
  assert.equal(
    routedActions.length,
    actionsBeforeNeg,
    "Negative TV mentions and wake+noise cause zero requests",
  );

  // Per owner decision, in Keep listening mode both "Hey TB" and "Hey TV" stay
  // available as optional explicit addresses even when wakeVoice is false.
  await run('sky.invoke("set", "wakeVoice", false)');
  await wait(80);
  const actionsBeforeWakeOff = routedActions.length;
  await speak("Hey TV");
  await until(
    async () => (await controlState()).goArmed,
    "Hey TV stays active in Keep listening when wakeVoice is false",
  );
  assert.equal(
    routedActions.length,
    actionsBeforeWakeOff,
    "Bare Hey TV with wakeVoice false submits no task",
  );
  ended.length = 0;
  await speak("Hey TB, open Chrome");
  await until(() => ended.length >= 1, "Hey TB inline with wakeVoice false");
  assert.equal(routedActions.at(-1).kind, "ai");
  assert.equal(routedActions.at(-1).text, "open Chrome");
  ended.length = 0;
  await speak("Hey TV, open TV settings");
  await until(() => ended.length >= 1, "Hey TV inline with wakeVoice false");
  assert.equal(routedActions.at(-1).kind, "ai");
  assert.equal(routedActions.at(-1).text, "open TV settings");
  await run('sky.invoke("set", "wakeVoice", true)');
  await wait(80);

  // 9b. Idle after five minutes: unaddressed command must not auto-execute,
  // while inline "Hey TV, open TV settings" preserves the suffix.
  clockOffset += 5 * 60 * 1000 + 5000;
  const actionsBeforeStale = routedActions.length;
  await speak("Open Calculator");
  assert.equal(
    routedActions.length,
    actionsBeforeStale,
    "After five minutes idle, unaddressed command must not auto-execute",
  );
  ended.length = 0;
  await speak("Hey TV, open TV settings");
  await until(() => ended.length >= 1, "Hey TV inline after 5 min idle");
  assert.equal(routedActions.at(-1).kind, "ai");
  assert.equal(routedActions.at(-1).text, "open TV settings");

  // Square "Stop listening" stays visible when paused.
  await run('finish({ kind: "paused", text: "Paused" }); 0');
  state = await controlState();
  assert.equal(state.mode, "paused");
  assert.equal(state.goHidden, false, "Square visible while Paused");
  assert.equal(state.goTitle, "Stop listening");
  assert.equal(state.goIsSquare, true);
  await run('show("idle"); 0');

  // 10. Task-cancel button (#stop) cancels only the task and leaves mic open.
  slowActionGate = new Promise((resolve) => {
    releaseTask = resolve;
  });
  await speak("TB, scroll down");
  await until(
    async () => (await controlState()).busy,
    "busy before task cancel",
  );
  await run('$("stop").click()');
  releaseTask();
  slowActionGate = null;
  await until(async () => !(await controlState()).busy, "task cancelled");
  state = await controlState();
  assert.equal(
    state.persistentOpen,
    true,
    "Task-cancel must leave persistent mic open",
  );
  assert.equal(state.opens, 1);

  // 11. Square "Stop listening" usable from Working (leaves task running!) AND
  // drops a delayed transcript arriving after Stop.
  slowActionGate = new Promise((resolve) => {
    releaseTask = resolve;
  });
  ended.length = 0;
  await speak("Scroll down");
  await until(
    async () => (await controlState()).busy,
    "busy before stop-listening",
  );
  const actionsDuringWork = routedActions.length;

  // Start a delayed transcript, click Stop listening while Working, then release
  // the delayed transcript and prove it is dropped while the task still finishes!
  await speak(
    { delayed: true, text: "Open Calculator" },
    { waitForTranscribe: false },
  );
  await until(() => !!delayedInferenceRelease, "delayed inference started");
  await run('$("go").click()');
  await until(
    async () => !(await controlState()).persistentOpen,
    "mic off from Working",
  );
  state = await controlState();
  assert.equal(
    state.busy,
    true,
    "Stop listening must leave running task intact",
  );
  assert.equal(state.goTitle, "Start listening");
  assert.equal(state.goIsMic, true);
  assert.equal(state.stops, 1);

  delayedInferenceRelease();
  delayedInferenceRelease = null;
  await wait(300);
  assert.equal(
    routedActions.length,
    actionsDuringWork,
    "Delayed transcript after Stop listening must cause zero requests",
  );
  releaseTask();
  slowActionGate = null;
  await until(
    () => ended.length >= 1,
    "running task finishes after Stop listening",
  );
  await until(
    async () => (await controlState()).mode === "idle",
    "return to idle after task completes post-Stop",
  );
  state = await controlState();
  assert.equal(
    state.persistentOpen,
    false,
    "Mic must not reopen after Stop listening when task finishes",
  );
  assert.equal(state.opens, 1, "No extra mic opening after Stop listening");

  // 12. Square "Stop listening" usable from Done and from idle.
  await run('$("go").click()');
  await until(
    async () => (await controlState()).persistentOpen,
    "reopen for Done check",
  );
  ended.length = 0;
  await speak("Scroll down");
  await until(() => ended.length >= 1, "reach Done");
  assert.equal((await controlState()).mode, "done");
  await run('$("go").click()');
  await until(
    async () => !(await controlState()).persistentOpen,
    "mic off from Done",
  );

  await until(
    async () => (await controlState()).mode === "idle",
    "return to idle before idle Stop check",
  );
  await run('$("go").click()');
  await until(
    async () => (await controlState()).persistentOpen,
    "reopen for inline first-utterance check",
  );
  const opensBeforeInlineStop = (await controlState()).opens;
  ended.length = 0;
  await speak("Hey TV, open TV settings");
  await until(() => ended.length >= 1, "inline first-utterance Hey TV command");
  assert.equal(routedActions.at(-1).kind, "ai");
  assert.equal(routedActions.at(-1).text, "open TV settings");
  assert.equal(
    (await controlState()).goArmed,
    false,
    "Inline wake clears explicit arming",
  );
  const actionsAfterInline = routedActions.length;
  await speak("Open the other tab");
  assert.equal(
    routedActions.length,
    actionsAfterInline,
    "Second unaddressed utterance after inline first-utterance wake is ignored",
  );
  await speak("Hey TV, stop listening");
  await until(
    async () => !(await controlState()).persistentOpen,
    "mic off via Hey TV stop listening",
  );
  state = await controlState();
  assert.equal(state.goIsMic, true);
  assert.equal(state.goTitle, "Start listening");
  await wait(250);
  assert.equal(
    (await controlState()).opens,
    opensBeforeInlineStop,
    "Mic must not reopen after Hey TV stop listening",
  );

  // Reopen once more and verify square "Stop listening" from idle.
  await run('$("go").click()');
  await until(
    async () => (await controlState()).persistentOpen,
    "reopen for idle check",
  );
  assert.equal((await controlState()).mode, "idle");
  await run('$("go").click()');
  await until(
    async () => !(await controlState()).persistentOpen,
    "mic off from idle",
  );

  console.log("Continuous voice Electron regression passed");
}

app
  .whenReady()
  .then(verify)
  .then(
    () => {
      try {
        fs.rmSync(dir, { recursive: true, force: true });
      } catch {}
      app.exit(0);
    },
    (error) => {
      console.error(error);
      try {
        fs.rmSync(dir, { recursive: true, force: true });
      } catch {}
      app.exit(1);
    },
  );
