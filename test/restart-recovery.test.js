const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createRequire } = require("node:module");
const { compileFunction } = require("node:vm");
const { once, EventEmitter } = require("node:events");
const { spawn } = require("node:child_process");
const {
  setImmediate: tick,
  setTimeout: wait,
} = require("node:timers/promises");

async function runWorkerMain(dir, mode) {
  assert(dir && mode, "Usage: restart-recovery.test.js --worker <dir> <mode>");

  const keyFile = path.join(dir, "test-key.bin");
  const key = fs.existsSync(keyFile)
    ? fs.readFileSync(keyFile)
    : (() => {
        const next = crypto.randomBytes(32);
        fs.writeFileSync(keyFile, next);
        return next;
      })();
  const safeStorage = {
    isEncryptionAvailable: () => mode !== "dispatch-save-fails",
    getSelectedStorageBackend: () => "dpapi",
    encryptString(plaintext) {
      const iv = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
      const body = Buffer.concat([
        cipher.update(plaintext, "utf8"),
        cipher.final(),
      ]);
      return Buffer.concat([iv, cipher.getAuthTag(), body]);
    },
    decryptString(buffer) {
      const iv = buffer.subarray(0, 12);
      const tag = buffer.subarray(12, 28);
      const body = buffer.subarray(28);
      const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(body), decipher.final()]).toString(
        "utf8",
      );
    },
  };

  const fixtureFile = path.join(dir, "fixture-actions.jsonl");
  const recordFixture = (entry) =>
    fs.appendFileSync(
      fixtureFile,
      JSON.stringify({ at: new Date().toISOString(), ...entry }) + "\n",
    );
  const readFixtureRows = () => {
    if (!fs.existsSync(fixtureFile)) return [];
    return fs
      .readFileSync(fixtureFile, "utf8")
      .trim()
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => JSON.parse(line))
      .filter((entry) => entry.kind === "row");
  };

  const emit = (data) => console.log(JSON.stringify(data));
  const stub = (name, exports) => {
    const id = require.resolve(name);
    require.cache[id] = { loaded: true, exports };
  };

  const originalWin = {
    window: 901n,
    handle: "901",
    file: "fixture.exe",
    exePath: "C:\\fixture\\fixture.exe",
    pid: 4242,
    started: "133800000000000000",
    title: "Inventory Sheet",
  };
  const secondWin = {
    window: 902n,
    handle: "902",
    file: "fixture.exe",
    exePath: "C:\\fixture\\fixture.exe",
    pid: 4243,
    started: "133800000000000001",
    title: "Inventory Sheet",
  };

  let liveWindows = [originalWin];
  let activeWin = originalWin.window;
  let windowSwitches = 0;
  let driverInputs = 0;
  let warmCount = 0;
  const requests = [];
  const offers = [];
  const listings = [];
  const ends = [];
  const notes = [];
  let captures = 0;
  const openedEvents = [];
  const ipcMain = new EventEmitter();
  ipcMain.handle = () => {};
  const appEvents = new EventEmitter();

  if (mode === "resume-ambiguous-target") {
    liveWindows = [
      { ...originalWin, pid: 5001, started: "133800000000000099" },
      secondWin,
    ];
    activeWin = secondWin.window;
  }

  stub("../app/open-windows", {
    list: () => liveWindows.map(({ window, file }) => ({ window, file })),
    active: () => activeWin,
    handle: (win) => String(win),
    title: (win) =>
      liveWindows.find((item) => item.window === win)?.title ?? "",
    describe: (win) => {
      const found = liveWindows.find((item) => item.window === win);
      if (!found) return null;
      const { window: _, ...info } = found;
      return info;
    },
    bring: async (win) => {
      windowSwitches++;
      activeWin = win;
      return true;
    },
  });

  const display = {
    id: 1,
    bounds: { x: 0, y: 0, width: 1000, height: 800 },
    scaleFactor: 1,
  };

  stub("electron", {
    ipcMain,
    safeStorage,
    app: {
      commandLine: { appendSwitch() {} },
      relaunch() {},
      exit() {},
      requestSingleInstanceLock: () => false,
      quit: () => appEvents.emit("before-quit"),
      emit: (name, ...args) => appEvents.emit(name, ...args),
      on: (name, fn) => appEvents.on(name, fn),
      getPath: () => dir,
      getVersion: () => "0.9.44",
      getLoginItemSettings: () => ({}),
    },
    globalShortcut: { isRegistered: () => true, unregister() {} },
    screen: {
      getCursorScreenPoint: () => ({ x: 0, y: 0 }),
      getPrimaryDisplay: () => display,
      getAllDisplays: () => [display],
      getDisplayNearestPoint: () => display,
      getDisplayMatching: () => ({ ...display, workArea: display.bounds }),
      screenToDipRect: (_, rect) => rect,
      dipToScreenRect: (_, rect) => rect,
      screenToDipPoint: (point) => point,
    },
    systemPreferences: {
      isTrustedAccessibilityClient: () => true,
      getMediaAccessStatus: () => "granted",
    },
  });

  stub("../app/updates", {
    Updates: class {
      installs() {}
      shouldTell() {}
    },
  });

  stub("../app/native", {
    cursorPixels: () => ({ x: 0, y: 0 }),
    monitorPixels: (rect) => rect,
    active: () => activeWin,
    typing: () => false,
    pressing: () => false,
    click: async () => {
      driverInputs++;
      recordFixture({ kind: "click" });
    },
    press: async (keyName) => {
      driverInputs++;
      recordFixture({ kind: "press", keyName });
    },
    type: async (text) => {
      driverInputs++;
      recordFixture({ kind: "type", text });
    },
  });

  stub("../app/linux", { linux: () => ({}) });
  stub("../app/controls/platform", {
    platformAccess: () => ({ close() {}, warm() {} }),
  });
  stub("../app/controls/forward-mac", {
    bringForward: async () => false,
  });

  const modelName =
    mode === "resume-changed-connection" ? "other-model" : "gpt-6.1-terra";
  const { sharesNames } = require("../app/providers");
  stub("../app/providers", {
    sharesNames,
    chosenEffort: () => "",
    credentials: () => ({}),
    earlier: () => [],
    listensOnOpen: () => false,
    takeProviderEnvironment: () => ({}),
    availableKey: () => "chatgpt",
    readKey: () => "",
    modelSettings: () => ({ chatgpt: modelName }),
    reviewLevel: () => "all",
    slots: {},
  });

  class FakeClient {
    constructor(_, callbacks) {
      Object.assign(this, callbacks);
    }
    begin() {
      warmCount++;
    }
    ask(text) {
      const completion = Promise.withResolvers();
      requests.push({ text, client: this, completion });
      return completion.promise;
    }
    interrupt() {
      this.cancel?.();
    }
    close() {}
  }

  stub("../app/codex", { Subscription: FakeClient });
  stub("../app/gemini", { Gemini: FakeClient });
  stub("../app/minicpm", FakeClient);

  const webContents = {
    mainFrame: {},
    send(_channel, name, data) {
      if (name === "offer") offers.push(data);
      if (name === "opened") openedEvents.push(data);
      if (name === "tasks") listings.push(data);
      if (name === "end") ends.push(data);
      if (name === "listening-note") notes.push(data);
      if (name === "media") captures++;
    },
  };
  const fakeBar = {
    webContents,
    isDestroyed: () => false,
    isFocused: () => false,
    isVisible: () => false,
    show() {},
    focus() {},
  };

  const mainPath = require.resolve("../app/main");
  const harness = compileFunction(
    fs.readFileSync(mainPath, "utf8") +
      `
      bar = fakeBar;
      config = { onboarded: true, provider: "chatgpt" };
      visibility = { park() {}, restore() {} };
      guard.read = async () => "same";
      taskStore = new TaskStore({
        file: taskFile,
        storage: fakeSafeStorage,
      });
      loadRecovery();
      return {
        submit: (text) => submitRequest(text),
        tasks: () => ({
          underway,
          paused: agenda.paused,
          next: agenda.next,
          busy,
          request,
          recovery,
        }),
        connect: () => connect(),
        // What opening the microphone does to work under way.
        takeOver: () => finish("Paused. You took over.", "paused"),
        hear: (text) => {
          if (!persistentMic.open) persistentMic.start(epoch);
          hearPersistent({ text, session: persistentMic.id });
        },
        next: (act) => ipcMain.emit("next", { sender: bar.webContents }, act),
        show: () => show({ listen: true }),
        stop: (msg = "") => stop(msg),
        quit: () => app.quit(),
        state: () => ({
          recovery,
          underway,
          paused: agenda.paused.length,
          next: agenda.next.map((item) => item.text),
          taskFileExists: require("node:fs").existsSync(taskFile),
          request,
        }),
        runBatch,
        dispatchSensitive: (action, effect, fire) => {
          const task = underway;
          rememberTaskWindow(task);
          const pending = task.dispatch(action, effect);
          const saved = persistTasks({ active: task });
          if (!saved.ok) {
            task.rollbackDispatch(pending);
            throw Error("Paused · Couldn’t save the task checkpoint.");
          }
          fire();
          return pending;
        },
        recordRows: (from, to) => {
          rememberTaskWindow(underway);
          for (let r = from; r <= to; r++) {
            recordRow(r);
            underway.verify("type");
          }
          persistTasks({ active: underway });
        },
      };
    `,
    [
      "require",
      "__dirname",
      "fakeBar",
      "process",
      "taskFile",
      "fakeSafeStorage",
      "recordRow",
    ],
    { filename: mainPath },
  )(
    createRequire(mainPath),
    path.dirname(mainPath),
    fakeBar,
    Object.create(process, {
      platform: { value: "win32" },
      env: { value: {} },
    }),
    path.join(dir, "tasks.json"),
    safeStorage,
    (row) => recordFixture({ kind: "row", row }),
  );

  const settle = async () => {
    await tick();
    await tick();
  };

  await harness.show();
  await settle();
  const startupRequests = requests.length;
  const startupWarms = warmCount;
  const startupWindowSwitches = windowSwitches;
  const startupInputs = driverInputs;
  const initialOffer = offers.at(-1) ?? null;

  if (mode === "seed-quit") {
    const taskPromise = harness.submit("Complete rows 1-20");
    await settle();
    harness.recordRows(1, 10);
    await harness.submit("After that, send summary report");
    harness.quit();
    requests[0].client.error("Paused · Quit");
    requests[0].completion.resolve();
    await taskPromise;
    emit({ ok: true, mode });
    return;
  }

  if (mode === "seed-crash-confirmed") {
    void harness.submit("Complete rows 1-20");
    await settle();
    harness.recordRows(1, 10);
    emit({ event: "crash-ready-confirmed" });
    await wait(20_000);
    throw Error("Process was not terminated");
  }

  if (mode === "seed-crash-dispatched") {
    void harness.submit("Send the final invoice");
    await settle();
    harness.dispatchSensitive("click", "send", () => {
      recordFixture({ kind: "send", target: "invoice" });
    });
    emit({ event: "crash-ready-dispatched" });
    await wait(20_000);
    throw Error("Process was not terminated");
  }

  if (mode === "dispatch-save-fails") {
    void harness.submit("Send the final invoice");
    await settle();
    let message = "";
    try {
      harness.dispatchSensitive("click", "send", () => {
        recordFixture({ kind: "send", target: "invoice" });
      });
    } catch (error) {
      message = error.message;
    }
    harness.stop();
    emit({ error: message });
    return;
  }

  if (mode === "resume-after-quit") {
    assert.equal(startupRequests, 0);
    assert.equal(startupWarms, 0);
    assert.equal(startupWindowSwitches, 0);
    assert.equal(startupInputs, 0);
    assert.equal(openedEvents.length, 0);
    const queuedBefore = harness.state().recovery.next.map((n) => n.text);
    harness.next("recover:carry");
    await settle();
    assert.equal(requests.length, 1);
    const resumedPrompt = requests[0].text;
    const firstRowAfterResume = readFixtureRows().length + 1;
    harness.recordRows(11, 12);
    requests[0].client.done("Rows finished");
    requests[0].completion.resolve();
    await settle();
    const queuedRanSecond =
      requests.length === 2 && requests[1].text === "send summary report";
    if (requests[1]) {
      requests[1].client.done("Summary sent");
      requests[1].completion.resolve();
      await settle();
    }
    emit({
      startupRequests,
      startupWarms,
      startupWindowSwitches,
      startupInputs,
      offerTitle: initialOffer?.title ?? null,
      resumedPrompt,
      queuedText: queuedBefore[0] ?? null,
      firstRowAfterResume,
      queuedRanSecond,
    });
    return;
  }

  if (mode === "resume-after-crash-confirmed") {
    harness.next("recover:carry");
    await settle();
    assert.equal(requests.length, 1);
    const firstRowAfterResume = readFixtureRows().length + 1;
    emit({
      startupRequests,
      startupInputs,
      offerTitle: initialOffer?.title ?? null,
      firstRowAfterResume,
    });
    return;
  }

  if (mode === "resume-after-crash-dispatched") {
    harness.next("recover:carry");
    await settle();
    assert.equal(requests.length, 1);
    const resumedPrompt = requests[0].text;
    let blockedRepeat = false;
    try {
      await harness.runBatch([
        { action: "click", x: 10, y: 10, effect: "send" },
      ]);
    } catch (error) {
      blockedRepeat = /Look again only checks the result/.test(error.message);
    }
    emit({
      startupRequests,
      startupInputs,
      offerTitle: initialOffer?.title ?? null,
      resumedPrompt,
      blockedRepeat,
    });
    return;
  }

  if (mode === "resume-ambiguous-target") {
    harness.next("recover:carry");
    await settle();
    const requestsAfterFirstCarry = requests.length;
    const targetPrompt = offers.at(-1);
    harness.next("recover:pick:1");
    await settle();
    emit({
      startupRequests,
      requestsAfterFirstCarry,
      targetPromptTitle: targetPrompt?.title ?? null,
      pickedWindow: String(activeWin),
      resumedAfterPick: requests.length === 1,
    });
    return;
  }

  const checkpoint = () => {
    const file = path.join(dir, "tasks.json");
    return fs.existsSync(file) ? fs.readFileSync(file, "base64") : null;
  };
  // Everything that asking for the list must leave alone. A saved file that
  // was written again would differ, because every encryption is new.
  const state = () => {
    const { underway, paused, next, busy, request, recovery } = harness.tasks();
    return {
      underway: underway?.toJSON(0),
      paused: paused.map((task) => task.toJSON(0)),
      next,
      busy,
      request: request?.text,
      recovery: recovery?.mode,
      checkpoint: checkpoint(),
      requests: requests.length,
      driverInputs,
      warmCount,
      windowSwitches,
      captures,
      offers: offers.length,
    };
  };
  const finishRequest = async (index, message) => {
    requests[index].client.done(message);
    requests[index].completion.resolve();
    await settle();
  };

  if (mode === "list-running") {
    void harness.submit("Draft the monthly budget");
    await settle();
    harness.recordRows(1, 2);
    void harness.submit("Tidy the meeting notes");
    await settle();
    void harness.submit("After that, open Calculator");
    await settle();
    const task = harness.tasks().underway;
    const { client } = requests.at(-1);
    let interrupted = 0;
    client.interrupt = client.close = () => interrupted++;

    const before = state();
    await harness.submit("Show tasks");
    await settle();
    assert.deepStrictEqual(state(), before, "typed");
    assert.equal(harness.tasks().underway, task);
    assert.equal(interrupted, 0);
    const typed = listings.at(-1);

    // Wake-free speech during work is confirmed out loud first.
    harness.hear("show tasks");
    assert.match(String(notes.at(-1)), /show tasks/);
    harness.hear("yes");
    await settle();
    assert.deepStrictEqual(state(), before, "persistent");
    assert.equal(interrupted, 0);
    const heard = listings.length;

    // The microphone button pauses the work before any words arrive.
    harness.takeOver();
    const paused = state();
    const answer = client.workflow("Hey TB, show my tasks.");
    assert.equal(typeof answer, "string");
    client.done(answer);
    await settle();
    assert.equal(harness.tasks().underway, task);
    for (const key of [
      "underway",
      "paused",
      "next",
      "checkpoint",
      "requests",
      "driverInputs",
      "captures",
    ])
      assert.deepStrictEqual(state()[key], paused[key], key);
    emit({
      typed: typed.text,
      offer: typed.offer ?? null,
      heard,
      spoken: ends.at(-1),
      sinceNotes: [task, ...harness.tasks().paused].flatMap((t) => t.since),
    });
    return;
  }

  if (mode === "list-empty") {
    const before = state();
    await harness.submit("what tasks are waiting?");
    await settle();
    assert.deepStrictEqual(state(), before);
    emit({ text: listings.at(-1).text });
    return;
  }

  if (mode === "list-seed") {
    void harness.submit("Complete rows 1-20");
    await settle();
    harness.recordRows(1, 3);
    await harness.submit("After that, send summary report");
    await settle();
    const { underway, next } = harness.tasks();
    const ids = [underway.id, next[0].id];
    harness.quit();
    emit({ ids });
    return;
  }

  if (mode === "list-recovery") {
    const saved = harness.tasks().recovery;
    const ids = [saved.active.id, saved.next[0].id];
    const before = state();
    await harness.submit("show my tasks");
    await settle();
    assert.deepStrictEqual(state(), before);
    const listing = listings.at(-1);
    // The microphone reads the words here, and they end without a request.
    const client = harness.connect();
    const answer = client.workflow("What tasks are waiting?");
    client.done(answer);
    await settle();
    assert.equal(ends.at(-1).kind, "reply");
    assert.deepStrictEqual(state(), before, "spoken");
    // Carrying on afterwards works as before, and the queued task keeps its ID.
    harness.next("recover:carry");
    await settle();
    await finishRequest(0, "Rows finished");
    assert.equal(requests[1]?.text, "send summary report");
    emit({
      ids: [...ids, harness.tasks().underway.id],
      startupRequests,
      offerShown: initialOffer,
      offerListed: listing.offer,
      text: listing.text,
      spoken: answer,
    });
    return;
  }

  if (mode === "resume-changed-connection") {
    harness.next("recover:carry");
    await settle();
    const offer = offers.at(-1);
    harness.next("recover:defer");
    await settle();
    emit({
      startupRequests,
      requestsAfterCarry: requests.length,
      offerTitle: offer?.title ?? null,
      stillSaved: harness.state().taskFileExists,
    });
    return;
  }

  if (mode === "unreadable-and-dismiss") {
    harness.next("recover:dismiss");
    await settle();
    emit({
      startupRequests,
      startupInputs,
      offerTitle: initialOffer?.title ?? null,
    });
    return;
  }

  if (mode === "stop-before-restart") {
    void harness.submit("Complete rows 1-20");
    await settle();
    harness.recordRows(1, 3);
    harness.stop();
    await settle();
    emit({ taskFileExists: harness.state().taskFileExists });
    return;
  }

  if (mode === "complete-before-restart") {
    const p = harness.submit("Complete rows 1-20");
    await settle();
    harness.recordRows(1, 3);
    requests[0].client.done("All done");
    requests[0].completion.resolve();
    await p;
    await settle();
    emit({ taskFileExists: harness.state().taskFileExists });
    return;
  }

  if (mode === "dismiss-offer") {
    harness.next("recover:dismiss");
    await settle();
    emit({ taskFileExists: harness.state().taskFileExists });
    return;
  }

  if (mode === "expect-empty") {
    emit({
      startupRequests,
      startupInputs,
      offer: initialOffer,
      taskFileExists: harness.state().taskFileExists,
    });
    return;
  }

  throw Error("Unknown mode: " + mode);
}

if (process.argv[2] === "--worker") {
  runWorkerMain(process.argv[3], process.argv[4])
    .then(() => process.exit(0))
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
} else {
  const test = require("node:test");

  function makeDir(t) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tb-restart-recovery-"));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    return dir;
  }

  async function runWorker(dir, mode, env = {}) {
    const child = spawn(process.execPath, [__filename, "--worker", dir, mode], {
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, ...env },
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => (stdout += chunk.toString("utf8")));
    child.stderr.on("data", (chunk) => (stderr += chunk.toString("utf8")));
    const [code, signal] = await once(child, "exit");
    const lines = stdout
      .trim()
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => JSON.parse(line));
    return { code, signal, lines, stderr };
  }

  async function runAndKill(dir, mode, readyEvent) {
    const child = spawn(process.execPath, [__filename, "--worker", dir, mode], {
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    let ready = false;
    const exited = once(child, "exit");
    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString("utf8");
      if (!ready && stdout.includes(`"${readyEvent}"`)) {
        ready = true;
        child.kill();
      }
    });
    child.stderr.on("data", (chunk) => (stderr += chunk.toString("utf8")));
    const [code, signal] = await exited;
    assert.equal(ready, true, `Worker did not emit ${readyEvent}: ${stderr}`);
    assert(
      code !== 0 || signal,
      "Disposable worker must exit abruptly during active work",
    );
    const lines = stdout
      .trim()
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => JSON.parse(line));
    return { code, signal, lines, stderr };
  }

  const readFixture = (dir) => {
    const file = path.join(dir, "fixture-actions.jsonl");
    if (!fs.existsSync(file)) return [];
    return fs
      .readFileSync(file, "utf8")
      .trim()
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => JSON.parse(line));
  };

  test("normal quit preserves rows 1-10 and queued task across two real processes", async (t) => {
    const dir = makeDir(t);
    const first = await runWorker(dir, "seed-quit");
    assert.equal(first.code, 0, first.stderr);
    assert.equal(readFixture(dir).filter((e) => e.kind === "row").length, 10);

    const second = await runWorker(dir, "resume-after-quit");
    assert.equal(second.code, 0, second.stderr);
    const result = second.lines.at(-1);
    assert.equal(result.startupRequests, 0);
    assert.equal(result.startupWarms, 0);
    assert.equal(result.startupWindowSwitches, 0);
    assert.equal(result.startupInputs, 0);
    assert.equal(result.offerTitle, "Carry on with your last task?");
    assert.match(result.resumedPrompt, /Complete rows 1-20/);
    assert.match(result.resumedPrompt, /check the current screen/i);
    assert.equal(result.queuedText, "send summary report");
    assert.equal(result.firstRowAfterResume, 11);
    assert.equal(result.queuedRanSecond, true);

    const third = await runWorker(dir, "expect-empty");
    assert.equal(third.code, 0, third.stderr);
    assert.equal(third.lines.at(-1).offer, null);
  });

  test("forced termination after confirmed checkpoint resumes at first unfinished row", async (t) => {
    const dir = makeDir(t);
    await runAndKill(dir, "seed-crash-confirmed", "crash-ready-confirmed");
    assert.equal(readFixture(dir).filter((e) => e.kind === "row").length, 10);

    const recovered = await runWorker(dir, "resume-after-crash-confirmed");
    assert.equal(recovered.code, 0, recovered.stderr);
    const result = recovered.lines.at(-1);
    assert.equal(result.startupRequests, 0);
    assert.equal(result.startupInputs, 0);
    assert.equal(result.offerTitle, "Carry on with your last task?");
    assert.equal(result.firstRowAfterResume, 11);
  });

  test("forced termination after dispatch before confirmation never repeats the action", async (t) => {
    const dir = makeDir(t);
    await runAndKill(dir, "seed-crash-dispatched", "crash-ready-dispatched");
    const afterCrash = readFixture(dir).filter((e) => e.kind === "send");
    assert.equal(afterCrash.length, 1, "Fixture must record Send exactly once");

    const recovered = await runWorker(dir, "resume-after-crash-dispatched");
    assert.equal(recovered.code, 0, recovered.stderr);
    const result = recovered.lines.at(-1);
    assert.equal(result.startupRequests, 0);
    assert.equal(result.startupInputs, 0);
    assert.equal(result.offerTitle, "Check your last action first");
    assert.match(result.resumedPrompt, /without taking any action/i);
    assert.match(result.resumedPrompt, /result unconfirmed/i);
    assert.equal(result.blockedRepeat, true);
    assert.equal(
      readFixture(dir).filter((e) => e.kind === "send").length,
      1,
      "Carry on must never repeat an unconfirmed action",
    );
  });

  test("save failure before sensitive dispatch pauses with zero fixture actions", async (t) => {
    const dir = makeDir(t);
    const run = await runWorker(dir, "dispatch-save-fails");
    assert.equal(run.code, 0, run.stderr);
    const result = run.lines.at(-1);
    assert.match(result.error, /Couldn’t save the task checkpoint/);
    assert.equal(readFixture(dir).length, 0);
  });

  test("changed or ambiguous target asks the user to choose and sends zero automatic input", async (t) => {
    const dir = makeDir(t);
    const first = await runWorker(dir, "seed-quit");
    assert.equal(first.code, 0, first.stderr);

    const ambiguous = await runWorker(dir, "resume-ambiguous-target");
    assert.equal(ambiguous.code, 0, ambiguous.stderr);
    const result = ambiguous.lines.at(-1);
    assert.equal(result.startupRequests, 0);
    assert.equal(result.requestsAfterFirstCarry, 0);
    assert.equal(result.targetPromptTitle, "Which window should TB use?");
    assert.equal(result.pickedWindow, "902");
    assert.equal(result.resumedAfterPick, true);
  });

  test("changed connection refuses silent handoff and preserves the checkpoint", async (t) => {
    const dir = makeDir(t);
    const first = await runWorker(dir, "seed-quit");
    assert.equal(first.code, 0, first.stderr);

    const changed = await runWorker(dir, "resume-changed-connection");
    assert.equal(changed.code, 0, changed.stderr);
    const result = changed.lines.at(-1);
    assert.equal(result.startupRequests, 0);
    assert.equal(result.requestsAfterCarry, 0);
    assert.equal(result.offerTitle, "Connection changed");
    assert.equal(result.stillSaved, true);
  });

  test("show tasks lists running work without touching it, typed or spoken", async (t) => {
    const dir = makeDir(t);
    const run = await runWorker(dir, "list-running");
    assert.equal(run.code, 0, run.stderr);
    const result = run.lines.at(-1);
    assert.match(result.typed, /Tidy the meeting notes\*\* · Working/);
    assert.match(result.typed, /Draft the monthly budget\*\* · Paused/);
    assert.match(result.typed, /open Calculator/i);
    assert.match(result.typed, /1 of 20/);
    assert.equal(result.offer, null);
    assert.equal(result.heard, 2);
    assert.equal(result.spoken.kind, "reply");
    assert.match(result.spoken.text, /Tidy the meeting notes\*\* · Paused/);
    assert(!result.sinceNotes.some((note) => /tasks/i.test(note)));
  });

  test("show tasks with nothing to do contacts nothing", async (t) => {
    const dir = makeDir(t);
    const run = await runWorker(dir, "list-empty");
    assert.equal(run.code, 0, run.stderr);
    assert.match(run.lines.at(-1).text, /no unfinished tasks/);
    assert.equal(fs.existsSync(path.join(dir, "tasks.json")), false);
  });

  test("show tasks leaves an unreadable checkpoint where it is", async (t) => {
    const dir = makeDir(t);
    const file = path.join(dir, "tasks.json");
    fs.writeFileSync(file, "{corrupt");
    const run = await runWorker(dir, "list-empty");
    assert.equal(run.code, 0, run.stderr);
    assert.match(run.lines.at(-1).text, /couldn’t read the saved tasks/);
    assert.equal(fs.readFileSync(file, "utf8"), "{corrupt");
  });

  test("show tasks during a recovery offer leaves it and the checkpoint alone", async (t) => {
    const dir = makeDir(t);
    const first = await runWorker(dir, "list-seed");
    assert.equal(first.code, 0, first.stderr);
    const [active, queued] = first.lines.at(-1).ids;

    const second = await runWorker(dir, "list-recovery");
    assert.equal(second.code, 0, second.stderr);
    const result = second.lines.at(-1);
    assert.equal(result.startupRequests, 0);
    assert.deepEqual(result.ids, [active, queued, queued]);
    assert.deepEqual(result.offerListed, result.offerShown);
    assert.match(result.text, /Saved before TB closed/);
    assert.match(result.text, /Complete rows 1-20/);
    assert.match(result.text, /send summary report/i);
    assert.equal(result.spoken, result.text);
  });

  test("unreadable checkpoint warns safely, takes zero input, and clears on Dismiss", async (t) => {
    const dir = makeDir(t);
    fs.writeFileSync(path.join(dir, "tasks.json"), "{corrupt");

    const first = await runWorker(dir, "unreadable-and-dismiss");
    assert.equal(first.code, 0, first.stderr);
    const result = first.lines.at(-1);
    assert.equal(result.startupRequests, 0);
    assert.equal(result.startupInputs, 0);
    assert.equal(result.offerTitle, "Couldn’t restore last task");
    assert.equal(fs.existsSync(path.join(dir, "tasks.json")), false);

    const second = await runWorker(dir, "expect-empty");
    assert.equal(second.code, 0, second.stderr);
    assert.equal(second.lines.at(-1).offer, null);
  });

  test("Stop, Dismiss, and confirmed completion prevent recovery on next launch", async (t) => {
    for (const mode of ["stop-before-restart", "complete-before-restart"]) {
      const dir = makeDir(t);
      const first = await runWorker(dir, mode);
      assert.equal(first.code, 0, first.stderr);
      const second = await runWorker(dir, "expect-empty");
      assert.equal(second.code, 0, second.stderr);
      assert.equal(second.lines.at(-1).offer, null);
    }

    const dir = makeDir(t);
    const seeded = await runWorker(dir, "seed-quit");
    assert.equal(seeded.code, 0, seeded.stderr);
    const dismissed = await runWorker(dir, "dismiss-offer");
    assert.equal(dismissed.code, 0, dismissed.stderr);
    const after = await runWorker(dir, "expect-empty");
    assert.equal(after.code, 0, after.stderr);
    assert.equal(after.lines.at(-1).offer, null);
  });
}
