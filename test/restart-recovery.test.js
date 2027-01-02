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

  if (mode === "resume-ambiguous-target" || mode === "named-reopen-window") {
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
          loaded: taskStore.load(),
        }),
        runBatch,
        // Stands for any wait before the AI is asked, such as a slow handover.
        duringRelease: (wait) => {
          release = async () => {
            await wait();
          };
        },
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
}
