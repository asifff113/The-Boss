const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createRequire } = require("node:module");
const { compileFunction } = require("node:vm");
const { EventEmitter } = require("node:events");
const { isDeepStrictEqual: equal } = require("node:util");
const { isWorkflow, previewsWorkflow, workflow } = require("../app/workflows");
const { Guard } = require("../app/controls/guard");
const fixture = require("../scripts/desktop-bench-fixture");

function setupFixture(t, scenario, overrides = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "wf-preview-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const app = fixture(scenario);
  const calls = {
    clicks: 0,
    reads: 0,
    presses: 0,
    reviews: [],
    snapshots: 0,
  };
  let currentWindow = overrides.window ?? "sample";
  let currentWinMeta = overrides.winMeta ?? {
    id: "win-1",
    app: "FixtureApp",
    title: "Monthly Report",
    pinned: false,
  };

  const guard = new Guard({
    bounds: () => ({ x: 0, y: 0, width: 1000, height: 1000 }),
    front: () => ({
      id: "fixture.exe",
      name: currentWinMeta.app || "FixtureApp",
    }),
    read: () => {
      calls.reads++;
      return app.frame();
    },
    patchMatches: (a, b) => a === b,
    delay: async () => {},
    reviewMode: () => "never",
    async approve({ item, step }) {
      const id = step.action === "type" ? "type" : item?.target.control.id;
      calls.reviews.push(id);
      return overrides.approve ? overrides.approve({ item, step }) : "click";
    },
    access: {
      close() {},
      async run(method, request) {
        if (method === "snapshot") {
          calls.snapshots++;
          if (overrides.onSnapshot) await overrides.onSnapshot();
          if (overrides.unavailable) return null;
          const controls = await app.snapshot();
          const truncated =
            scenario === "partial" || (!request.named && controls.length > 64);
          return {
            window: currentWindow,
            truncated,
            controls: truncated ? controls.slice(0, 64) : controls,
          };
        }
        if (method === "press") {
          calls.presses++;
          const controls = await app.snapshot();
          const live = controls.find((c) => c.id === request.control.id);
          if (
            !live ||
            request.window !== currentWindow ||
            !equal(request.control, live)
          )
            return false;
          await request.check();
          calls.clicks++;
          await app.click(live.x + live.width / 2, live.y + live.height / 2);
          return true;
        }
        if (method === "matches") {
          const controls = await app.snapshot();
          const live = controls.find((c) => c.id === request.control.id);
          return (
            request.window === currentWindow && equal(request.control, live)
          );
        }
        throw Error("Unexpected access method: " + method);
      },
    },
  });

  return {
    directory,
    file: path.join(directory, "workflows.json"),
    app,
    guard,
    calls,
    setWindow(id, winMeta) {
      currentWindow = id;
      if (winMeta) currentWinMeta = winMeta;
    },
    readWindow: () =>
      overrides.readWindow ? overrides.readWindow() : { ...currentWinMeta },
  };
}

test("preview workflow recognizes valid commands and stays read-only on a valid workflow", async (t) => {
  const { directory, file, app, guard, calls, readWindow } = setupFixture(
    t,
    "advance",
  );
  assert.equal(isWorkflow("preview workflow advance"), true);
  assert.equal(previewsWorkflow("preview workflow advance"), true);
  assert.equal(previewsWorkflow("Please preview workflow advance."), true);
  assert.equal(previewsWorkflow("run workflow advance"), false);
  assert.equal(isWorkflow("Explain how to preview workflow examples"), false);

  await workflow(
    'save workflow advance ["expect selected Page 1","click Next","wait for selected Page 2"]',
    { directory },
  );
  const savedBefore = fs.readFileSync(file, "utf8");

  let prepared = null;
  const preview = await workflow("preview workflow advance", {
    directory,
    guard,
    readWindow,
    onPrepared: (info) => (prepared = info),
  });

  assert.equal(preview.cancelled, false);
  assert.equal(preview.canRun, true);
  assert.equal(preview.workflow, "advance");
  assert.equal(preview.window.label, "FixtureApp · Monthly Report");
  assert.equal(preview.steps.length, 3);

  assert.equal(preview.steps[0].status, "pass");
  assert.equal(preview.steps[0].needsReview, false);
  assert.equal(preview.steps[0].requiresFreshCheck, false);

  assert.equal(preview.steps[1].status, "pass");
  assert.equal(preview.steps[1].needsReview, true);
  assert.equal(preview.steps[1].requiresFreshCheck, false);

  assert.equal(preview.steps[2].status, "deferred");
  assert.equal(preview.steps[2].dependsOnEarlierStep, true);
  assert.equal(preview.steps[2].dependsOnStep, 2);
  assert.equal(preview.steps[2].requiresFreshCheck, true);

  assert.equal(preview.notice.left.act, "workflow-preview:cancel");
  assert.equal(preview.notice.right.act, "workflow-preview:run");
  assert.equal(prepared?.runCommand, "run workflow advance");
  assert.equal(prepared?.target.snapshotWindow, "sample");

  // Strictly zero input, zero screenshot, zero approvals, zero file mutation.
  assert.deepEqual(app.result(), { page: 1, preview: false, events: [] });
  assert.equal(calls.clicks, 0);
  assert.equal(calls.presses, 0);
  assert.equal(calls.reads, 0);
  assert.deepEqual(calls.reviews, []);
  assert.equal(fs.readFileSync(file, "utf8"), savedBefore);
});

test("preview flags duplicate button names and incomplete control scans as ambiguous", async (t) => {
  const dup = setupFixture(t, "duplicate");
  await workflow('save workflow go ["click Next"]', {
    directory: dup.directory,
  });
  const preview = await workflow("preview workflow go", {
    directory: dup.directory,
    guard: dup.guard,
    readWindow: dup.readWindow,
  });
  assert.equal(preview.canRun, false);
  assert.equal(preview.counts.ambiguous, 1);
  assert.equal(preview.steps[0].status, "ambiguous");
  assert.match(preview.steps[0].detail, /2 controls match/);
  assert.equal(preview.notice.right.act, "workflow-preview:cancel");
  assert.equal(dup.calls.clicks, 0);
  assert.deepEqual(dup.app.result().events, []);

  const partial = setupFixture(t, "partial");
  await workflow('save workflow go ["click Next"]', {
    directory: partial.directory,
  });
  const partialPreview = await workflow("preview workflow go", {
    directory: partial.directory,
    guard: partial.guard,
    readWindow: partial.readWindow,
  });
  assert.equal(partialPreview.canRun, false);
  assert.equal(partialPreview.counts.ambiguous, 1);
  assert.equal(partialPreview.steps[0].status, "ambiguous");
  assert.match(partialPreview.steps[0].detail, /incomplete/i);
  assert.equal(partial.calls.clicks, 0);
});

test("preview flags missing controls and failing state checks", async (t) => {
  const miss = setupFixture(t, "advance");
  await workflow('save workflow missing ["expect Archive","click Archive"]', {
    directory: miss.directory,
  });
  const preview = await workflow("preview workflow missing", {
    directory: miss.directory,
    guard: miss.guard,
    readWindow: miss.readWindow,
  });
  assert.equal(preview.canRun, false);
  assert.equal(preview.counts.missing, 2);
  assert.equal(preview.steps[0].status, "missing");
  assert.equal(preview.steps[1].status, "missing");
  assert.equal(preview.steps[1].needsReview, true);
  assert.equal(miss.calls.clicks, 0);

  const wrongState = setupFixture(t, "rerun");
  await workflow(
    'save workflow advance ["expect selected Page 1","click Next"]',
    { directory: wrongState.directory },
  );
  const statePreview = await workflow("preview workflow advance", {
    directory: wrongState.directory,
    guard: wrongState.guard,
    readWindow: wrongState.readWindow,
  });
  assert.equal(statePreview.canRun, false);
  assert.equal(statePreview.counts.failed, 1);
  assert.equal(statePreview.steps[0].status, "fail");
  assert.match(statePreview.steps[0].detail, /not selected/i);
  assert.equal(wrongState.calls.clicks, 0);
});

test("preview marks steps whose target only appears after an earlier click as requiring a fresh check", async (t) => {
  const { directory, app, guard, calls, readWindow } = setupFixture(
    t,
    "dialog-ready",
  );
  await workflow(
    'save workflow draft ["click Preview","wait for checked Draft ready","click Save"]',
    { directory },
  );
  const preview = await workflow("preview workflow draft", {
    directory,
    guard,
    readWindow,
  });
  assert.equal(preview.canRun, true);
  assert.equal(preview.steps[0].status, "pass");
  assert.equal(preview.steps[0].needsReview, true);
  assert.equal(preview.steps[0].requiresFreshCheck, false);

  // "Draft ready" does not exist in the DOM until "Preview" is clicked.
  assert.equal(preview.steps[1].status, "deferred");
  assert.equal(preview.steps[1].dependsOnEarlierStep, true);
  assert.equal(preview.steps[1].dependsOnStep, 1);
  assert.equal(preview.steps[1].requiresFreshCheck, true);
  assert.match(preview.steps[1].detail, /Not visible yet/);

  assert.equal(preview.steps[2].status, "deferred");
  assert.equal(preview.steps[2].dependsOnEarlierStep, true);
  assert.equal(preview.steps[2].dependsOnStep, 1);
  assert.equal(preview.steps[2].requiresFreshCheck, true);
  assert.equal(preview.steps[2].needsReview, true);

  assert.equal(calls.clicks, 0);
  assert.deepEqual(app.result(), {
    page: 1,
    preview: false,
    events: [],
    drafts: [],
  });
});

test("preview cancels safely on window change or abort signal", async (t) => {
  let reads = 0;
  let prepared = null;
  const changing = setupFixture(t, "advance", {
    readWindow: () =>
      ++reads === 1
        ? { id: "win-1", app: "FixtureApp", title: "Draft" }
        : { id: "win-2", app: "OtherApp", title: "Other" },
  });
  await workflow('save workflow go ["click Next"]', {
    directory: changing.directory,
  });
  const cancelled = await workflow("preview workflow go", {
    directory: changing.directory,
    guard: changing.guard,
    readWindow: changing.readWindow,
    onPrepared: (info) => (prepared = info),
  });
  assert.equal(cancelled.cancelled, true);
  assert.equal(cancelled.reason, "window-changed");
  assert.equal(cancelled.canRun, false);
  assert.equal(prepared, null);
  assert.equal(changing.calls.clicks, 0);

  const aborting = setupFixture(t, "advance", {
    onSnapshot: async () => {
      aborting.guard.reset();
    },
  });
  await workflow('save workflow go ["click Next"]', {
    directory: aborting.directory,
  });
  await assert.rejects(
    workflow("preview workflow go", {
      directory: aborting.directory,
      guard: aborting.guard,
      readWindow: aborting.readWindow,
    }),
    { name: "AbortError" },
  );
  assert.equal(aborting.calls.clicks, 0);
});

test("sensitive values stay out of preview output, exports, and logs", async (t) => {
  const { directory, guard, readWindow } = setupFixture(t, "advance", {
    winMeta: {
      id: "win-secret-handle-999",
      app: "MailApp",
      title: "Inbox - alice@example.com - sk-secret1234567890abcdefghij",
    },
  });
  await workflow(
    'save workflow login ["find on page","type {{password}}","click {{token_btn}}"]',
    { directory },
  );
  const secretPass = "SuperSecretPass!987654";
  const secretToken = "ghp_1234567890abcdef1234567890abcdef";
  const preview = await workflow(
    `preview workflow login {"password":"${secretPass}","token_btn":"${secretToken}"}`,
    {
      directory,
      guard,
      readWindow,
    },
  );
  const serialized = JSON.stringify(preview);
  const exported = JSON.stringify(preview.export());
  const noticeText = JSON.stringify(preview.notice);

  for (const blob of [serialized, exported, noticeText, preview.summary]) {
    assert.ok(!blob.includes(secretPass), "typed secret must not appear");
    assert.ok(!blob.includes(secretToken), "secret token must not appear");
    assert.ok(
      !blob.includes("alice@example.com"),
      "email in title must not appear",
    );
    assert.ok(!blob.includes("sk-secret"), "API key in title must not appear");
    assert.ok(
      !blob.includes("win-secret-handle-999"),
      "window handle must not appear",
    );
  }
  assert.equal(preview.steps[1].redacted, true);
  assert.equal(preview.steps[2].redacted, true);
  assert.match(preview.steps[1].description, /password/);
});

test("preview stays local, rejects voice/draft invocations, and keeps v1 workflows compatible", async (t) => {
  const { directory, file, guard, readWindow } = setupFixture(t, "advance");
  // v1 saved workflow with literal label starting with a state keyword.
  fs.writeFileSync(
    file,
    JSON.stringify({ legacy: ["expect Selected photos", "click Next"] }),
  );
  const preview = await workflow("preview workflow legacy", {
    directory,
    guard,
    readWindow,
  });
  assert.equal(preview.steps[0].description, "Check “Selected photos”");
  assert.equal(preview.steps[0].status, "missing");

  await assert.rejects(
    workflow("preview workflow legacy", {
      directory,
      guard,
      voice: true,
    }),
    /Type preview workflow/,
  );
  await assert.rejects(
    workflow("preview workflow legacy", {
      directory,
      guard,
      draft: true,
    }),
    /Check the workflow name/,
  );
});

// Exercise the real app/main.js command and next-action entry points with a
// disposable fixture, recording driver, and a model client that fails if called.
function loadMainHarness(t, scenario, options = {}) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "tb-main-preview-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const app = fixture(scenario);
  const ipcMain = new EventEmitter();
  ipcMain.handle = () => {};

  function stub(name, exports) {
    const id = require.resolve(name);
    const original = require.cache[id];
    require.cache[id] = { loaded: true, exports };
    t.after(() => {
      if (original) require.cache[id] = original;
      else delete require.cache[id];
    });
  }

  let activeHandle = "hwnd-1";
  let snapshotWindow = "sample";
  let onSnapshot = options.onSnapshot ?? null;
  let onBeginInput = null;
  let unavailable = false;
  const harnessBridge = {};
  const events = {
    focusCalls: 0,
    clickCalls: 0,
    typeCalls: 0,
    pressCalls: 0,
    scrollCalls: 0,
    openCalls: 0,
    clipboardCalls: 0,
    modelCalls: 0,
    approvals: [],
  };

  const display = {
    id: 1,
    bounds: { x: 0, y: 0, width: 1000, height: 1000 },
    scaleFactor: 1,
    workArea: { x: 0, y: 0, width: 1000, height: 1000 },
  };
  let pointerPos = { x: 50, y: 50 };
  const cursor = () => ({ ...pointerPos });

  let appOverride = null;
  stub("../app/open-windows", {
    list: () => [],
    active: () => activeHandle,
    handle: (w) => (w ? String(w) : ""),
    title: (w) =>
      w ? (w === "hwnd-1" ? "Fixture Document" : "Other Document") : "",
    describe: (w) =>
      w
        ? {
            file:
              appOverride !== null
                ? appOverride
                : w === "hwnd-1"
                  ? "FixtureApp"
                  : "OtherApp",
            exePath: "",
            pid: 42,
            started: "",
            title: w === "hwnd-1" ? "Fixture Document" : "Other Document",
            handle: String(w),
          }
        : null,
    bring: async () => {
      events.focusCalls++;
      return true;
    },
  });

  stub("electron", {
    ipcMain,
    clipboard: {
      readText: () => {
        events.clipboardCalls++;
        return "";
      },
      writeText: () => {
        events.clipboardCalls++;
      },
      writeImage: () => {
        events.clipboardCalls++;
      },
      readImage: () => {
        events.clipboardCalls++;
        return null;
      },
    },
    shell: {
      openExternal: async () => {
        events.openCalls++;
      },
      openPath: async () => {
        events.openCalls++;
        return "";
      },
    },
    app: {
      commandLine: { appendSwitch() {} },
      relaunch() {},
      exit() {},
      requestSingleInstanceLock: () => false,
      quit() {},
      on() {},
      getVersion: () => "0.9.47",
      getPath: (name) => (name === "userData" ? directory : os.tmpdir()),
      getLoginItemSettings: () => ({}),
    },
    globalShortcut: {
      isRegistered: () => true,
      register: () => true,
      unregister() {},
    },
    screen: {
      getCursorScreenPoint: cursor,
      getPrimaryDisplay: () => display,
      getAllDisplays: () => [display],
      getDisplayNearestPoint: () => display,
      getDisplayMatching: () => display,
      screenToDipRect: (_, rect) => rect,
      dipToScreenRect: (_, rect) => rect,
      screenToDipPoint: (point) => point,
      dipToScreenPoint: (point) => point,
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

  const driver = {
    active: () => activeHandle,
    latest: () => activeHandle,
    frameOf: () => ({ x: 0, y: 0, width: 1000, height: 1000 }),
    cursorPixels: cursor,
    monitorPixels: (rect) => rect,
    focus: () => {
      events.focusCalls++;
      return true;
    },
    click: (point) => {
      events.clickCalls++;
      return app.click(point.x, point.y);
    },
    doubleClick: () => {
      events.clickCalls++;
    },
    rightClick: () => {
      events.clickCalls++;
    },
    type: () => {
      events.typeCalls++;
    },
    press: () => {
      events.pressCalls++;
    },
    scroll: () => {
      events.scrollCalls++;
    },
    open: () => {
      events.openCalls++;
    },
    move: (pt) => {
      if (pt) pointerPos = { x: pt.x, y: pt.y };
    },
    clicks: () => 0,
    strokes: () => 0,
    typing: () => false,
    pressing: () => false,
    beginInput: () => {
      onBeginInput?.();
    },
    enterHeld: () => false,
    heldKeys: () => [],
    waitForEnterRelease: async () => {},
  };
  stub("../app/native", driver);
  stub("../app/linux", { linux: () => driver });

  stub("../app/controls/platform", {
    platformAccess: () => ({
      close() {},
      warm() {},
      async run(method, request) {
        if (method === "snapshot") {
          if (onSnapshot) await onSnapshot();
          if (unavailable) return null;
          const controls = await app.snapshot();
          const truncated =
            scenario === "partial" || (!request.named && controls.length > 64);
          return {
            window: snapshotWindow,
            truncated,
            controls: truncated ? controls.slice(0, 64) : controls,
          };
        }
        if (method === "matches") {
          const controls = await app.snapshot();
          const live = controls.find((c) => c.id === request.control.id);
          return (
            request.window === snapshotWindow && equal(request.control, live)
          );
        }
        if (method === "press") {
          const controls = await app.snapshot();
          const live = controls.find((c) => c.id === request.control.id);
          if (
            !live ||
            request.window !== snapshotWindow ||
            !equal(request.control, live)
          )
            return false;
          await request.check();
          events.clickCalls++;
          await app.click(live.x + live.width / 2, live.y + live.height / 2);
          return true;
        }
        throw Error("Unexpected helper method: " + method);
      },
    }),
  });

  stub("../app/controls/forward-mac", {
    bringForward: async () => {
      events.focusCalls++;
      return false;
    },
  });

  let approveResult = true;
  stub("../app/controls/review", {
    approve: async (proposal) => {
      events.approvals.push({
        action: proposal.step.action,
        control: proposal.item?.name ?? null,
      });
      return approveResult;
    },
    reviewing: () => false,
    reviewCount: () => events.approvals.length,
    patchMatches: (a, b) => a === b,
  });

  stub("../app/controls/front", {
    ...require("../app/controls/front"),
    frontApp: () =>
      appOverride === ""
        ? null
        : {
            id:
              appOverride ||
              (activeHandle === "hwnd-1" ? "fixture.exe" : "other.exe"),
            name:
              appOverride ||
              (activeHandle === "hwnd-1" ? "FixtureApp" : "OtherApp"),
            pid: 42,
          },
    frontWindow: () => activeHandle,
    keepFront: () => ({ stop() {} }),
  });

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
    modelSettings: () => ({}),
    reviewLevel: () => "never",
    slots: {},
  });

  class FailingClient {
    constructor() {
      events.modelCalls++;
      throw Error("Cloud model must never be called for workflow preview");
    }
  }
  stub("../app/codex", { Subscription: FailingClient });
  stub("../app/gemini", { Gemini: FailingClient });
  stub("../app/minicpm", FailingClient);

  const main = require.resolve("../app/main");
  const ends = new EventEmitter();
  const webContents = {
    mainFrame: {},
    send(_channel, name, data) {
      if (name === "end") {
        webContents.last = data;
        ends.emit("end", data);
      }
    },
  };
  const fakeBar = {
    webContents,
    isDestroyed: () => false,
    isFocused: () => false,
    isVisible: () => true,
    show() {},
    hide() {},
    focus() {},
    blur() {},
    getBounds: () => ({ x: 100, y: 10, width: 240, height: 42 }),
  };

  compileFunction(
    fs.readFileSync(main, "utf8") +
      `
      bar = fakeBar;
      visibility = { park(){}, restore(){}, review(){}, cancelFocus(){} };
      guard.read = async () => fixtureApp.frame();
      guard.delay = async () => {};
      harnessBridge.getUnderway = () => underway;
      harnessBridge.seedPaused = (text) => {
        taskStore ??= new TaskStore({
          file: path.join(app.getPath("userData"), "tasks.json"),
          storage: {
            isEncryptionAvailable: () => true,
            encryptString: (s) => Buffer.from(s, "utf8"),
            decryptString: (b) => b.toString("utf8"),
          },
        });
        underway = new Task(text, taskConnection());
        return persistTasks({ active: underway });
      };
      harnessBridge.setBusy = (value) => { busy = value; };
      harnessBridge.getBusy = () => busy;
    `,
    ["require", "__dirname", "fakeBar", "fixtureApp", "harnessBridge"],
    { filename: main },
  )(createRequire(main), path.dirname(main), fakeBar, app, harnessBridge);

  const barEvent = {
    sender: webContents,
    senderFrame: webContents.mainFrame,
  };
  t.after(() => ipcMain.emit("stop", barEvent));
  const nextEnd = () =>
    new Promise((resolve) => ends.once("end", (data) => resolve(data)));

  return {
    directory,
    app,
    events,
    setWindow(handle, snapWin, appName = null) {
      activeHandle = handle;
      snapshotWindow = snapWin;
      appOverride = appName;
    },
    setSnapshotHook(fn) {
      onSnapshot = fn;
    },
    setBeginInputHook(fn) {
      onBeginInput = fn;
    },
    setUnavailable(value) {
      unavailable = value;
    },
    seedPaused(text) {
      return harnessBridge.seedPaused(text);
    },
    getUnderway() {
      return harnessBridge.getUnderway();
    },
    setBusy(value) {
      harnessBridge.setBusy(value);
    },
    getBusy() {
      return harnessBridge.getBusy();
    },
    setApprove(val) {
      approveResult = val;
    },
    async command(text) {
      const done = nextEnd();
      ipcMain.emit("command", barEvent, text);
      return done;
    },
    async next(act) {
      const done = nextEnd();
      ipcMain.emit("next", barEvent, act);
      return done;
    },
    emitNext(act) {
      ipcMain.emit("next", barEvent, act);
    },
    emitCommand(text) {
      ipcMain.emit("command", barEvent, text);
    },
    emitStop() {
      ipcMain.emit("stop", barEvent);
    },
  };
}

test("bar entry point: preview is read-only, cancel blocks stale Run, and explicit Run revalidates and asks approval", async (t) => {
  const h = loadMainHarness(t, "advance");
  const saved = await h.command(
    'save workflow advance ["expect selected Page 1","click Next","wait for selected Page 2"]',
  );
  assert.equal(saved.text, "Saved advance");

  // 1. Preview via normal bar entry point.
  const shown = await h.command("preview workflow advance");
  assert.equal(shown.kind, "notice");
  assert.equal(shown.notice.title, "Preview · advance");
  assert.match(shown.notice.text, /FixtureApp/);
  assert.match(shown.notice.body, /1\. Check selected “Page 1” \(passes\)/);
  assert.match(shown.notice.body, /2\. Click “Next” \(passes · needs review\)/);
  assert.match(
    shown.notice.body,
    /3\. Wait for selected “Page 2” \(fresh check during run \(after step 2\)\)/,
  );
  assert.match(shown.notice.left.act, /^workflow-preview:cancel:\d+$/);
  assert.match(shown.notice.right.act, /^workflow-preview:run:\d+$/);

  // Verify zero input, zero window switch, zero clipboard, zero model call, zero approvals.
  assert.deepEqual(h.events, {
    focusCalls: 0,
    clickCalls: 0,
    typeCalls: 0,
    pressCalls: 0,
    scrollCalls: 0,
    openCalls: 0,
    clipboardCalls: 0,
    modelCalls: 0,
    approvals: [],
  });
  assert.deepEqual(h.app.result(), { page: 1, preview: false, events: [] });

  // 2. Cancel preview, then verify stale Run button click does nothing.
  h.emitNext(shown.notice.left.act);
  h.emitNext(shown.notice.right.act);
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(h.events.clickCalls, 0);
  assert.deepEqual(h.events.approvals, []);

  // 3. Preview again, then switch window before clicking Run -> refuses safely!
  const again = await h.command("preview workflow advance");
  assert.equal(again.kind, "notice");
  h.setWindow("hwnd-2", "other-window");
  const blocked = await h.next(again.notice.right.act);
  assert.equal(blocked.kind, "note");
  assert.match(blocked.text, /Target window changed since preview/);
  assert.equal(h.events.clickCalls, 0);
  assert.deepEqual(h.events.approvals, []);

  // 4. Switch back, preview, and explicitly Run -> revalidates, asks approval, executes!
  h.setWindow("hwnd-1", "sample");
  const ready = await h.command("preview workflow advance");
  assert.equal(ready.kind, "notice");
  assert.match(ready.notice.right.act, /^workflow-preview:run:\d+$/);
  const ran = await h.next(ready.notice.right.act);
  assert.equal(ran.kind, "done", ran.text);
  assert.equal(ran.text, "Workflow complete");
  assert.deepEqual(h.events.approvals, [{ action: "click", control: "Next" }]);
  assert.equal(h.events.modelCalls, 0);
  assert.deepEqual(h.app.result(), {
    page: 2,
    preview: false,
    events: ["next"],
  });
});

test("bar entry point: explicit Run revalidates live state if page changed after preview", async (t) => {
  const h = loadMainHarness(t, "advance");
  await h.command(
    'save workflow advance ["expect selected Page 1","click Next","wait for selected Page 2"]',
  );
  const shown = await h.command("preview workflow advance");
  assert.equal(shown.kind, "notice");
  assert.match(shown.notice.right.act, /^workflow-preview:run:\d+$/);

  // Mutate target state in the same window after preview (user clicked Next manually).
  h.app.duringApproval = () => {};
  h.app.click(20, 20); // manual click on Next moves fixture to page 2
  assert.equal(h.app.result().page, 2);

  // Explicit Run must recheck live state ("expect selected Page 1") and stop before clicking.
  const ran = await h.next(shown.notice.right.act);
  assert.equal(ran.kind, "reply");
  assert.match(ran.text, /Expected one matching control/);
  assert.equal(h.events.clickCalls, 0);
  assert.deepEqual(h.events.approvals, []);
  assert.equal(h.app.result().page, 2);
});

test("bar entry point: denied approval stops Run with zero clicks, and Escape/Stop clears pending preview", async (t) => {
  const h = loadMainHarness(t, "advance");
  await h.command('save workflow go ["click Next"]');
  const shown = await h.command("preview workflow go");
  assert.equal(shown.kind, "notice");

  // Escape sends "dismiss" and clears the pending preview.
  h.emitNext("dismiss");
  h.emitNext(shown.notice.right.act);
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(h.events.clickCalls, 0);
  assert.deepEqual(h.events.approvals, []);

  // Re-preview, then deny the approval during explicit Run -> zero clicks reach fixture!
  const second = await h.command("preview workflow go");
  h.setApprove(false);
  const denied = await h.next(second.notice.right.act);
  assert.equal(denied.kind, "reply");
  assert.equal(h.events.approvals.length, 1);
  assert.equal(h.events.clickCalls, 0);
  assert.deepEqual(h.app.result(), { page: 1, preview: false, events: [] });
});

test("bar entry point: deferred target (appears after earlier click) previews read-only and executes cleanly on explicit Run", async (t) => {
  const h = loadMainHarness(t, "dialog-ready");
  await h.command(
    'save workflow draft ["click Preview","wait for checked Draft ready","click Save"]',
  );
  const shown = await h.command("preview workflow draft");
  assert.equal(shown.kind, "notice");
  assert.match(shown.notice.right.act, /^workflow-preview:run:\d+$/);
  assert.match(shown.notice.body, /Not visible yet/);
  assert.equal(h.events.clickCalls, 0);
  assert.deepEqual(h.app.result().drafts, []);

  const ran = await h.next(shown.notice.right.act);
  assert.equal(ran.kind, "done", ran.text);
  assert.equal(ran.text, "Workflow complete");
  assert.equal(h.events.approvals.length, 2);
  assert.deepEqual(h.app.result().drafts, ["dialog"]);
});

test("bar entry point: preview version binding prevents stale, unversioned, and duplicate Run", async (t) => {
  const h = loadMainHarness(t, "advance");
  await h.command('save workflow go ["click Next"]');
  const first = await h.command("preview workflow go");
  const second = await h.command("preview workflow go");
  assert.notEqual(first.notice.right.act, second.notice.right.act);

  // Stale version and unversioned actions are ignored.
  h.emitNext(first.notice.right.act);
  h.emitNext("workflow-preview:run");
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(h.events.clickCalls, 0);
  assert.deepEqual(h.events.approvals, []);

  // Double-emitting current Run executes at most once.
  const ranPromise = h.next(second.notice.right.act);
  h.emitNext(second.notice.right.act);
  const ran = await ranPromise;
  assert.equal(ran.kind, "done", ran.text);
  assert.equal(h.events.clickCalls, 1);
  assert.equal(h.events.approvals.length, 1);
  assert.deepEqual(h.app.result().events, ["next"]);
});

test("bar entry point: Stop or superseding command during delayed scan cancels preview Run", async (t) => {
  const h = loadMainHarness(t, "advance");
  await h.command('save workflow go ["click Next"]');
  const shown = await h.command("preview workflow go");

  // 1. Stop during delayed scan inside confirmPreviewRun.
  let release;
  let entered = new Promise(() => {});
  let markEntered;
  entered = new Promise((r) => (markEntered = r));
  h.setSnapshotHook(async () => {
    markEntered();
    await new Promise((r) => (release = r));
  });
  h.emitNext(shown.notice.right.act);
  await entered;
  h.emitStop();
  release();
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(h.events.clickCalls, 0);
  assert.deepEqual(h.events.approvals, []);

  // 2. Superseding command during delayed scan.
  h.setSnapshotHook(null);
  const second = await h.command("preview workflow go");
  entered = new Promise((r) => (markEntered = r));
  h.setSnapshotHook(async () => {
    markEntered();
    await new Promise((r) => (release = r));
  });
  h.emitNext(second.notice.right.act);
  await entered;
  const superseded = await h.command("list workflows");
  assert.equal(superseded.kind, "done", superseded.text);
  release();
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(h.events.clickCalls, 0);
  assert.deepEqual(h.events.approvals, []);
});

test("bar entry point: lost window identity or unavailable scan fails closed during Run", async (t) => {
  const h = loadMainHarness(t, "advance");
  await h.command('save workflow go ["click Next"]');

  // 1. Lost OS window handle before confirmPreviewRun.
  const first = await h.command("preview workflow go");
  h.setWindow("", "sample");
  const lost = await h.next(first.notice.right.act);
  assert.equal(lost.kind, "note");
  assert.match(lost.text, /Target window changed since preview/);
  assert.equal(h.events.clickCalls, 0);
  assert.deepEqual(h.events.approvals, []);

  // 2. Unavailable helper scan during delayed confirmPreviewRun.
  h.setWindow("hwnd-1", "sample");
  const second = await h.command("preview workflow go");
  let release;
  let markEntered;
  const entered = new Promise((r) => (markEntered = r));
  h.setSnapshotHook(async () => {
    markEntered();
    await new Promise((r) => (release = r));
  });
  const blockedPromise = h.next(second.notice.right.act);
  await entered;
  h.setUnavailable(true);
  release();
  const blocked = await blockedPromise;
  assert.equal(blocked.kind, "note");
  assert.match(blocked.text, /Target window changed since preview/);
  assert.equal(h.events.clickCalls, 0);
  assert.deepEqual(h.events.approvals, []);
});

test("bar entry point: edited or deleted workflow template fails closed during delayed Run", async (t) => {
  const h = loadMainHarness(t, "advance");
  const file = path.join(h.directory, "workflows.json");
  await h.command('save workflow go ["click Next"]');

  // 1. Edited template during delayed scan.
  const first = await h.command("preview workflow go");
  let release;
  let markEntered;
  let entered = new Promise((r) => (markEntered = r));
  h.setSnapshotHook(async () => {
    markEntered();
    await new Promise((r) => (release = r));
  });
  let blockedPromise = h.next(first.notice.right.act);
  await entered;
  fs.writeFileSync(file, JSON.stringify({ go: ["click Preview"] }));
  release();
  let blocked = await blockedPromise;
  assert.equal(blocked.kind, "note");
  assert.match(blocked.text, /Saved workflow changed since preview/);
  assert.equal(h.events.clickCalls, 0);
  assert.deepEqual(h.events.approvals, []);

  // 2. Deleted template during delayed scan.
  h.setSnapshotHook(null);
  const second = await h.command("preview workflow go");
  entered = new Promise((r) => (markEntered = r));
  h.setSnapshotHook(async () => {
    markEntered();
    await new Promise((r) => (release = r));
  });
  blockedPromise = h.next(second.notice.right.act);
  await entered;
  fs.writeFileSync(file, JSON.stringify({}));
  release();
  blocked = await blockedPromise;
  assert.equal(blocked.kind, "note");
  assert.match(blocked.text, /Saved workflow changed since preview/);
  assert.equal(h.events.clickCalls, 0);
  assert.deepEqual(h.events.approvals, []);
});

test("bar entry point: preview and Escape dismissal preserve paused and busy jobs", async (t) => {
  const h = loadMainHarness(t, "advance");
  const tasksFile = path.join(h.directory, "tasks.json");
  await h.command('save workflow go ["click Next"]');

  // Seed a paused task and persist it.
  h.seedPaused("Finish quarterly report");
  assert.ok(fs.existsSync(tasksFile), "tasks.json should be persisted");
  const beforeUnderway = h.getUnderway();
  const beforeTasks = fs.readFileSync(tasksFile, "utf8");
  assert.equal(beforeUnderway?.text, "Finish quarterly report");

  // Preview and dismiss via Escape ("dismiss") leaves the paused job intact.
  const shown = await h.command("preview workflow go");
  assert.equal(shown.kind, "notice");
  h.emitNext("dismiss");
  assert.equal(h.getUnderway()?.text, "Finish quarterly report");
  assert.equal(fs.readFileSync(tasksFile, "utf8"), beforeTasks);

  // Preview while another job is busy is ignored without disturbing it.
  h.setBusy(true);
  const prevCalls = h.events.clickCalls;
  h.emitCommand("preview workflow go");
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(h.getBusy(), true);
  assert.equal(h.events.clickCalls, prevCalls);
  assert.equal(h.getUnderway()?.text, "Finish quarterly report");
});

test("bar entry point: dismiss during delayed preview or confirmation aborts cleanly and preserves paused task", async (t) => {
  const h = loadMainHarness(t, "advance");
  const tasksFile = path.join(h.directory, "tasks.json");
  await h.command('save workflow go ["click Next"]');
  h.seedPaused("Finish quarterly report");
  const beforeTasks = fs.readFileSync(tasksFile, "utf8");

  // 1. Dismiss during delayed runWorkflowPreview.
  let release;
  let markEntered;
  let entered = new Promise((r) => (markEntered = r));
  h.setSnapshotHook(async () => {
    markEntered();
    await new Promise((r) => (release = r));
  });
  h.emitCommand("preview workflow go");
  await entered;
  h.emitNext("dismiss");
  release();
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(h.events.clickCalls, 0);
  assert.deepEqual(h.events.approvals, []);
  assert.equal(h.getUnderway()?.text, "Finish quarterly report");
  assert.equal(fs.readFileSync(tasksFile, "utf8"), beforeTasks);

  // 2. Dismiss during delayed confirmPreviewRun.
  h.setSnapshotHook(null);
  const shown = await h.command("preview workflow go");
  assert.equal(shown.kind, "notice");
  entered = new Promise((r) => (markEntered = r));
  h.setSnapshotHook(async () => {
    markEntered();
    await new Promise((r) => (release = r));
  });
  h.emitNext(shown.notice.right.act);
  await entered;
  h.emitNext("dismiss");
  release();
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(h.events.clickCalls, 0);
  assert.deepEqual(h.events.approvals, []);
  assert.equal(h.getUnderway()?.text, "Finish quarterly report");
  assert.equal(fs.readFileSync(tasksFile, "utf8"), beforeTasks);
});

test("bar entry point: template edited after confirmPreviewRun pre-check fails closed inside run()", async (t) => {
  const h = loadMainHarness(t, "advance");
  const file = path.join(h.directory, "workflows.json");
  await h.command('save workflow go ["click Next"]');
  const shown = await h.command("preview workflow go");
  assert.equal(shown.kind, "notice");

  // Mutate workflows.json right after confirmPreviewRun passes its pre-check.
  h.setBeginInputHook(() => {
    fs.writeFileSync(file, JSON.stringify({ go: ["click Preview"] }));
  });
  const blocked = await h.next(shown.notice.right.act);
  assert.equal(blocked.kind, "note");
  assert.match(blocked.text, /Saved workflow changed since preview/);
  assert.equal(h.events.clickCalls, 0);
  assert.deepEqual(h.events.approvals, []);
});

test("bar entry point: empty preview windowId transitioning to a live handle fails closed on Run", async (t) => {
  const h = loadMainHarness(t, "advance");
  await h.command('save workflow go ["click Next"]');

  h.setWindow("", "sample");
  const shown = await h.command("preview workflow go");
  assert.equal(shown.kind, "notice");

  h.setWindow("hwnd-2", "sample");
  const blocked = await h.next(shown.notice.right.act);
  assert.equal(blocked.kind, "note");
  assert.match(blocked.text, /Target window changed since preview/);
  assert.equal(h.events.clickCalls, 0);
  assert.deepEqual(h.events.approvals, []);
});

test("bar entry point: active window handle changing during delayed confirmation scan blocks Run even if previous snapshot returns", async (t) => {
  const h = loadMainHarness(t, "advance");
  await h.command('save workflow go ["click Next"]');
  const shown = await h.command("preview workflow go");
  assert.equal(shown.kind, "notice");

  let release;
  let markEntered;
  const entered = new Promise((r) => (markEntered = r));
  h.setSnapshotHook(async () => {
    h.setSnapshotHook(null);
    markEntered();
    await new Promise((r) => (release = r));
  });
  const blockedPromise = h.next(shown.notice.right.act);
  await entered;
  // Change ONLY the active handle while leaving the snapshot window as "sample".
  h.setWindow("hwnd-2", "sample");
  release();
  const blocked = await blockedPromise;
  assert.equal(blocked.kind, "note");
  assert.match(blocked.text, /Target window changed since preview/);
  assert.equal(h.events.clickCalls, 0);
  assert.deepEqual(h.events.approvals, []);
  assert.deepEqual(h.app.result().events, []);
});

test("bar entry point: active window handle changing during run() handoff after confirmPreviewRun fails closed", async (t) => {
  const h = loadMainHarness(t, "advance");
  await h.command('save workflow go ["click Next"]');
  const shown = await h.command("preview workflow go");
  assert.equal(shown.kind, "notice");

  h.setBeginInputHook(() => {
    h.setWindow("hwnd-2", "sample");
  });
  const blocked = await h.next(shown.notice.right.act);
  assert.equal(blocked.kind, "note");
  assert.match(blocked.text, /Target window changed since preview/);
  assert.equal(h.events.clickCalls, 0);
  assert.deepEqual(h.events.approvals, []);
  assert.deepEqual(h.app.result().events, []);
});

test("TB-02 regressions: missing, reused-handle different-app, and disappearing target identities fail closed", async (t) => {
  const {
    previewSteps,
    previewTargetMatches,
  } = require("../app/workflow-preview");

  // 1. Missing target identity on a type step blocks previewSteps itself (canRun=false).
  const emptyWindow = { id: "", app: "", title: "", pinned: false };
  let prepared = null;
  const emptyPreview = await previewSteps({
    name: "fill-query",
    steps: [{ action: "type", field: "query", text: "synthetic-value" }],
    guard: {
      map: async () => [],
      lastMap: { window: "", truncated: false, available: false },
    },
    readWindow: async () => emptyWindow,
    onPrepared: (info) => (prepared = info),
  });
  assert.equal(emptyPreview.canRun, false);
  assert.equal(emptyPreview.counts.unavailable, 1);
  assert.equal(prepared?.canRun, false);

  // Two empty identities must never match for target-dependent actions.
  assert.equal(
    previewTargetMatches(
      {
        windowId: "",
        snapshotWindow: "",
        pinned: false,
        app: "",
        requiresTarget: true,
      },
      emptyWindow,
    ),
    false,
  );
  // Same handle with different known app must fail closed.
  assert.equal(
    previewTargetMatches(
      {
        windowId: "hwnd-1",
        snapshotWindow: "",
        pinned: false,
        app: "FixtureApp",
        requiresTarget: true,
      },
      { id: "hwnd-1", app: "OtherApp", pinned: false },
    ),
    false,
  );
  // Same handle with disappearing app identity must fail closed.
  assert.equal(
    previewTargetMatches(
      {
        windowId: "hwnd-1",
        snapshotWindow: "",
        pinned: false,
        app: "FixtureApp",
        requiresTarget: true,
      },
      { id: "hwnd-1", app: "", pinned: false },
    ),
    false,
  );

  // 2. Reused handle with different app during previewSteps cancels preview.
  let readCount = 0;
  const changedDuringPreview = await previewSteps({
    name: "fill-query",
    steps: [{ action: "type", field: "query", text: "synthetic-value" }],
    guard: {
      map: async () => [],
      lastMap: { window: "sample", truncated: false, available: true },
    },
    readWindow: async () => {
      readCount++;
      return readCount === 1
        ? { id: "hwnd-1", app: "FixtureApp", title: "Doc", pinned: false }
        : { id: "hwnd-1", app: "OtherApp", title: "Browser", pinned: false };
    },
  });
  assert.equal(changedDuringPreview.cancelled, true);
  assert.equal(changedDuringPreview.reason, "window-changed");
  assert.equal(changedDuringPreview.canRun, false);

  // 3. Full bar harness: empty identity on type step blocks preview Run with zero dispatch.
  const h = loadMainHarness(t, "advance");
  await h.command('save workflow typeq ["type {{query}}"]');
  h.setWindow("", "", "");
  h.setUnavailable(true);
  const emptyShown = await h.command(
    "preview workflow typeq with synthetic-value",
  );
  assert.equal(emptyShown.kind, "notice");
  assert.match(emptyShown.notice.body, /unavailable/i);
  assert.equal(
    emptyShown.notice.right.act.startsWith("workflow-preview:cancel:"),
    true,
  );
  assert.equal(h.events.typeCalls, 0);
  assert.deepEqual(h.events.approvals, []);

  // 4. Full bar harness: same handle reused with different app BEFORE confirmation and AFTER final wait.
  const h2 = loadMainHarness(t, "advance");
  await h2.command('save workflow go ["click Next"]');
  const shownBefore = await h2.command("preview workflow go");
  assert.equal(shownBefore.kind, "notice");
  h2.setWindow("hwnd-1", "sample", "OtherApp");
  const blockedBefore = await h2.next(shownBefore.notice.right.act);
  assert.equal(blockedBefore.kind, "note");
  assert.match(blockedBefore.text, /Target window changed since preview/);
  assert.equal(h2.events.clickCalls, 0);
  assert.deepEqual(h2.events.approvals, []);

  // Reused handle with different app AFTER confirmPreviewRun passes (during run() handoff/final wait).
  h2.setWindow("hwnd-1", "sample", null);
  const shownAfter = await h2.command("preview workflow go");
  assert.equal(shownAfter.kind, "notice");
  h2.setBeginInputHook(() => {
    h2.setWindow("hwnd-1", "sample", "OtherApp");
  });
  const blockedAfter = await h2.next(shownAfter.notice.right.act);
  assert.equal(blockedAfter.kind, "note");
  assert.match(blockedAfter.text, /Target window changed since preview/);
  assert.equal(h2.events.clickCalls, 0);
  assert.deepEqual(h2.events.approvals, []);

  // Disappearing app identity on same handle fails closed.
  h2.setBeginInputHook(null);
  h2.setWindow("hwnd-1", "sample", null);
  const shownDisappear = await h2.command("preview workflow go");
  h2.setBeginInputHook(() => {
    h2.setWindow("hwnd-1", "sample", "");
  });
  const blockedDisappear = await h2.next(shownDisappear.notice.right.act);
  assert.equal(blockedDisappear.kind, "note");
  assert.match(blockedDisappear.text, /Target window changed since preview/);
  assert.equal(h2.events.clickCalls, 0);
  assert.deepEqual(h2.events.approvals, []);

  // Positive control: unchanged target runs once and preserves approval.
  h2.setBeginInputHook(null);
  h2.setWindow("hwnd-1", "sample", null);
  const shownOk = await h2.command("preview workflow go");
  const okRun = await h2.next(shownOk.notice.right.act);
  assert.equal(okRun.kind, "done", okRun.text);
  assert.equal(h2.events.clickCalls, 1);
  assert.equal(h2.events.approvals.length, 1);

  // 5. R2 follow-up: app name alone with empty window ID and no snapshot window must NOT pass.
  const appOnlyWindow = { id: "", app: "Notes", title: "", pinned: false };
  const appOnlyPreview = await previewSteps({
    name: "fill-notes",
    steps: [{ action: "type", field: "note", text: "synthetic" }],
    guard: {
      map: async () => [],
      lastMap: { window: "", truncated: false, available: false },
    },
    readWindow: async () => appOnlyWindow,
  });
  assert.equal(appOnlyPreview.canRun, false);
  assert.equal(appOnlyPreview.counts.unavailable, 1);
  assert.equal(
    previewTargetMatches(
      {
        windowId: "",
        snapshotWindow: "",
        pinned: false,
        app: "Notes",
        requiresTarget: true,
      },
      appOnlyWindow,
    ),
    false,
  );

  // 6. R2 follow-up: "Open Notepad, then type" with no window in front must defer step 2 and allow run.
  let openTypePrepared = null;
  const openThenType = await previewSteps({
    name: "open-and-type",
    steps: [
      { action: "open", text: "Notepad" },
      { action: "type", field: "note", text: "hi" },
    ],
    guard: {
      map: async () => [],
      lastMap: { window: "", truncated: false, available: false },
    },
    readWindow: async () => ({ id: "", app: "", title: "", pinned: false }),
    onPrepared: (info) => (openTypePrepared = info),
  });
  assert.equal(openThenType.canRun, true);
  assert.equal(openThenType.steps[0].status, "ready");
  assert.equal(openThenType.steps[1].status, "deferred");
  assert.match(openThenType.steps[1].detail, /Target rechecked after step 1/);
  assert.equal(openTypePrepared?.target?.requiresTarget, false);
});
