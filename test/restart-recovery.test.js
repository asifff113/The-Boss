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
  let encEnabled = mode !== "dispatch-save-fails";
  const safeStorage = {
    isEncryptionAvailable: () => encEnabled,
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

  if (
    [
      "resume-ambiguous-target",
      "later-changed-window",
      "named-reopen-window",
    ].includes(mode)
  ) {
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

  if (mode === "later-same-window") {
    liveWindows = [originalWin, secondWin];
    activeWin = secondWin.window;
  }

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
    globalShortcut: {
      isRegistered: () => true,
      unregister() {},
      unregisterAll() {},
    },
    nativeImage: {
      createFromDataURL: () => ({
        isEmpty: () => false,
        getSize: () => ({ width: 1000, height: 800 }),
        toBitmap: () => Buffer.alloc(1000 * 800 * 4),
      }),
    },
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
      close() {}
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
    move: async () => {},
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

  let modelName = [
    "resume-changed-connection",
    "named-reopen-connection",
  ].includes(mode)
    ? "other-model"
    : "gpt-6.1-terra";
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

  let closeHook = null;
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
    close() {
      if (this._closed) return;
      this._closed = true;
      closeHook?.(this);
    }
  }

  stub("../app/codex", { Subscription: FakeClient });
  stub("../app/gemini", { Gemini: FakeClient });
  stub("../app/minicpm", FakeClient);

  const endedEvents = [];
  const webContents = {
    mainFrame: {},
    send(_channel, name, data) {
      if (name === "offer") offers.push(data);
      if (name === "opened") openedEvents.push(data);
      if (name === "tasks") listings.push(data);
      if (name === "end") ends.push(data);
      if (name === "listening-note") notes.push(data);
      if (name === "media") captures++;
      if (name === "end") endedEvents.push(data);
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
      guard.approve = async () => ({ clicks: 0, strokes: 0, again: false });
      guard.smallChange = () => false;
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
        willQuit: () => app.emit("will-quit"),
        cleanup: () => cleanup(),
        tellNews: () => tellNews(),
        persistTasks: (options) => persistTasks(options),
        state: () => ({
          recovery,
          underway,
          recoverySaveFailed,
          paused: agenda.paused.length,
          next: agenda.next.map((item) => item.text),
          taskFileExists: require("node:fs").existsSync(taskFile),
          request,
          loaded: taskStore.load(),
        }),
        runBatch,
        // Stands for any wait before the AI is asked, such as a slow handover.
        duringRelease: (wait) => {
          release = async () => {
            await wait();
          };
        },
        duringPoint: (wait) => {
          guard.point = async () => {
            await wait();
            return false;
          };
        },
        capture: (take) => {
          guard.takeFrame = () => ({ frame: take(), hands: {} });
        },
        withGuard: (fn) => fn(guard),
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
        // Runs the real batch, checkpoint and result callbacks. Only the screen
        // checks are simulated: the app takes the press and visibly changes.
        sendVisibly: (fire) => {
          guard.before = async (_step, _check, { onDispatch }) => {
            onDispatch?.("send");
            fire();
            return { pressed: true, hands: {} };
          };
          guard.after = async (_step, _next, { verified }) => verified();
          return runBatch(
            [{ action: "click", x: 10, y: 10, effect: "send" }],
            false,
            undefined,
            () => {},
          );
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

  const sendInvoice = () =>
    harness.sendVisibly(() => recordFixture({ kind: "send" }));

  if (mode === "seed-crash-visible") {
    void harness.submit("Send the final invoice");
    await settle();
    await sendInvoice();
    emit({ event: "crash-ready-visible" });
    await wait(20_000);
    throw Error("Process was not terminated");
  }

  if (mode === "resume-after-crash-visible") {
    const attempt = async () => {
      try {
        await sendInvoice();
        return "sent";
      } catch (error) {
        return error.message;
      }
    };
    harness.next("recover:carry");
    await settle();
    const firstPrompt = requests[0].text;
    const firstTry = await attempt();
    // A check that failed showed the person nothing, so it has to run again.
    requests[0].client.error("The connection failed");
    requests[0].completion.resolve();
    await settle();
    void harness.submit("carry on");
    await settle();
    const secondPrompt = requests[1]?.text;
    const secondTry = await attempt();
    requests[1]?.client.done("The invoice shows as sent.");
    requests[1]?.completion.resolve();
    await settle();
    const checkedOffer = offers.at(-1);
    void harness.submit("carry on");
    await settle();
    emit({
      startupRequests,
      startupInputs,
      offerTitle: initialOffer?.title ?? null,
      firstPrompt,
      firstTry,
      checkedTitle: checkedOffer?.title ?? null,
      secondPrompt,
      secondTry,
      confirmedPrompt: requests[2]?.text,
      readOnly: !!harness.state().request?.readOnly,
    });
    return;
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

  if (["return-new-title", "return-new-process"].includes(mode)) {
    void harness.submit("Complete rows 1-20");
    await settle();
    harness.recordRows(1, 2);
    void harness.submit("Write a summary");
    await settle();
    // Pages and documents rename their window all the time.
    originalWin.title = "(1) Inventory Sheet";
    if (mode === "return-new-process") originalWin.pid = 7777;
    requests[1].client.done("Summary written");
    requests[1].completion.resolve();
    // TB leaves time to read the answer before it goes back.
    for (let i = 0; i < 60 && requests.length < 3; i++) {
      if (/target changed/.test(JSON.stringify(endedEvents.at(-1)))) break;
      await wait(50);
    }
    emit({
      requests: requests.length,
      prompt: requests[2]?.text,
      ended: JSON.stringify(endedEvents.at(-1)),
    });
    return;
  }

  if (["later-same-window", "later-changed-window"].includes(mode)) {
    // Something else comes first, and the saved task afterwards.
    void harness.submit("Write a summary");
    await settle();
    requests[0].client.done("Summary written");
    requests[0].completion.resolve();
    for (let i = 0; i < 40 && requests.length < 2; i++) {
      if (offers.at(-1)?.title === "Which window should TB use?") break;
      await wait(50);
    }
    const asked = {
      requests: requests.length,
      prompt: requests[1]?.text,
      window: String(activeWin),
      title: offers.at(-1)?.title,
      paused: harness.state().paused,
      inputs: driverInputs,
      saved: harness.state().taskFileExists,
    };
    if (mode === "later-changed-window") {
      harness.next("recover:dismiss");
      await settle();
    }
    emit({
      ...asked,
      pausedAfter: harness.state().paused,
      savedAfter: harness.state().taskFileExists,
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

  if (mode === "unreadable-submit-blocked") {
    const beforeRequests = requests.length;
    harness.submit("Write a summary");
    await settle();
    const afterBlockedSubmit = {
      requestsStarted: requests.length - beforeRequests,
      noticeTitle:
        endedEvents.at(-1)?.data?.title ?? offers.at(-1)?.title ?? null,
      recoveryStatus: harness.state().recovery?.status ?? null,
    };
    harness.next("recover:dismiss");
    await settle();
    const afterDismiss = {
      recoveryStatus: harness.state().recovery?.status ?? null,
      taskFileExists: harness.state().taskFileExists,
    };
    void harness.submit("Write a summary");
    await settle();
    harness.recordRows(1, 1);
    const saved = harness.persistTasks();
    emit({ afterBlockedSubmit, afterDismiss, afterNewTaskSave: saved });
    return;
  }

  if (mode === "save-failure-surfaced") {
    void harness.submit("Complete rows 1-20");
    await settle();
    harness.recordRows(1, 5);
    const priorBytes = fs.readFileSync(path.join(dir, "tasks.json"), "utf8");
    encEnabled = false;
    harness.recordRows(6, 7);
    const failedSave = harness.state().recoverySaveFailed;
    const afterBytes = fs.readFileSync(path.join(dir, "tasks.json"), "utf8");
    encEnabled = true;
    const loadedPrior = harness.state().loaded;
    offers.length = 0;
    harness.tellNews();
    const surfacedTitle = offers.at(-1)?.title ?? null;
    const told = () => {
      const before = offers.length;
      harness.persistTasks();
      harness.tellNews();
      return offers
        .slice(before)
        .some((offer) => offer.title === "Couldn’t save task checkpoint");
    };
    encEnabled = false;
    const untilDismissed = told();
    harness.next("recover:save-dismiss");
    const afterDismiss = told();
    encEnabled = true;
    const whenSaved = told();
    encEnabled = false;
    const failsAgain = told();
    emit({
      failedSave,
      preservedExactBytes: priorBytes === afterBytes,
      preservedCompleted: loadedPrior.state?.active?.completed ?? null,
      surfacedTitle,
      notices: [untilDismissed, afterDismiss, whenSaved, failsAgain],
    });
    return;
  }

  if (mode === "verified-save-fails") {
    void harness.submit("Complete rows 1-20");
    await settle();
    harness.recordRows(1, 2);
    encEnabled = false;
    let error = "";
    try {
      let clicked = false;
      harness.withGuard((g) => {
        g.read = async () => (clicked ? "frame-after" : "frame-0");
        g.patchMatches = (a, b) => a === b;
        g.movement = null;
        g.delay = async () => {};
        g.access.focus = async () => ({
          window: String(originalWin.window),
          frame: { x: 0, y: 0, width: 1000, height: 800 },
        });
        g.observation = {
          frame: "frame-0",
          map: Promise.resolve([]),
          focus: Promise.resolve({
            window: String(originalWin.window),
            frame: { x: 0, y: 0, w: 1000, h: 1000 },
          }),
        };
      });
      const origClick = require("../app/native").click;
      require("../app/native").click = async () => {
        clicked = true;
        return origClick();
      };
      await harness.runBatch([
        { action: "click", x: 100, y: 100, effect: "none" },
      ]);
      require("../app/native").click = origClick;
    } catch (err) {
      error = err.message;
    }
    encEnabled = true;
    const memCompleted = harness.state().underway?.completed ?? null;
    const diskCompleted =
      harness.state().loaded.state?.active?.completed ?? null;
    emit({
      error,
      failedFlag: harness.state().recoverySaveFailed,
      memCompleted,
      diskCompleted,
    });
    return;
  }

  const switchToSecond = () => {
    liveWindows = [originalWin, secondWin];
    activeWin = secondWin.window;
  };
  const saved = () => {
    const { state } = harness.state().loaded;
    const tasks = [state?.active, ...(state?.paused ?? [])].filter(Boolean);
    return {
      targets: tasks.map((task) => task.target?.handle ?? null),
      tasks: [...tasks, ...(state?.next ?? [])].map(({ text }) => text),
    };
  };
  const notice = () =>
    endedEvents.at(-1)?.notice?.title ?? offers.at(-1)?.title ?? null;

  if (mode.startsWith("switch-")) {
    const pictures = [];
    let captured = 0;
    harness.capture(() => {
      captured++;
      if (mode === "switch-during-picture") switchToSecond();
      return "picture of " + activeWin;
    });
    const switchOnce = async () => {
      if (requests.length || activeWin !== originalWin.window) return;
      await tick();
      switchToSecond();
    };
    if (mode === "switch-during-release") harness.duringRelease(switchOnce);
    if (mode === "switch-during-point") harness.duringPoint(switchOnce);
    harness.next("recover:carry");
    await settle();
    await settle();
    if (mode.endsWith("-picture")) {
      assert.equal(requests.length, 1);
      if (mode === "switch-before-picture") switchToSecond();
      pictures.push(await requests[0].client.frame());
    }
    const asked = requests.length;
    const title = notice();
    const kept = saved();
    // Only a choice of window may go on. “Carry on” by itself asks again.
    void harness.submit("carry on");
    await settle();
    await settle();
    const askedAgain = requests.length;
    harness.duringRelease(async () => {});
    harness.duringPoint(async () => {});
    harness.next("recover:pick:0");
    await settle();
    await settle();
    emit({
      asked,
      pictures,
      captured,
      title,
      kept,
      askedAgain,
      askedAfterPick: requests.length,
      prompt: requests.at(-1)?.text,
      window: String(activeWin),
      savedAfterPick: saved(),
      driverInputs,
    });
    return;
  }

  if (mode === "wait-in-other-window") {
    harness.next("recover:carry");
    await settle();
    switchToSecond();
    // A step that touches nothing must not adopt the window in front.
    await harness.runBatch([{ action: "wait", seconds: 0 }]);
    let error = "";
    await harness
      .runBatch([{ action: "click", x: 100, y: 100, effect: "none" }])
      .catch((e) => (error = e.message));
    emit({ error, driverInputs, kept: saved(), title: notice() });
    return;
  }

  if (mode === "approve-while-switching") {
    harness.next("recover:carry");
    await settle();
    harness.withGuard((guard) => {
      guard.before = async (_step, _check, { onDispatch }) => {
        // The person answers a question, and another window comes forward.
        switchToSecond();
        return { dispatch: () => onDispatch?.("send") };
      };
    });
    let error = "";
    await harness
      .runBatch(
        [{ action: "click", x: 100, y: 100, effect: "send" }],
        false,
        undefined,
        () => {},
      )
      .catch((e) => (error = e.message));
    emit({ error, driverInputs, kept: saved(), title: notice() });
    return;
  }

  if (mode === "finished-then-switch") {
    harness.capture(() => "picture of " + activeWin);
    harness.next("recover:carry");
    await settle();
    const { client } = requests[0];
    client.done("Rows finished");
    await settle();
    switchToSecond();
    const before = endedEvents.length;
    await client.frame();
    emit({
      asked: endedEvents.length - before,
      recovery: !!harness.state().recovery,
    });
    return;
  }

  // Every saved task, in the order it was started.
  const ledger = () => {
    const { state } = harness.state().loaded;
    const entry = (task) => ({
      id: task.id,
      text: task.text,
      completed: task.completed,
      pending: task.pending,
      unverified: task.unverified,
      target: task.target?.handle ?? null,
    });
    return {
      current: state?.active?.text ?? null,
      tasks: [...(state?.paused ?? []), state?.active]
        .filter(Boolean)
        .map(entry),
      next: (state?.next ?? []).map(({ text }) => text),
    };
  };
  const hold = async (data) => {
    emit({ ...data, event: "crash-ready-full" });
    await wait(20_000);
    throw Error("Process was not terminated");
  };
  const fullSeed = /^full-seed-(\d+)(-unsure)?$/.exec(mode);
  if (fullSeed) {
    for (let i = 0; i < Number(fullSeed[1]); i++) {
      void harness.submit("Check shelf " + i);
      await settle();
      harness.recordRows(1, 1 + (i % 3));
      if (i === 4) harness.dispatchSensitive("click", "send", () => {});
    }
    void harness.submit("Complete rows 1-20");
    await settle();
    void harness.submit("After that, send summary report");
    await settle();
    harness.recordRows(1, 10);
    if (fullSeed[2]) harness.dispatchSensitive("click", "send", () => {});
    return hold({ ledger: ledger() });
  }
  if (mode === "full-ledger") {
    emit({ ledger: ledger(), offerTitle: initialOffer?.title ?? null });
    return;
  }
  if (mode.startsWith("full-switch-")) {
    harness.duringRelease(async () => {
      if (!requests.length) switchToSecond();
    });
    harness.next("recover:carry");
    await settle();
    await settle();
    const asked = requests.length;
    const title = notice();
    if (mode === "full-switch-crash")
      return hold({ asked, title, ledger: ledger() });
    if (mode === "full-switch-quit") {
      harness.quit();
      harness.willQuit();
      return emit({ asked, title, ledger: ledger() });
    }
    harness.duringRelease(async () => {});
    if (mode === "full-switch-dismiss") harness.next("recover:dismiss");
    if (mode === "full-switch-pick") harness.next("recover:pick:0");
    // Something else first takes the saved tasks over, without a place to lose.
    if (mode === "full-switch-after")
      void harness.submit("After that, archive the sheet");
    await settle();
    await settle();
    return emit({
      asked,
      title,
      askedAfter: requests.length,
      prompt: requests.at(-1)?.text ?? null,
      noticeAfter: notice(),
      window: String(activeWin),
      driverInputs,
      ledger: ledger(),
    });
  }
  if (mode.startsWith("full-check-")) {
    harness.next("recover:carry");
    await settle();
    const during = ledger();
    if (mode === "full-check-crash") return hold({ ledger: during });
    if (mode === "full-check-fails")
      requests[0].client.error("The connection failed");
    else requests[0].client.done("The invoice shows as sent.");
    requests[0].completion.resolve();
    await settle();
    const after = ledger();
    const button = endedEvents.at(-1)?.notice?.right;
    if (button) harness.next(button.act);
    await settle();
    const closed = ledger();
    void harness.submit("carry on");
    await settle();
    return emit({
      prompts: requests.map(({ text }) => text),
      button,
      during,
      after,
      closed,
      ledger: ledger(),
    });
  }
  if (mode === "full-round-limit") {
    harness.next("recover:carry");
    await settle();
    harness.recordRows(11, 13);
    requests[0].client.error(require("../app/commands").longPause);
    requests[0].completion.resolve();
    await settle();
    await settle();
    return emit({ asked: requests.length, ledger: ledger() });
  }

  if (mode.startsWith("seed-queue-")) {
    void harness.submit("Complete rows 1-20");
    await settle();
    const queued = {
      "seed-queue-one": ["send summary report"],
      "seed-queue-two": ["send summary report", "archive the sheet"],
      "seed-queue-local": ["press enter"],
    }[mode];
    for (const text of queued) {
      void harness.submit("After that, " + text);
      await settle();
    }
    requests.at(-1).client.done("Rows finished");
    // Gone between finishing one task and starting the next.
    process.exit(0);
  }

  const never = () => new Promise(() => {});
  if (mode === "carry-queue-crash") {
    harness.duringRelease(never);
    harness.next("recover:carry");
    await settle();
    assert.equal(requests.length, 0);
    emit({ event: "crash-ready-queue" });
    await wait(20_000);
    throw Error("Process was not terminated");
  }

  if (mode === "advance-queue-crash") {
    void harness.submit("Complete rows 1-20");
    await settle();
    void harness.submit("After that, send summary report");
    await settle();
    void harness.submit("After that, archive the sheet");
    await settle();
    const before = requests.length;
    harness.duringRelease(never);
    requests.at(-1).client.done("Rows finished");
    await settle();
    await settle();
    assert.equal(requests.length, before);
    emit({ event: "crash-ready-queue" });
    await wait(20_000);
    throw Error("Process was not terminated");
  }

  const corrections = {
    "correct-crash": "No, only rows 1-15",
    "correct-local-crash": "and keep scrolling",
  };
  if (corrections[mode]) {
    void harness.submit("Complete rows 1-20");
    await settle();
    harness.recordRows(1, 10);
    harness.duringRelease(never);
    void harness.submit(corrections[mode]);
    await settle();
    assert.equal(requests.length, 1);
    emit({ event: "crash-ready-corrected" });
    await wait(20_000);
    throw Error("Process was not terminated");
  }

  if (mode === "local-step-crash") {
    require("../app/native").press = async (keyName) => {
      recordFixture({ kind: "press", keyName });
      emit({ event: "crash-ready-local", requests: requests.length });
      await never();
    };
    harness.next("recover:carry");
    await wait(20_000);
    throw Error("Process was not terminated");
  }

  if (mode === "read-saved") {
    emit({
      ...saved(),
      completed: harness.state().loaded.state?.active?.completed ?? null,
      offerTitle: initialOffer?.title ?? null,
    });
    return;
  }

  if (mode === "run-queue") {
    harness.next("recover:carry");
    for (let i = 0; i < 5; i++) {
      await settle();
      const request = requests[i];
      if (!request) break;
      request.client.done("Finished");
      request.completion.resolve();
    }
    await settle();
    emit({
      prompts: requests.map(({ text }) => text),
      taskFileExists: harness.state().taskFileExists,
    });
    return;
  }

  if (mode === "carry-queue-save-fails") {
    const file = path.join(dir, "tasks.json");
    const before = fs.readFileSync(file, "utf8");
    encEnabled = false;
    harness.next("recover:carry");
    await settle();
    await settle();
    const asked = requests.length;
    const ended = JSON.stringify(endedEvents.at(-1) ?? null);
    const preserved = fs.readFileSync(file, "utf8") === before;
    encEnabled = true;
    const kept = saved();
    harness.next("carry");
    await settle();
    await settle();
    emit({
      asked,
      ended,
      preserved,
      kept,
      askedAfterCarry: requests.length,
      prompt: requests.at(-1)?.text,
      savedAfterCarry: saved(),
    });
    return;
  }

  if (mode === "revalidate-target-before-input") {
    harness.next("recover:carry");
    await settle();
    assert.equal(requests.length, 1);
    // Switch live active window after recovery accepted target, before input.
    liveWindows = [originalWin, secondWin];
    activeWin = secondWin.window;
    let error = "";
    try {
      await harness.runBatch([
        { action: "click", x: 100, y: 100, effect: "none" },
      ]);
    } catch (err) {
      error = err.message;
    }
    emit({
      error,
      driverInputs,
      activeWin: String(activeWin),
      kept: saved(),
      title: notice(),
    });
    return;
  }

  if (mode === "quit-ordering-will-quit-done") {
    const p = harness.submit("Complete rows 1-20");
    await settle();
    harness.recordRows(1, 3);
    closeHook = (client) => client.done("All done");
    harness.quit();
    harness.willQuit();
    requests[0].completion.resolve();
    await p;
    const loaded = harness.state().loaded;
    emit({
      status: loaded.status,
      completed: loaded.state?.active?.completed ?? null,
    });
    return;
  }

  if (mode === "quit-ordering-will-quit-error-empty") {
    const p = harness.submit("Complete rows 1-20");
    await settle();
    harness.recordRows(1, 3);
    closeHook = (client) => client.error("");
    harness.quit();
    harness.willQuit();
    requests[0].completion.resolve();
    await p;
    const loaded = harness.state().loaded;
    emit({
      status: loaded.status,
      completed: loaded.state?.active?.completed ?? null,
    });
    return;
  }

  if (mode === "quit-ordering-bar-closed-first") {
    const p = harness.submit("Complete rows 1-20");
    await settle();
    harness.recordRows(1, 3);
    closeHook = (client) => client.error("");
    harness.cleanup();
    harness.quit();
    requests[0].completion.resolve();
    await p;
    const loaded = harness.state().loaded;
    emit({
      status: loaded.status,
      completed: loaded.state?.active?.completed ?? null,
    });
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

  // Typed words. Requests to the AI only settle when the test finishes them.
  const say = async (text) => {
    void harness.submit(text);
    await settle();
    await settle();
  };
  const texts = (items) => items.map((item) => item.text);
  const view = () => {
    const { underway, paused, next, busy, recovery } = harness.tasks();
    const now = recovery ?? { active: underway, paused, next };
    return {
      current: (recovery ? now.active : underway)?.text ?? null,
      paused: texts(now.paused),
      queued: texts(now.next),
      busy,
    };
  };
  const everything = () => {
    const { recovery } = harness.tasks();
    const now = recovery ?? harness.tasks();
    const task = (item) =>
      item && {
        id: item.id,
        text: item.text,
        completed: item.completed,
        unverified: item.unverified,
        target: item.target?.handle ?? null,
        pid: item.target?.pid ?? null,
      };
    return {
      current: task(recovery ? recovery.active : now.underway) ?? null,
      paused: now.paused.map(task),
      queued: now.next.map(({ id, text, after }) => ({ id, text, after })),
    };
  };
  const untouched = async (text) => {
    const before = [view(), requests.length, driverInputs];
    await say(text);
    assert.deepStrictEqual(
      [view(), requests.length, driverInputs],
      before,
      text,
    );
    return listings.at(-1)?.text;
  };
  // Stops the process the way “Quit” does, with the last request unfinished.
  const leave = (result) => {
    harness.quit();
    requests.at(-1)?.client.error("Paused · Quit");
    requests.at(-1)?.completion.resolve();
    emit(result);
  };
  const lastRequest = () => requests.at(-1).text;

  if (mode === "named-seed") {
    await say("Tidy the photo folder");
    harness.recordRows(1, 3);
    await say("Draft the quarterly report");
    harness.recordRows(4, 5);
    await say("Queue send a summary email after the report");
    const queued = view();
    await say("Resume the photo folder");
    const resumed = view();
    const prompt = lastRequest();
    harness.recordRows(6, 7);
    leave({ queued, resumed, prompt, saved: everything() });
    return;
  }

  if (mode === "named-reopen") {
    const loaded = everything();
    await say("Go back to the quarterly report");
    const resumed = everything();
    const prompt = lastRequest();
    await finishRequest(0, "Report drafted");
    await settle();
    await settle();
    emit({
      startupRequests,
      loaded,
      resumed,
      prompt,
      ran: requests.map((request) => request.text),
      after: view(),
    });
    return;
  }

  if (mode === "named-reopen-window") {
    const before = view();
    await say("Resume the quarterly report");
    emit({
      startupRequests,
      requests: requests.length,
      driverInputs,
      title: offers.at(-1)?.title,
      unchanged: JSON.stringify(view()) === JSON.stringify(before),
    });
    return;
  }

  if (mode === "named-reopen-connection") {
    const before = view();
    await say("Resume the quarterly report");
    emit({
      requests: requests.length,
      driverInputs,
      message: listings.at(-1)?.text,
      unchanged: JSON.stringify(view()) === JSON.stringify(before),
    });
    return;
  }

  // Invoices wait, reports are under way, and the email waits for invoices.
  const ready = async (event, data) => {
    emit({ ...data, event });
    await wait(20_000);
    throw Error("Process was not terminated");
  };
  const waitsOnInvoices = async () => {
    await say("Send the invoices");
    harness.recordRows(1, 3);
    await say("Draft the quarterly report");
    harness.recordRows(4, 5);
    await say("Queue email Sam after invoices");
    harness.duringRelease(() => new Promise(() => {}));
  };
  if (mode === "named-switch-crash" || mode === "named-switch-quit") {
    await waitsOnInvoices();
    const before = everything();
    const count = requests.length;
    await say("Resume invoices");
    assert.equal(requests.length, count, "The switch is still under way");
    if (mode === "named-switch-crash")
      return ready("crash-ready-switch", { before });
    leave({ before });
    return;
  }
  if (mode === "named-switch-save-fails") {
    await waitsOnInvoices();
    const before = everything();
    encEnabled = false;
    await say("Resume invoices");
    return ready("crash-ready-switch", { before });
  }
  if (mode === "named-switch-full") {
    for (let i = 1; i <= 21; i++) await say("Check shelf " + i);
    const before = everything();
    harness.duringRelease(() => new Promise(() => {}));
    await say("Resume shelf 3");
    return ready("crash-ready-switch", { before });
  }
  if (mode === "named-switch-again") {
    const before = everything();
    harness.duringRelease(() => new Promise(() => {}));
    await say("Resume the quarterly report");
    return ready("crash-ready-switch", { before });
  }
  if (mode === "named-loaded") {
    emit({ startupRequests, ...everything() });
    return;
  }

  if (mode === "named-invoices-seed") {
    await say("Send the invoices");
    harness.recordRows(1, 3);
    leave({ saved: everything() });
    return;
  }
  if (mode === "named-reopen-unrelated") {
    liveWindows = [
      { ...secondWin, file: "other.exe", exePath: "C:\\other\\other.exe" },
    ];
    activeWin = secondWin.window;
    await say("Queue draft summary after invoices");
    await say("Resume invoices");
    await settle();
    emit({
      requests: requests.length,
      driverInputs,
      title: offers.at(-1)?.title ?? null,
      saved: harness.state().loaded.state,
      after: everything(),
    });
    return;
  }

  if (mode === "rename-seed") {
    await say("Send the invoices");
    harness.recordRows(1, 3);
    await say("Draft the quarterly report");
    await say("Queue email Sam after invoices");
    await say("Queue file the receipts after the email");
    const before = everything();
    const count = requests.length;
    const said = [];
    for (const text of [
      "Rename the invoices task to June billing",
      "Rename the email task to Tell Sam",
      "Rename this task to Report",
      "Rename the tax task to Billing",
      "Rename the invoices task to ??",
      "Rename the invoices task to " + "very long title ".repeat(9),
      "Rename the very long title task to June billing",
    ]) {
      await say(text);
      said.push(listings.at(-1).text);
    }
    await say("Show tasks");
    const asked = requests.length - count;
    const list = listings.at(-1).text;
    return ready("crash-ready-rename", {
      before,
      said,
      asked,
      list,
      busy: view().busy,
      after: everything(),
    });
  }
  if (mode === "rename-reopen") {
    await say("Show tasks");
    const list = listings.at(-1).text;
    const loaded = everything();
    await say("Rename the report task to Quarterly");
    const renamed = listings.at(-1).text;
    const asked = requests.length;
    const saved = harness.state().loaded.state;
    await say("Resume June billing");
    const prompt = lastRequest();
    // What waits for it still does, under its own title.
    await finishRequest(0, "Invoices sent");
    await settle();
    await settle();
    await say("Show tasks");
    emit({
      list,
      loaded,
      renamed,
      asked,
      saved,
      prompt,
      next: lastRequest(),
      running: listings.at(-1).text,
      current: everything().current,
    });
    return;
  }
  if (mode === "rename-save-fails") {
    await say("Send the invoices");
    await say("Draft the quarterly report");
    encEnabled = false;
    await say("Rename the invoices task to June billing");
    const said = listings.at(-1).text;
    await say("Show tasks");
    emit({ said, list: listings.at(-1).text });
    return;
  }

  if (mode === "named-other-instead") {
    liveWindows = [
      { ...secondWin, file: "other.exe", exePath: "C:\\other\\other.exe" },
    ];
    activeWin = secondWin.window;
    const before = everything();
    await say("Queue water the plants after the photo folder");
    await say("Resume the photo folder");
    const title = offers.at(-1)?.title ?? null;
    const asked = requests.length;
    await say("Show tasks");
    const list = listings.at(-1).text;
    liveWindows = [originalWin];
    activeWin = originalWin.window;
    await say("Resume the quarterly report");
    emit({
      before,
      title,
      asked,
      list,
      requests: requests.length,
      prompt: lastRequest(),
      after: everything(),
      saved: harness.state().loaded.state,
    });
    return;
  }

  if (mode === "named-position" || mode === "named-position-queue") {
    await say("Prepare June invoices");
    await say("Tidy the photo folder");
    await say("Prepare June invoices");
    await say("Prepare May invoices");
    await say("Plan the week");
    const ids = harness.tasks().paused.map((task) => task.id);
    const queue = mode === "named-position-queue";
    const asked = await untouched(
      queue ? "Queue email Sam after invoices" : "Resume invoices",
    );
    const missing = await untouched("the fourth one");
    await say("the second one");
    emit({ ids, asked, missing, after: everything() });
    return;
  }

  if (mode === "named-missing") {
    const words = [
      "Queue email Sam after reports",
      "Queue email Sam after the reports task",
      "Queue this after reports",
    ];
    const idle = [];
    for (const text of words) idle.push(await untouched(text));
    await say("Tidy the photo folder");
    const current = harness.tasks().underway.id;
    const busy = [];
    for (const text of words) busy.push(await untouched(text));
    await say("Queue email Sam after that");
    const { next } = harness.tasks();
    const queued = next.map(({ text, after }) => ({ text, after }));
    const before = requests.length;
    await say("Resume the video");
    emit({
      idle,
      busy,
      current,
      queued,
      requestsBefore: before,
      ordinary: lastRequest(),
    });
    return;
  }

  if (mode === "named-duplicate") {
    await say("Send the invoices");
    await say("Tidy the photo folder");
    await say("Send the invoices");
    await say("Plan the week");
    const ids = harness.tasks().paused.map((task) => task.id);
    const asked = await untouched("Resume invoices");
    const missing = await untouched("Resume the tax task");
    await untouched("Resume invoices");
    const again = await untouched("number 7");
    await say("number 2");
    const chosen = {
      current: harness.tasks().underway.id,
      paused: harness.tasks().paused.map((task) => task.id),
      planned: view().paused.at(-1),
    };
    // Words that fit no task are ordinary requests.
    const ordinary = [];
    for (const text of ["Resume the video", "Continue with the next page"]) {
      await say(text);
      ordinary.push(lastRequest());
    }
    // Spoken, after the microphone took over.
    harness.takeOver();
    const { client } = requests.at(-1);
    const count = requests.length;
    const spoken = client.workflow("Hey TB, resume the invoices.");
    client.done(spoken);
    await settle();
    await say("the first one");
    emit({
      ids,
      asked,
      missing,
      again,
      chosen,
      ordinary,
      spoken,
      spokenRequests: requests.length - count,
      current: harness.tasks().underway.id,
    });
    return;
  }

  if (mode === "named-stale") {
    await say("Send the invoices");
    await say("Tidy the photo folder");
    await say("Send the invoices");
    await say("Plan the week");
    await say("Resume invoices");
    // Finishing goes back to the latest paused task by itself.
    await finishRequest(requests.length - 1, "Done");
    await wait(1800);
    await settle();
    const returned = view();
    const count = requests.length;
    const gone = await untouched("number 1");
    const sent = requests.length - count;
    await say("Resume invoices");
    await finishRequest(requests.length - 1, "Which folder, 1 or 2?");
    await say("2");
    emit({ returned, gone, sent, answer: lastRequest() });
    return;
  }

  if (mode === "named-spoken") {
    await say("Tidy the photo folder");
    await say("Draft the quarterly report");
    await say("Never mind");
    const dropped = view();
    const count = requests.length;
    const client = harness.connect();
    const answer = client.workflow("Hey TB, resume the photo folder.");
    client.done(answer);
    await settle();
    await settle();
    emit({
      dropped,
      answer,
      requests: requests.length - count,
      prompt: lastRequest(),
      after: view(),
    });
    return;
  }

  if (mode === "named-window") {
    await say("Tidy the photo folder");
    await say("Draft the quarterly report");
    liveWindows = [secondWin];
    activeWin = secondWin.window;
    const count = requests.length;
    await say("Resume the photo folder");
    emit({
      requests: requests.length - count,
      driverInputs,
      end: ends.at(-1),
      after: view(),
    });
    return;
  }

  if (mode === "named-connection") {
    await say("Tidy the photo folder");
    await say("Draft the quarterly report");
    modelName = "other-model";
    const message = await untouched("Resume the photo folder");
    emit({ message, after: view() });
    return;
  }

  if (mode === "named-uncertain-seed") {
    await say("Send the final invoice");
    harness.dispatchSensitive("click", "send", () => {
      recordFixture({ kind: "send", target: "invoice" });
    });
    await say("Tidy the photo folder");
    leave({});
    return;
  }

  if (mode === "named-uncertain-reopen") {
    await say("Resume the final invoice");
    const prompt = lastRequest();
    let blocked = false;
    try {
      await harness.runBatch([
        { action: "click", x: 10, y: 10, effect: "send" },
      ]);
    } catch (error) {
      blocked = /Look again only checks the result/.test(error.message);
    }
    await finishRequest(0, "The invoice is still a draft.");
    emit({
      prompt,
      blocked,
      driverInputs,
      requests: requests.length,
      after: everything(),
    });
    return;
  }

  const shelves = async () => {
    for (let i = 1; i <= 20; i++) await say("Check shelf " + i);
  };

  if (mode === "named-full-seed") {
    await shelves();
    await say("Check shelf 21");
    const full = view();
    const refused = await untouched("Water the plants");
    harness.takeOver();
    const { client } = requests.at(-1);
    const before = view();
    const spoken = client.workflow("Water the plants");
    client.done(spoken);
    await settle();
    assert.deepStrictEqual(view(), before, "spoken");
    await say("Resume shelf 3");
    leave({ full, refused, spoken, swapped: view() });
    return;
  }

  if (mode === "named-full-reopen") {
    const loaded = view();
    await say("Water the plants");
    const refused = listings.at(-1)?.text;
    const kept = view();
    const count = requests.length;
    await say("Resume shelf 5");
    leave({ loaded, refused, kept, count, swapped: view() });
    return;
  }

  if (mode === "named-full-uncertain-seed") {
    await shelves();
    await say("Send the final invoice");
    harness.dispatchSensitive("click", "send", () => {
      recordFixture({ kind: "send", target: "invoice" });
    });
    leave({});
    return;
  }

  if (mode === "named-full-uncertain-reopen") {
    harness.next("recover:carry");
    await settle();
    const refused = await untouched("Water the plants");
    await finishRequest(0, "The invoice is still a draft.");
    const notice = ends.at(-1);
    harness.next(notice.notice.right.act);
    await settle();
    leave({ refused, driverInputs, after: view() });
    return;
  }

  if (mode === "named-queue-full") {
    await say("Draft the quarterly report");
    for (let i = 1; i <= 20; i++) await say("After that, file box " + i);
    const full = view();
    await say("After that, file box 21");
    const first = listings.at(-1)?.text;
    const kept = view();
    await say("Queue file box 22 after the report");
    emit({ full, first, second: listings.at(-1)?.text, kept, after: view() });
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

  test("forced termination after a visible change still treats the send as uncertain", async (t) => {
    const dir = makeDir(t);
    await runAndKill(dir, "seed-crash-visible", "crash-ready-visible");
    const sends = () => readFixture(dir).filter((e) => e.kind === "send");
    assert.equal(sends().length, 1, "Fixture must record Send exactly once");

    const recovered = await runWorker(dir, "resume-after-crash-visible");
    assert.equal(sends().length, 1, "Recovery must never repeat the send");
    assert.equal(recovered.code, 0, recovered.stderr);
    const result = recovered.lines.at(-1);
    assert.equal(result.startupRequests, 0);
    assert.equal(result.startupInputs, 0);
    assert.equal(result.offerTitle, "Check your last action first");
    assert.match(result.firstPrompt, /without taking any action/i);
    assert.match(result.firstPrompt, /click \/ send \/ visible change/);
    assert.match(result.firstTry, /Look again only checks the result/);
    assert.equal(result.checkedTitle, "Check your last action first");
    assert.match(result.secondPrompt, /without taking any action/i);
    assert.match(result.secondTry, /Look again only checks the result/);

    // Only the person's own “carry on” after that check settles it.
    assert.equal(result.readOnly, false);
    assert.match(result.confirmedPrompt, /^Carry on with this request/);
    assert.match(
      result.confirmedPrompt,
      /click \/ send \/ checked by the person/,
    );
    assert.match(result.confirmedPrompt, /never repeat them/i);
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

  test("going back to a task allows a new title but not another process", async (t) => {
    const renamed = await runWorker(makeDir(t), "return-new-title");
    assert.equal(renamed.code, 0, renamed.stderr);
    assert.equal(renamed.lines.at(-1).requests, 3);
    assert.match(renamed.lines.at(-1).prompt, /Complete rows 1-20/);

    const replaced = await runWorker(makeDir(t), "return-new-process");
    assert.equal(replaced.code, 0, replaced.stderr);
    assert.equal(replaced.lines.at(-1).requests, 2);
    assert.match(replaced.lines.at(-1).ended, /The target changed/);
  });

  test("a saved task resumed after other work goes back to its own window", async (t) => {
    const dir = makeDir(t);
    await runAndKill(dir, "seed-crash-confirmed", "crash-ready-confirmed");
    const run = await runWorker(dir, "later-same-window");
    assert.equal(run.code, 0, run.stderr);
    const result = run.lines.at(-1);
    assert.equal(result.window, "901");
    assert.equal(result.requests, 2);
    assert.match(result.prompt, /Complete rows 1-20/);
  });

  test("a saved task resumed after other work asks when its window changed", async (t) => {
    const dir = makeDir(t);
    await runAndKill(dir, "seed-crash-confirmed", "crash-ready-confirmed");
    const run = await runWorker(dir, "later-changed-window");
    assert.equal(run.code, 0, run.stderr);
    const result = run.lines.at(-1);
    assert.equal(result.requests, 1, "No AI may see the wrong window");
    assert.equal(result.inputs, 0);
    assert.equal(result.title, "Which window should TB use?");
    assert.equal(result.paused, 1);
    assert.equal(result.saved, true);
    // Dismissing that question ends this task only.
    assert.equal(result.pausedAfter, 0);
    assert.equal(result.savedAfter, false);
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

  async function result(dir, mode) {
    const run = await runWorker(dir, mode);
    assert.equal(run.code, 0, run.stderr);
    return run.lines.at(-1);
  }
  const shelf = (...numbers) => numbers.map((n) => "Check shelf " + n);
  const to = (last, first = 1) =>
    shelf(...Array.from({ length: last - first + 1 }, (_, i) => first + i));

  test("resume by name, quit and reopen keep the choice, order, targets and progress", async (t) => {
    const dir = makeDir(t);
    const first = await result(dir, "named-seed");
    assert.deepEqual(first.queued.queued, ["send a summary email"]);
    assert.equal(first.resumed.current, "Tidy the photo folder");
    assert.deepEqual(first.resumed.paused, ["Draft the quarterly report"]);
    assert.match(first.prompt, /Tidy the photo folder$/);
    const { current, paused, queued } = first.saved;
    assert.equal(current.completed, 5);
    assert.equal(paused[0].completed, 2);
    assert.equal(current.target, "901");
    assert.equal(paused[0].target, "901");
    assert.equal(queued[0].after, paused[0].id);

    const second = await result(dir, "named-reopen");
    assert.equal(second.startupRequests, 0);
    assert.deepEqual(second.loaded, first.saved);
    assert.equal(second.resumed.current.id, paused[0].id);
    assert.equal(second.resumed.current.completed, 2);
    assert.deepEqual(
      second.resumed.paused.map((task) => [task.id, task.completed]),
      [[current.id, 5]],
    );
    assert.deepEqual(second.resumed.queued, queued);
    assert.match(second.prompt, /Draft the quarterly report$/);
    // The queued work runs once the named task is done.
    assert.equal(second.ran[1], "send a summary email");
    assert.deepEqual(second.after.paused, ["Tidy the photo folder"]);
  });

  test("resume by name after a restart keeps the window and connection checks", async (t) => {
    for (const [mode, shown, expected] of [
      ["named-reopen-window", "title", /window|Target/],
      ["named-reopen-connection", "message", /different AI or model/],
    ]) {
      const dir = makeDir(t);
      await result(dir, "named-seed");
      const second = await result(dir, mode);
      assert.equal(second.requests, 0, mode);
      assert.equal(second.driverInputs, 0, mode);
      assert.match(second[shown], expected);
      assert.equal(second.unchanged, true, mode);
    }
  });

  test("two tasks with one name are listed, never guessed", async (t) => {
    const run = await result(makeDir(t), "named-duplicate");
    const [older, , newer] = run.ids;
    assert.match(run.asked, /Send the invoices \(1\)/);
    assert.match(run.asked, /Send the invoices \(2\)/);
    assert.match(run.missing, /No paused task matches “tax”/);
    assert.match(run.again, /Send the invoices \(2\)/);
    assert.equal(run.chosen.current, older);
    assert.deepEqual(run.chosen.paused.slice(1, 2), [newer]);
    assert.equal(run.chosen.paused.length, 3);
    assert.equal(run.chosen.planned, "Plan the week");
    assert.deepEqual(run.ordinary, [
      "Resume the video",
      "Continue with the next page",
    ]);
    assert.match(run.spoken, /Send the invoices \(1\)/);
    assert.equal(run.spokenRequests, 1);
  });

  const switched = async (dir, before, chosen, held) => {
    const after = await result(dir, "named-loaded");
    assert.equal(after.startupRequests, 0);
    const all = [before.current, ...before.paused];
    const one = (text) => all.find((task) => task.text === text);
    assert.deepEqual(after.current, one(chosen));
    assert.deepEqual(after.paused, held.map(one));
    assert.deepEqual(after.queued, before.queued);
  };
  for (const end of ["crash", "quit"])
    test(`a ${end} while TB switches to a named task keeps each task once`, async (t) => {
      const dir = makeDir(t);
      const mode = "named-switch-" + end;
      const { before } =
        end === "quit"
          ? await result(dir, mode)
          : (await runAndKill(dir, mode, "crash-ready-switch")).lines.at(-1);
      assert.equal(before.current.completed, 2);
      assert.equal(before.paused[0].completed, 3);
      assert.equal(before.queued[0].after, before.paused[0].id);
      await switched(dir, before, "Send the invoices", [
        "Draft the quarterly report",
      ]);
      if (end === "quit") return;
      // The same after a restart, back to the other one.
      await runAndKill(dir, "named-switch-again", "crash-ready-switch");
      await switched(dir, before, "Draft the quarterly report", [
        "Send the invoices",
      ]);
    });

  test("a switch to a named task that can’t be saved leaves the last record", async (t) => {
    const dir = makeDir(t);
    const { lines } = await runAndKill(
      dir,
      "named-switch-save-fails",
      "crash-ready-switch",
    );
    await switched(dir, lines.at(-1).before, "Draft the quarterly report", [
      "Send the invoices",
    ]);
  });

  test("a crash while TB switches with a full paused list keeps all 21", async (t) => {
    const dir = makeDir(t);
    const { lines } = await runAndKill(
      dir,
      "named-switch-full",
      "crash-ready-switch",
    );
    await switched(dir, lines.at(-1).before, "Check shelf 3", [
      ...to(2),
      ...to(21, 4),
    ]);
  });

  test("a saved task resumed by name after another command still finds its own window", async (t) => {
    const dir = makeDir(t);
    const { saved } = await result(dir, "named-invoices-seed");
    const run = await result(dir, "named-reopen-unrelated");
    assert.equal(run.requests, 0, "No AI may be asked about another window");
    assert.equal(run.driverInputs, 0);
    assert.equal(run.title, "Target window not found");
    const kept = [run.saved.active, ...run.saved.paused].filter(Boolean);
    assert.deepEqual(
      kept.map((task) => [task.id, task.completed, task.target.handle]),
      [[saved.current.id, 3, "901"]],
    );
    assert.deepEqual(
      run.saved.next.map(({ text, after }) => [text, after]),
      [["draft summary", saved.current.id]],
    );
  });

  test("a title changes only the name, and survives a crash and a resume", async (t) => {
    const dir = makeDir(t);
    const { lines } = await runAndKill(
      dir,
      "rename-seed",
      "crash-ready-rename",
    );
    const first = lines.at(-1);
    const names = (list) =>
      [...list.matchAll(/^- \*\*(.+?)\*\* · /gm)].map((match) => match[1]);
    assert.equal(first.asked, 0);
    assert.equal(first.busy, true, "The work under way goes on");
    assert.deepEqual(first.after, first.before, "Only the titles changed");
    assert.match(
      first.said[0],
      /Renamed “Send the invoices” to “June billing”/,
    );
    assert.match(first.said[3], /No unfinished task matches “tax”/);
    assert.match(first.said[4], /Say the new title/);
    assert(first.said[5].length < 120);
    const renamed = ["Report", "June billing", "Tell Sam", "File the receipts"];
    assert.deepEqual(names(first.list), renamed);

    const second = await result(dir, "rename-reopen");
    assert.deepEqual(names(second.list), renamed);
    assert.deepEqual(second.loaded, first.before);
    assert.match(second.renamed, /to “Quarterly”/);
    assert.equal(second.asked, 0);
    assert.deepEqual(
      second.saved.paused.map(({ id, text, name }) => [id, text, name]),
      [
        [first.before.paused[0].id, "Send the invoices", "June billing"],
        [first.before.current.id, "Draft the quarterly report", "Quarterly"],
      ],
    );
    assert.deepEqual(
      second.saved.next.map(({ after }) => after),
      first.before.queued.map(({ after }) => after),
    );
    // The AI gets what the person asked for, never the title.
    assert.match(second.prompt, /Send the invoices$/);
    assert.doesNotMatch(second.prompt, /June billing/);
    assert.equal(second.next, "email Sam");
    assert.equal(second.current.id, first.before.queued[0].id);
    assert.equal(names(second.running)[0], "Tell Sam");
  });

  test("a title that can’t be saved isn’t shown as changed", async (t) => {
    const run = await result(makeDir(t), "rename-save-fails");
    assert.match(run.said, /couldn’t save/);
    assert.doesNotMatch(run.list, /June billing/);
  });

  test("another task can be picked while TB asks for a window, and none is lost", async (t) => {
    const dir = makeDir(t);
    await result(dir, "named-seed");
    const run = await result(dir, "named-other-instead");
    const { current, paused, queued } = run.before;
    assert.equal(run.title, "Target window not found");
    assert.equal(run.asked, 0);
    assert.doesNotMatch(run.list, /Saved before TB closed/);
    assert.equal(run.requests, 1);
    assert.match(run.prompt, /Draft the quarterly report$/);
    assert.deepEqual(run.after.current, paused[0]);
    assert.deepEqual(run.after.paused, [current]);
    assert.equal(run.saved.active.id, paused[0].id);
    assert.deepEqual(
      run.saved.paused.map(({ id }) => id),
      [current.id],
    );
    assert.deepEqual(
      run.saved.next.map(({ text, after }) => [text, after]),
      [
        [queued[0].text, paused[0].id],
        ["water the plants", current.id],
      ],
    );
  });

  test("“the second one” is the second in the list, whatever the names", async (t) => {
    for (const mode of ["named-position", "named-position-queue"]) {
      const run = await result(makeDir(t), mode);
      const rows = run.asked.match(/\*\*.+?\*\*/g);
      assert.deepEqual(rows, [
        "**Prepare May invoices**",
        "**Prepare June invoices (1)**",
        "**Prepare June invoices (2)**",
      ]);
      assert.match(run.missing, /Prepare June invoices \(2\)/);
      const newerJune = run.ids[2];
      if (mode === "named-position")
        assert.equal(run.after.current.id, newerJune);
      else
        assert.deepEqual(
          run.after.queued.map(({ text, after }) => [text, after]),
          [["email Sam", newerJune]],
        );
    }
  });

  test("queueing after a task that isn’t there stays with TB", async (t) => {
    const run = await result(makeDir(t), "named-missing");
    for (const said of [...run.idle, ...run.busy])
      assert.match(said, /No unfinished task matches “reports”/);
    assert.deepEqual(run.queued, [{ text: "email Sam", after: run.current }]);
    assert.equal(run.requestsBefore, 1);
    assert.equal(run.ordinary, "Resume the video");
  });

  test("a choice that no longer holds is refused, and a question keeps its answer", async (t) => {
    const run = await result(makeDir(t), "named-stale");
    assert.equal(run.returned.current, "Send the invoices");
    assert.equal(run.sent, 0);
    assert.match(run.gone, /isn’t waiting any more/);
    assert.equal(run.answer, "2");
  });

  test("a spoken name resumes that task", async (t) => {
    const run = await result(makeDir(t), "named-spoken");
    assert.equal(run.dropped.current, null);
    assert.deepEqual(run.dropped.paused, ["Tidy the photo folder"]);
    assert.equal(run.answer, "OK");
    assert.equal(run.requests, 1);
    assert.match(run.prompt, /Tidy the photo folder$/);
    assert.equal(run.after.current, "Tidy the photo folder");
    assert.deepEqual(run.after.paused, []);
  });

  test("resume by name in a changed window pauses without input", async (t) => {
    const run = await result(makeDir(t), "named-window");
    assert.equal(run.requests, 0);
    assert.equal(run.driverInputs, 0);
    assert.equal(run.end.kind, "paused");
    assert.match(run.end.text, /target changed/);
    assert.equal(run.after.current, "Draft the quarterly report");
    assert.deepEqual(run.after.paused, ["Tidy the photo folder"]);
  });

  test("resume by name on another connection says so and changes nothing", async (t) => {
    const run = await result(makeDir(t), "named-connection");
    assert.match(run.message, /different AI or model/);
    assert.equal(run.after.current, "Draft the quarterly report");
    assert.equal(run.after.busy, true);
  });

  test("a recovered uncertain task resumed by name is only checked", async (t) => {
    const dir = makeDir(t);
    await result(dir, "named-uncertain-seed");
    const run = await result(dir, "named-uncertain-reopen");
    assert.match(run.prompt, /without taking any action/);
    assert.equal(run.blocked, true);
    assert.equal(run.driverInputs, 0);
    assert.equal(run.requests, 1);
    assert.deepEqual(
      run.after.paused.map((task) => [task.text, task.unverified]),
      [
        ["Tidy the photo folder", 0],
        ["Send the final invoice", 1],
      ],
    );
  });

  test("a full paused list refuses new work and keeps everything", async (t) => {
    const dir = makeDir(t);
    const first = await result(dir, "named-full-seed");
    assert.deepEqual(first.full.paused, to(20));
    assert.equal(first.full.current, "Check shelf 21");
    assert.match(first.refused, /20 paused tasks/);
    assert.match(first.spoken, /20 paused tasks/);
    assert.equal(first.swapped.current, "Check shelf 3");
    assert.deepEqual(first.swapped.paused, [...to(2), ...to(21, 4)]);

    const second = await result(dir, "named-full-reopen");
    assert.deepEqual(second.loaded.paused, first.swapped.paused);
    assert.match(second.refused, /20 paused tasks/);
    assert.equal(second.count, 0);
    assert.equal(second.kept.current, "Check shelf 3");
    assert.deepEqual(second.kept.paused, first.swapped.paused);
    assert.equal(second.swapped.current, "Check shelf 5");
    assert.equal(second.swapped.paused.length, 20);
    assert.equal(second.swapped.paused.at(-1), "Check shelf 3");
  });

  test("checking an uncertain task with a full paused list drops nothing", async (t) => {
    const dir = makeDir(t);
    await result(dir, "named-full-uncertain-seed");
    const run = await result(dir, "named-full-uncertain-reopen");
    assert.match(run.refused, /20 paused tasks/);
    assert.equal(run.driverInputs, 0);
    assert.equal(run.after.current, "Send the final invoice");
    assert.deepEqual(run.after.paused, to(20));
  });

  test("a full queue refuses the new task and keeps everything", async (t) => {
    const run = await result(makeDir(t), "named-queue-full");
    assert.equal(run.full.queued.length, 20);
    assert.match(run.first, /20 queued tasks/);
    assert.match(run.second, /20 queued tasks/);
    assert.deepEqual(run.kept.queued, run.full.queued);
    assert.deepEqual(run.after.queued, run.full.queued);
    assert.equal(run.after.current, "Draft the quarterly report");
  });
  test("unreadable checkpoint blocks new tasks until explicitly dismissed so saves stay active", async (t) => {
    const dir = makeDir(t);
    fs.writeFileSync(path.join(dir, "tasks.json"), "{corrupt");

    const run = await runWorker(dir, "unreadable-submit-blocked");
    assert.equal(run.code, 0, run.stderr);
    const result = run.lines.at(-1);
    assert.equal(result.afterBlockedSubmit.requestsStarted, 0);
    assert.equal(
      result.afterBlockedSubmit.noticeTitle,
      "Couldn’t restore last task",
    );
    assert.equal(result.afterBlockedSubmit.recoveryStatus, "unreadable");
    assert.equal(result.afterDismiss.recoveryStatus, null);
    assert.equal(result.afterDismiss.taskFileExists, false);
    assert.equal(result.afterNewTaskSave.ok, true);
  });

  test("failed checkpoint writes preserve last valid checkpoint and surface a warning", async (t) => {
    const dir = makeDir(t);
    const run = await runWorker(dir, "save-failure-surfaced");
    assert.equal(run.code, 0, run.stderr);
    const result = run.lines.at(-1);
    assert.equal(result.failedSave, true);
    assert.equal(result.preservedExactBytes, true);
    assert.equal(result.preservedCompleted, 5);
    assert.equal(result.surfacedTitle, "Couldn’t save task checkpoint");
    // Dismissed once, it stays away until saving works and then fails again.
    assert.deepEqual(result.notices, [true, false, false, true]);
  });

  test("save failure when confirming progress preserves checkpoint state and pauses", async (t) => {
    const dir = makeDir(t);
    const run = await runWorker(dir, "verified-save-fails");
    assert.equal(run.code, 0, run.stderr);
    const result = run.lines.at(-1);
    assert.match(result.error, /Couldn’t save the task checkpoint/);
    assert.equal(result.failedFlag, true);
    assert.equal(result.memCompleted, 2);
    assert.equal(result.diskCompleted, 2);
  });

  test("recovery revalidates live target before sending input after the AI responds", async (t) => {
    const dir = makeDir(t);
    const first = await runWorker(dir, "seed-quit");
    assert.equal(first.code, 0, first.stderr);

    const run = await runWorker(dir, "revalidate-target-before-input");
    assert.equal(run.code, 0, run.stderr);
    const result = run.lines.at(-1);
    assert.match(result.error, /The target changed/);
    assert.equal(result.driverInputs, 0);
    assert.deepEqual(result.kept.targets, ["901"]);
    assert.equal(result.title, "Confirm the target window");
  });

  // Ordinary recovery, and the read-only check of an uncertain action.
  for (const [kind, seed, ready, words] of [
    [
      "an ordinary task",
      "seed-crash-confirmed",
      "crash-ready-confirmed",
      /^Carry on with this request/,
    ],
    [
      "a read-only check",
      "seed-crash-dispatched",
      "crash-ready-dispatched",
      /without taking any action/i,
    ],
  ])
    for (const [when, mode, asked] of [
      ["while the bar hands over", "switch-during-release", 0],
      ["while TB looks for a label", "switch-during-point", 0],
      ["before the first picture", "switch-before-picture", 1],
      ["while the first picture is taken", "switch-during-picture", 1],
    ])
      test(`a window switch ${when} pauses ${kind} and keeps the approved window`, async (t) => {
        const dir = makeDir(t);
        await runAndKill(dir, seed, ready);
        const run = await runWorker(dir, mode);
        assert.equal(run.code, 0, run.stderr);
        const result = run.lines.at(-1);
        assert.equal(result.asked, asked, "No AI may be asked about B");
        assert.deepEqual(result.pictures, asked ? [""] : []);
        assert.equal(result.captured, mode === "switch-during-picture" ? 1 : 0);
        assert.deepEqual(result.kept.targets, ["901"]);
        assert.equal(result.title, "Confirm the target window");
        assert.equal(result.askedAgain, asked, "“Carry on” isn’t a choice");
        assert.equal(result.askedAfterPick, asked + 1);
        assert.match(result.prompt, words);
        assert.equal(result.window, "901");
        assert.deepEqual(result.savedAfterPick.targets, ["901"]);
        assert.equal(result.driverInputs, 0);
      });

  // Twenty paused tasks and the one that was under way: the most TB keeps.
  const numbered = (from, count) =>
    Array.from({ length: count }, (_, i) => "Check shelf " + (from + i));
  const seedFull = async (t, seed = "full-seed-20") => {
    const dir = makeDir(t);
    const { lines } = await runAndKill(dir, seed, "crash-ready-full");
    const before = lines.at(-1).ledger;
    const most = seed.includes("19") ? 19 : 20;
    assert.deepEqual(
      before.tasks.map(({ text }) => text),
      [...numbered(0, most), "Complete rows 1-20"],
    );
    assert.equal(new Set(before.tasks.map(({ id }) => id)).size, most + 1);
    assert.equal(before.tasks[4].pending.length, 1);
    assert.deepEqual(before.next, ["send summary report"]);
    return { dir, before };
  };
  const fullRun = async (dir, mode) => {
    const run = await runWorker(dir, mode);
    assert.equal(run.code, 0, run.stderr);
    return run.lines.at(-1);
  };
  for (const seed of ["full-seed-20", "full-seed-20-unsure", "full-seed-19"])
    for (const end of ["quit", "crash"])
      test(`a ${end} at the window question keeps every task once (${seed})`, async (t) => {
        const { dir, before } = await seedFull(t, seed);
        const mode = "full-switch-" + end;
        const asked =
          end === "quit"
            ? await fullRun(dir, mode)
            : (await runAndKill(dir, mode, "crash-ready-full")).lines.at(-1);
        assert.equal(asked.asked, 0);
        assert.equal(asked.title, "Confirm the target window");
        const { ledger } = await fullRun(dir, "full-ledger");
        assert.deepEqual(ledger.tasks, before.tasks);
        assert.deepEqual(ledger.next, before.next);
        // Without a free place, it stays the current one.
        assert.equal(
          ledger.current,
          seed === "full-seed-19" ? null : "Complete rows 1-20",
        );
      });

  test("with a full list, Dismiss at the window question drops only that task", async (t) => {
    const { dir, before } = await seedFull(t);
    const result = await fullRun(dir, "full-switch-dismiss");
    assert.equal(result.askedAfter, 0);
    const { ledger } = await fullRun(dir, "full-ledger");
    assert.deepEqual(ledger.tasks, before.tasks.slice(0, 20));
    assert.equal(ledger.current, null);
    assert.deepEqual(ledger.next, before.next);
  });

  for (const seed of ["full-seed-20", "full-seed-20-unsure"])
    test(`with a full list, choosing the window goes on with that task (${seed})`, async (t) => {
      const { dir, before } = await seedFull(t, seed);
      const result = await fullRun(dir, "full-switch-pick");
      assert.equal(result.askedAfter, 1);
      assert.match(result.prompt, /Complete rows 1-20/);
      assert.equal(result.window, "901");
      assert.equal(result.driverInputs, 0);
      assert.deepEqual(result.ledger.tasks, before.tasks);
      assert.equal(result.ledger.current, "Complete rows 1-20");
    });

  test("with a full list, queueing at the window question still asks for the window", async (t) => {
    const { dir, before } = await seedFull(t);
    const result = await fullRun(dir, "full-switch-after");
    assert.equal(result.askedAfter, 0);
    assert.equal(result.noticeAfter, "Confirm the target window");
    assert.deepEqual(result.ledger.tasks, before.tasks);
    assert.deepEqual(result.ledger.next, [
      "send summary report",
      "archive the sheet",
    ]);
  });

  test("with a full list, a read-only check keeps every task", async (t) => {
    const { dir, before } = await seedFull(t, "full-seed-20-unsure");
    await runAndKill(dir, "full-check-crash", "crash-ready-full");
    const crashed = await fullRun(dir, "full-ledger");
    assert.deepEqual(crashed.ledger, before);
    assert.equal(crashed.offerTitle, "Check your last action first");

    const failed = await fullRun(dir, "full-check-fails");
    assert.deepEqual(failed.during, before);
    assert.deepEqual(failed.after, before);
    // It showed the person nothing, so it runs again.
    assert.match(failed.prompts[1], /without taking any action/i);

    const checked = await fullRun(dir, "full-check-done");
    assert.deepEqual(checked.during, before);
    assert.deepEqual(checked.after, before);
    assert.equal(checked.button.label, "OK");
    assert.deepEqual(checked.closed, before, "OK drops nothing");
    assert.match(checked.prompts[1], /^Carry on with this request/);
    assert.deepEqual(
      checked.ledger.tasks.map(({ id }) => id),
      before.tasks.map(({ id }) => id),
    );
  });

  test("with a full list, the round limit pauses instead of dropping a task", async (t) => {
    const { dir, before } = await seedFull(t);
    const result = await fullRun(dir, "full-round-limit");
    assert.deepEqual(
      result.ledger.tasks.map(({ id }) => id),
      before.tasks.map(({ id }) => id),
    );
    assert.equal(result.ledger.current, "Complete rows 1-20");
    assert.equal(result.asked, 1);
  });

  test("a step without input never moves a recovered task to another window", async (t) => {
    const dir = makeDir(t);
    await runAndKill(dir, "seed-crash-confirmed", "crash-ready-confirmed");
    const run = await runWorker(dir, "wait-in-other-window");
    assert.equal(run.code, 0, run.stderr);
    const result = run.lines.at(-1);
    assert.match(result.error, /The target changed/);
    assert.equal(result.driverInputs, 0);
    assert.deepEqual(result.kept.targets, ["901"]);
  });

  test("a window switch during an approval stops the first input", async (t) => {
    const dir = makeDir(t);
    await runAndKill(dir, "seed-crash-confirmed", "crash-ready-confirmed");
    const run = await runWorker(dir, "approve-while-switching");
    assert.equal(run.code, 0, run.stderr);
    const result = run.lines.at(-1);
    assert.match(result.error, /The target changed/);
    assert.equal(result.driverInputs, 0);
    assert.deepEqual(result.kept.targets, ["901"]);
    assert.equal(result.title, "Confirm the target window");
  });

  test("a recovered task that has finished never asks for its window again", async (t) => {
    const dir = makeDir(t);
    await runAndKill(dir, "seed-crash-confirmed", "crash-ready-confirmed");
    const run = await runWorker(dir, "finished-then-switch");
    assert.equal(run.code, 0, run.stderr);
    assert.deepEqual(run.lines.at(-1), { asked: 0, recovery: false });
  });

  const savedTasks = async (dir) => {
    const run = await runWorker(dir, "read-saved");
    assert.equal(run.code, 0, run.stderr);
    return run.lines.at(-1);
  };
  const rest = {
    "seed-queue-one": ["send summary report"],
    "seed-queue-two": ["send summary report", "archive the sheet"],
  };
  for (const [seed, tasks] of Object.entries(rest))
    test(`a crash while ${tasks.length} queued after a restart start keeps each once`, async (t) => {
      const dir = makeDir(t);
      assert.equal((await runWorker(dir, seed)).code, 0);
      assert.deepEqual((await savedTasks(dir)).tasks, tasks);

      // It can go wrong more than once.
      for (let i = 0; i < 2; i++) {
        await runAndKill(dir, "carry-queue-crash", "crash-ready-queue");
        const kept = await savedTasks(dir);
        assert.deepEqual(kept.tasks, tasks);
        assert.equal(kept.offerTitle, "Carry on with queued work?");
      }

      const run = await runWorker(dir, "run-queue");
      assert.equal(run.code, 0, run.stderr);
      assert.deepEqual(run.lines.at(-1).prompts, tasks);
      assert.equal(run.lines.at(-1).taskFileExists, false);
    });

  test("a crash while the next queued task starts keeps each once", async (t) => {
    const dir = makeDir(t);
    await runAndKill(dir, "advance-queue-crash", "crash-ready-queue");
    assert.deepEqual((await savedTasks(dir)).tasks, rest["seed-queue-two"]);
    const run = await runWorker(dir, "run-queue");
    assert.equal(run.code, 0, run.stderr);
    assert.deepEqual(run.lines.at(-1).prompts, rest["seed-queue-two"]);
  });

  test("a crash right after a correction keeps the task and its progress", async (t) => {
    const dir = makeDir(t);
    await runAndKill(dir, "correct-crash", "crash-ready-corrected");
    const kept = await savedTasks(dir);
    assert.deepEqual(kept.tasks, ["No, only rows 1-15"]);
    assert.deepEqual(kept.targets, ["901"]);
    assert.equal(kept.completed, 10);
    assert.equal(kept.offerTitle, "Carry on with your last task?");
  });

  test("a crash during a built-in command never saves it for the AI", async (t) => {
    const dir = makeDir(t);
    await runAndKill(dir, "correct-local-crash", "crash-ready-corrected");
    assert.deepEqual((await savedTasks(dir)).tasks, []);
  });

  test("queued work that was starting never moves to another AI by itself", async (t) => {
    const dir = makeDir(t);
    assert.equal((await runWorker(dir, "seed-queue-one")).code, 0);
    await runAndKill(dir, "carry-queue-crash", "crash-ready-queue");
    const run = await runWorker(dir, "resume-changed-connection");
    assert.equal(run.code, 0, run.stderr);
    assert.equal(run.lines.at(-1).requestsAfterCarry, 0);
    assert.equal(run.lines.at(-1).offerTitle, "Connection changed");
    assert.deepEqual((await savedTasks(dir)).tasks, rest["seed-queue-one"]);
  });

  test("a queued built-in command stays local after a crash and never runs twice", async (t) => {
    const dir = makeDir(t);
    assert.equal((await runWorker(dir, "seed-queue-local")).code, 0);
    await runAndKill(dir, "carry-queue-crash", "crash-ready-queue");
    assert.deepEqual((await savedTasks(dir)).tasks, ["press enter"]);

    const { lines } = await runAndKill(
      dir,
      "local-step-crash",
      "crash-ready-local",
    );
    assert.equal(lines.at(-1).requests, 0, "Built-in commands stay local");
    assert.equal(readFixture(dir).filter((e) => e.kind === "press").length, 1);
    assert.deepEqual((await savedTasks(dir)).tasks, []);
  });

  test("queued work doesn’t start when its checkpoint can’t be saved", async (t) => {
    const dir = makeDir(t);
    assert.equal((await runWorker(dir, "seed-queue-two")).code, 0);
    const run = await runWorker(dir, "carry-queue-save-fails");
    assert.equal(run.code, 0, run.stderr);
    const result = run.lines.at(-1);
    assert.equal(result.asked, 0);
    assert.match(result.ended, /Couldn’t save the task checkpoint/);
    assert.equal(result.preserved, true);
    assert.deepEqual(result.kept.tasks, rest["seed-queue-two"]);
    // The task is still there once saving works again.
    assert.equal(result.askedAfterCarry, 1);
    assert.match(result.prompt, /send summary report/);
    assert.deepEqual(result.savedAfterCarry.tasks, rest["seed-queue-two"]);
  });

  test("quit ordering never lets late client close callbacks wipe the saved checkpoint", async (t) => {
    for (const mode of [
      "quit-ordering-will-quit-done",
      "quit-ordering-will-quit-error-empty",
      "quit-ordering-bar-closed-first",
    ]) {
      const dir = makeDir(t);
      const run = await runWorker(dir, mode);
      assert.equal(run.code, 0, run.stderr);
      const result = run.lines.at(-1);
      assert.equal(result.status, "ok", mode);
      assert.equal(result.completed, 3, mode);
    }
  });
}
