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
  const openedEvents = [];
  const ipcMain = new EventEmitter();
  ipcMain.handle = () => {};
  const appEvents = new EventEmitter();

  if (["resume-ambiguous-target", "later-changed-window"].includes(mode)) {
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
