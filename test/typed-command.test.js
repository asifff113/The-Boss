const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { createRequire } = require("node:module");
const { compileFunction } = require("node:vm");
const { EventEmitter } = require("node:events");
const { setImmediate: tick } = require("node:timers/promises");
const { longPause } = require("../app/commands");

function loadCommand(t, Client, driver = {}, cursor, options = {}) {
  const ipcMain = new EventEmitter();
  const handles = new Map();
  ipcMain.handle = (name, fn) => handles.set(name, fn);
  if (driver.gnome) t.after(() => ipcMain.emit("stop", {}));
  // Load the real command handler with no desktop, credentials, or provider.
  function stub(name, exports) {
    const id = require.resolve(name);
    const original = require.cache[id];
    require.cache[id] = { loaded: true, exports };
    t.after(() => {
      if (original) require.cache[id] = original;
      else delete require.cache[id];
    });
  }
  const display = {
    id: 1,
    bounds: { x: 0, y: 0, width: 1000, height: 800 },
    scaleFactor: 1,
  };
  stub("../app/open-windows", {
    list: () => options.windows ?? [],
    active: () => options.activeWindow?.() ?? null,
    title: () => "",
    bring: options.bringWindow ?? (async () => true),
  });
  stub("electron", {
    ipcMain,
    nativeImage: options.nativeImage,
    desktopCapturer: options.desktopCapturer,
    app: {
      commandLine: { appendSwitch() {} },
      relaunch() {},
      exit() {},
      requestSingleInstanceLock: () => false,
      quit() {},
      on() {},
      getVersion: () => "",
      getLoginItemSettings: () => ({}),
    },
    globalShortcut: { isRegistered: () => true, unregister() {} },
    screen: {
      getCursorScreenPoint: cursor,
      getPrimaryDisplay: () => display,
      getAllDisplays: () => [display, ...(options.displays ?? [])],
      getDisplayNearestPoint: ({ x }) =>
        [display, ...(options.displays ?? [])].find(
          ({ bounds }) => x >= bounds.x && x < bounds.x + bounds.width,
        ),
      getDisplayMatching: () => ({
        ...display,
        workArea: display.bounds,
        scaleFactor: options.scale?.() ?? 1,
      }),
      screenToDipRect: (_, rect) =>
        Object.fromEntries(
          Object.entries(rect).map(([key, value]) => [key, value / 2]),
        ),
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
  // The fixture uses one unscaled monitor unless it provides native geometry.
  driver.cursorPixels ??= cursor;
  driver.monitorPixels ??= (rect) => rect;
  stub("../app/native", driver);
  stub("../app/linux", { linux: () => driver });
  stub("../app/controls/platform", {
    platformAccess: () => options.access ?? { close() {} },
  });
  // Never raise a real window.
  stub("../app/controls/forward-mac", {
    bringForward: options.bringForward ?? (async () => false),
  });
  if (options.approve) {
    stub("../app/controls/review", {
      approve: options.approve,
      reviewing: () => false,
      reviewCount: () => 0,
      patchMatches: (before, after) => before === after,
    });
    stub("../app/controls/front", {
      ...require("../app/controls/front"),
      frontApp: () => ({ name: "Editor", pid: 42 }),
      frontWindow: () => "editor:42",
      keepFront: () => ({ stop() {} }),
    });
  }
  if (options.frontWindow) {
    stub("../app/controls/front", {
      ...require("../app/controls/front"),
      frontWindow: options.frontWindow,
      frontApp: () => null,
    });
    stub("../app/controls/window-mac", options.macSource);
  }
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
    reviewLevel: () => "all",
    slots: {},
  });
  if (options.capturesOff)
    stub("../app/windows-capture", { capturesOff: options.capturesOff });
  stub("../app/codex", { Subscription: Client });
  stub("../app/gemini", { Gemini: Client });
  stub("../app/minicpm", Client);
  const { wakeTranscribe } = options;
  if (wakeTranscribe)
    stub("../app/local-services", {
      ...require("../app/local-services"),
      async ready(_name, _fetch, _signal, options) {
        assert.equal(options.local, true);
      },
      async transcribe(audio, _fetch, _signal, _translate, mode) {
        assert.equal(mode.local, true);
        return wakeTranscribe(audio);
      },
    });
  const main = require.resolve("../app/main");
  // A real command must come from the bar's main frame.
  const ends = new EventEmitter();
  const webContents = {
    mainFrame: {},
    send(_channel, name, data) {
      if (name === "open") webContents.opened = data;
      if (name === "release") options.release?.();
      if (name === "media" && options.media) {
        const frame = options.media(data);
        if (frame === "no answer") return;
        queueMicrotask(() =>
          ipcMain.emit(
            "result",
            { sender: webContents, senderFrame: webContents.mainFrame },
            data.id,
            frame?.error ? null : frame,
            frame?.error,
          ),
        );
      }
      if (name === "lesson") webContents.lesson = data;
      if (name === "end") {
        webContents.last = data;
        ends.emit("end", data);
      }
    },
  };
  const fakeBar = {
    options,
    webContents,
    isDestroyed: () => false,
    isFocused: () => false,
    isVisible: () => true,
    show() {},
    focus() {},
  };
  compileFunction(
    fs.readFileSync(main, "utf8") +
      `
      bar=fakeBar;
      visibility={park(){},restore(){}};
      if (!fakeBar.options.media) guard.read=async()=>"same";
      if (fakeBar.options.foreground || fakeBar.options.frontWindow) {
        config = { oneWindow:true, reviewMode:"all", shareControls:true };
        if (fakeBar.options.foreground) windowOnly.foreground = fakeBar.options.foreground;
        fakeBar.showFromShortcut = show;
        fakeBar.selection = () => windowOnly.pin;
        fakeBar.inputPixels = () => monitorPixels(shared());
        fakeBar.prepareSelection = (target)=>{candidate=target};
        fakeBar.source = ()=>new Promise(resolve=>sharing.answer(resolve));
        fakeBar.act = act;
        fakeBar.observe = (frame)=>guard.observe(frame,true);
      }
      fakeBar.take = media;
      fakeBar.release = releaseScreen;
      if (fakeBar.options.config) {
        config = fakeBar.options.config;
        guard.observe = async (_, share) => (share ? "names" : "");
        fakeBar.settings = settings;
        fakeBar.open = show;
        fakeBar.stepped = () => (acted = true);
      }
      fakeBar.listening = () => (voice = true);
      fakeBar.busy = () => busy;
      fakeBar.turn = () => epoch;
      fakeBar.recordProgress = (actions, pending) => {
        rememberTaskWindow(underway);
        for (const action of actions) underway.verify(action);
        if (pending) underway.dispatch("press", "send");
      };
      if (fakeBar.options.persistentHarness) {
        const submitted = [];
        const realSubmit = submitRequest;
        submitRequest = (text) => {
          submitted.push(text);
        };
        fakeBar.persistent = {
          reset({
            wakeEnabled = false,
            wakeFree = true,
            active = false,
            armedUntil = 0,
            wakeUntil = 0,
          } = {}) {
            clearWakeWindow();
            clearPersistentConfirm(true);
            config = {
              ...config,
              wakeVoice: wakeEnabled,
              wakeFree,
            };
            busy = active;
            persistentQuestion = null;
            persistentConfirm = null;
            persistentSession = freshPersistentSession();
            persistentFailures = 0;
            const id = persistentMic.start(epoch);
            persistentArmed = armedUntil;
            persistentWakeUntil = wakeUntil;
            submitted.length = 0;
            return id;
          },
          hear(text, session = persistentMic.id) {
            return hearPersistent({ text, session });
          },
          state() {
            return {
              submitted: [...submitted],
              wakeUntil: persistentWakeUntil,
              armedUntil: persistentArmed,
              micOpen: persistentMic.open,
              busy,
            };
          },
          end() {
            submitRequest = realSubmit;
            endPersistent();
          },
        };
      }
      fakeBar.uncertain = () => {
        guard.unverified = true;
        guard.reason = "scroll";
        finish("done");
      };
    `,
    ["require", "__dirname", "fakeBar", "process"],
    { filename: main },
  )(
    createRequire(main),
    path.dirname(main),
    fakeBar,
    options.platform
      ? Object.create(process, {
          platform: { value: options.platform },
          env: { value: {} },
        })
      : process,
  );
  const [command] = ipcMain.listeners("command");
  const submit = (event, input, editor) =>
    command(
      { sender: webContents, senderFrame: webContents.mainFrame, ...event },
      input,
      editor,
    );
  const [next] = ipcMain.listeners("next");
  submit.last = () => webContents.last;
  submit.opened = () => webContents.opened;
  submit.diagnostics = (event) => handles.get("testAccess")(event);
  submit.choose = (value) =>
    handles.get("set")(
      { sender: webContents, senderFrame: webContents.mainFrame },
      "workScreen",
      value,
    );
  submit.permission = (action, event = {}) =>
    handles.get("permissions")(
      { sender: webContents, senderFrame: webContents.mainFrame, ...event },
      action,
    );
  submit.bar = fakeBar;
  submit.lesson = () => webContents.lesson;
  submit.retry = () => next({ sender: webContents }, "retry");
  submit.listen = () => handles.get("voice")({ sender: webContents }, false);
  submit.wake = () =>
    handles.get("wakeVoice")({
      sender: webContents,
      senderFrame: webContents.mainFrame,
    });
  submit.wakeAudio = (bytes, id) =>
    ipcMain.emit(
      "wakeAudio",
      { sender: webContents, senderFrame: webContents.mainFrame },
      bytes,
      id,
    );
  submit.next = (act) =>
    new Promise((resolve) => {
      ends.once("end", resolve);
      next({ sender: webContents }, act);
    });
  submit.stop = () => ipcMain.emit("stop", {});
  return submit;
}

test("a late typed command failure cannot stop its replacement", async (t) => {
  const attempts = [];
  const errors = [];
  let restartOnAsk = false;
  class Client {
    constructor(_, callbacks) {
      this.interrupt = callbacks.cancel;
    }
    ask() {
      if (restartOnAsk) this.interrupt();
      const attempt = Promise.withResolvers();
      attempts.push(attempt);
      return attempt.promise;
    }
    fail(message) {
      errors.push(message);
    }
  }
  const command = loadCommand(t, Client);
  const first = command({}, "Describe this picture");
  await tick();
  const second = command({}, "Describe the other picture");
  await tick();
  assert.equal(attempts.length, 2);
  attempts[0].reject(Error("stale"));
  await first;
  assert.deepEqual(errors, []);
  attempts[1].reject(Error("current"));
  await second;
  assert.deepEqual(errors, ["current"]);

  // OpenAI Realtime interrupts synchronously at the start of ask().
  restartOnAsk = true;
  const third = command({}, "Describe the last picture");
  await tick();
  attempts[2].reject(Error("current after restart"));
  await third;
  assert.deepEqual(errors, ["current", "current after restart"]);
});

// On Plasma the choice of a screen takes the keyboard. That looked like the
// person taking over, and Carry on only opened the same choice again.
for (const unsupported of [true, false])
  test(
    unsupported
      ? "a desktop that isn’t supported says so instead of pausing in a loop"
      : "a supported desktop can still carry on after a pause",
    async (t) => {
      const errors = [
        "Paused · You took control",
        "Paused · The target changed. Ask again.",
      ];
      class Client {
        async ask() {
          throw Error(errors[0]);
        }
        fail(message) {
          this.failed(message);
        }
        constructor(_, { error }) {
          this.failed = error;
        }
        close() {}
      }
      const driver = { unsupported };
      const command = loadCommand(t, Client, driver, () => ({ x: 0, y: 0 }));
      t.after(() => command.stop());
      for (; errors.length; errors.shift()) {
        await command({}, "Describe this picture");
        const { kind, notice } = command.last();
        if (unsupported) {
          assert.equal(kind, "notice");
          assert.match(notice.text, /^Use GNOME, Hyprland or an X11 session/);
          assert.equal(notice.left, undefined);
          assert.equal(notice.right.act, "dismiss");
        } else if (kind !== "paused") assert.equal(notice.right.act, "carry");
      }
    },
  );

test("a screen that doesn’t answer isn’t blamed on the AI or the internet", async (t) => {
  const { trouble } = require("../app/trouble");
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let asked = 0;
  const errors = [];
  class Client {
    constructor(_, { frame }) {
      this.frame = frame;
    }
    ask() {
      return this.frame();
    }
    fail(message) {
      errors.push(message);
    }
    close() {}
  }
  const command = loadCommand(t, Client, {}, () => ({ x: 0, y: 0 }), {
    media: () => (asked++, "no answer"),
  });
  const request = command({}, "Describe this picture");
  while (!asked) {
    await tick();
    t.mock.timers.tick(100);
  }
  t.mock.timers.tick(25000);
  await request;
  const tr = (words) => words;
  for (const connection of ["chatgpt", "google", "ollama", "custom"]) {
    const page = trouble(errors[0], { connection, platform: "darwin", tr });
    assert.equal(page.id, "other", connection);
    assert.equal(page.text, "TB couldn’t see the screen.");
    assert.equal(page.right.act, "retry");
  }
  command.stop();
});
test("AIs that button names don’t help never get them, whatever was saved", async (t) => {
  for (const [provider, shared] of [
    ["chatgpt", true],
    ["routerlive", true],
    ["gemini", false],
    ["minicpm", false],
  ])
    for (const shareControls of [true, false]) {
      let client;
      class Client {
        constructor(_, callbacks) {
          client = callbacks;
        }
        async ask() {}
        close() {}
      }
      const command = loadCommand(t, Client, {}, () => ({ x: 0, y: 0 }), {
        config: { provider, shareControls },
      });
      await command({}, "Describe this picture");
      const on = shared && shareControls;
      assert.equal(client.controlRefs, on, provider);
      // TB still reads them on this computer for its own checks.
      assert.equal(await client.observe({}), on ? "names" : "", provider);
      assert.equal(await client.observe({}, false), "", provider);
      // Settings only offers a switch that does something.
      const { controlNames, shareControls: shown } = command.bar.settings();
      assert.deepEqual([controlNames, shown], [shared, on], provider);
      command.stop();
    }
});

test("a request that takes long pauses and carries on where it was", async (t) => {
  const asked = [];
  class Client {
    constructor(_, callbacks) {
      Object.assign(this, callbacks);
    }
    async ask(text) {
      asked.push(text);
      this.error(longPause);
    }
    close() {}
    interrupt() {}
  }
  const command = loadCommand(t, Client, {}, () => ({ x: 0, y: 0 }));
  await command({}, "Fill in the list");
  const { kind, notice } = command.last();
  assert.equal(kind, "notice");
  assert.equal(notice.title, "Paused");
  assert.equal(
    notice.text,
    "This is taking a while. Check the screen, then carry on if it’s going well.",
  );
  assert.deepEqual(
    [notice.left, notice.right],
    [
      { label: "Stop", act: "dismiss" },
      { label: "Carry on", act: "carry" },
    ],
  );
  // It mustn't start over. Half of the list is already there.
  await command.next("carry");
  assert.match(asked[1], /^Carry on with this request.*Fill in the list$/);
  command.stop();
});

for (const scenario of [
  "verified progress",
  "one verified step",
  "an unconfirmed send",
  "a foreground change before the limit",
  "a foreground change during handoff",
  "Stop before handoff",
]) {
  test(`a Windows round limit with ${scenario}`, async (t) => {
    const requests = [];
    const closed = new Set();
    let active = 1n;
    class Client {
      constructor(_, callbacks) {
        Object.assign(this, callbacks);
      }
      async ask(text) {
        const completion = Promise.withResolvers();
        requests.push({
          client: this,
          text,
          roundLimit: () => {
            this.error(longPause);
            completion.resolve();
          },
        });
        await completion.promise;
      }
      interrupt() {
        this.cancel();
      }
      close() {
        closed.add(this);
      }
    }
    const command = loadCommand(
      t,
      Client,
      { active: () => active, typing: () => false, pressing: () => false },
      () => ({ x: 0, y: 0 }),
      {
        platform: "win32",
        windows: [
          { window: 1n, file: "editor.exe" },
          { window: 2n, file: "browser.exe" },
        ],
        activeWindow: () => active,
        bringWindow: () => assert.fail("Automatic work cannot take foreground"),
      },
    );
    t.after(command.stop);
    const text = "Fill in the list";
    const first = command({}, text);
    await soon();
    assert.equal(requests[0]?.text, text);
    command.bar.recordProgress(
      scenario === "one verified step" ? ["type"] : ["click", "type"],
      scenario === "an unconfirmed send",
    );
    if (scenario === "a foreground change before the limit") active = 2n;
    requests[0].roundLimit();
    if (scenario === "a foreground change during handoff") active = 2n;
    if (scenario === "Stop before handoff") command.stop();
    await first;
    await soon();

    if (scenario !== "verified progress") {
      assert.equal(requests.length, 1);
      if (scenario === "a foreground change during handoff") {
        assert.equal(command.last()?.kind, "paused");
        assert.match(command.last().text, /The target changed/);
      } else if (scenario !== "Stop before handoff") {
        assert.equal(command.last()?.notice?.title, "Paused");
      }
      return;
    }
    assert.equal(requests.length, 2);
    assert(closed.has(requests[0].client));
    assert.notEqual(requests[1].client, requests[0].client);
    assert.match(requests[1].text, /type \/ visible change/);
    assert.match(requests[1].text, /This is the same task/);
    assert.match(
      requests[1].text,
      /look at the screen first.*Fill in the list$/,
    );
    requests[1].roundLimit();
    await soon();
    assert.equal(
      requests.length,
      2,
      "Old progress must not renew a new segment",
    );
    assert.equal(command.last()?.notice?.title, "Paused");
  });
}

test("a pause never looks like a finished request", async (t) => {
  for (const message of [
    "Paused. Ask to continue.",
    "Paused a repeated action. Ask to continue.",
  ]) {
    class Client {
      constructor(_, callbacks) {
        this.done = callbacks.done;
      }
      async ask() {
        command.bar.stepped();
        this.done(message);
      }
      close() {}
    }
    const command = loadCommand(t, Client, {}, () => ({ x: 0, y: 0 }), {
      config: { provider: "gemini" },
    });
    await command({}, "Fill in the list");
    const { kind, text } = command.last();
    command.stop();
    assert.deepEqual([kind, text], ["reply", message]);
  }
});

test("only a held Enter waits and takeover prevents dispatch", async (t) => {
  const attempts = [];
  class Client {
    constructor(_, callbacks) {
      this.interrupt = callbacks.cancel;
    }
    async ask(text) {
      attempts.push(text);
    }
  }
  let active = "first-window";
  let x = 0;
  let held = true;
  let change;
  const checks = [];
  const driver = {
    active: () => active,
    enterHeld: () => held,
    async waitForEnterRelease({ interrupted }) {
      checks.push(interrupted());
      change();
      const paused = interrupted();
      checks.push(paused);
      if (paused) throw Error("Paused · You took control");
    },
  };
  const command = loadCommand(t, Client, driver, () => ({ x, y: 0 }));
  change = () => (active = "replacement-window");
  await command({}, "Describe the first picture");
  assert.deepEqual(attempts, []);
  // Only Linux shares one pointer with the person, so only there a moving
  // mouse takes over.
  const shared = process.platform === "linux";
  change = () => (x += 80);
  await command({}, "Describe the second picture");
  assert.deepEqual(checks, [false, true, false, shared]);
  assert.equal(attempts.length, shared ? 0 : 1);
  attempts.length = 0;

  change = () => (held = false);
  await command({}, "Describe the third picture");
  // A button submit may have no foreground window as the bar blurs.
  active = null;
  await command({}, "Describe the fourth picture");
  assert.deepEqual(checks, [false, true, false, shared, false, false]);
  assert.deepEqual(attempts, [
    "Describe the third picture",
    "Describe the fourth picture",
  ]);
});

test("Stop during a Linux scroll result prevents further reads and input, a moving mouse doesn’t", async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "workflows-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  for (const stopping of [true, false]) {
    const scrolls = [];
    let frames = 0;
    const command = loadCommand(
      t,
      null,
      { typing: () => false, scroll: (dy) => scrolls.push(dy) },
      () => ({ x: frames >= 2 ? 180 : 100, y: 100 }),
      {
        platform: "linux",
        access: { close() {}, run: async () => null },
        media: () => {
          if (++frames === 2 && stopping) command.stop();
          return "unchanged";
        },
      },
    );
    t.after(command.stop);
    require("electron").app.getPath = () => directory;
    await command({}, 'save workflow twice ["scroll down","scroll down"]');
    await command({}, "run workflow twice");
    // The page stays the same, so the second scroll waits for an answer.
    assert.deepEqual(scrolls, [600]);
    if (stopping) assert.equal(frames, 2);
    else {
      assert.ok(frames > 2);
      assert.equal(command.last().kind, "notice");
    }
  }
});

test("Hyprland setup checks one local image only on an explicit screen request", async (t) => {
  const captures = [];
  let empty = true;
  let stop;
  const command = loadCommand(
    t,
    null,
    {
      hypr: true,
      monitor: async () => {
        stop?.();
        return { name: "DP-1" };
      },
      screenshot: async (name) => {
        captures.push(name);
        return Buffer.from("synthetic");
      },
    },
    null,
    {
      platform: "linux",
      nativeImage: {
        createFromBuffer: (bytes) => {
          assert.equal(bytes.toString(), "synthetic");
          return { isEmpty: () => empty };
        },
      },
      media: assert.fail,
    },
  );
  await command.permission("input");
  assert.throws(
    () => command.permission("screen", { senderFrame: {} }),
    /Unknown window/,
  );
  assert.deepEqual(captures, []);
  await assert.rejects(command.permission("screen"), /screen/i);
  empty = false;
  const result = await command.permission("screen");
  assert.doesNotMatch(JSON.stringify(result), /synthetic|DP-1/);
  stop = command.stop;
  await assert.rejects(command.permission("screen"), /aborted|Cancelled/);
  assert.deepEqual(captures, ["DP-1", "DP-1"]);
});

test("X11 setup releases the test stream on successful and failed decoding", async (t) => {
  let requests = 0,
    released = 0;
  const command = loadCommand(t, null, { x11: true }, null, {
    platform: "linux",
    media: ({ kind }) => {
      assert.equal(kind, "frame");
      requests++;
      return "synthetic";
    },
    nativeImage: {
      createFromDataURL: (data) => {
        assert.equal(data, "synthetic");
        return { isEmpty: () => requests > 1 };
      },
    },
    release: () => released++,
  });
  await command.permission("screen");
  assert.equal(released, 1);
  await assert.rejects(command.permission("screen"), /screen/i);
  assert.equal(released, 2);
  assert.equal(requests, 2);
});

test("GNOME asks to share for workflow replay only", async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "workflows-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const file = path.join(directory, "workflows.json");
  let requests = 0;
  const driver = {
    gnome: true,
    ready: () => true,
    async open() {
      requests++;
      throw Error("Sharing declined");
    },
  };
  const command = loadCommand(t, null, driver);
  const getPath = t.mock.fn(() => directory);
  require("electron").app.getPath = getPath;
  await command({}, 'save workflow demo ["scroll down"]');
  await command({}, "Please list workflows");
  await command({}, "delete workflow");
  assert.equal(requests, 0);
  assert.equal(getPath.mock.callCount(), 3);
  assert.deepEqual(JSON.parse(fs.readFileSync(file)), {
    demo: ["scroll down"],
  });

  await command({}, "Run workflow demo");
  assert.equal(requests, 1);
  assert.equal(getPath.mock.callCount(), 3);

  await command({}, "delete workflow demo");
  assert.equal(requests, 1);
  assert.deepEqual(JSON.parse(fs.readFileSync(file)), {});
});

test("typed learning needs an explicit review and an edit bound to that review", async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "lesson-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const file = path.join(directory, "workflows.json");
  const asked = [],
    scrolls = [];
  let voice;
  class Client {
    constructor(_, callbacks) {
      voice = this.callbacks = callbacks;
      this.interrupt = callbacks.cancel;
    }
    async ask(text) {
      asked.push(text);
      this.callbacks.done("Private model answer");
    }
    close() {}
  }
  const driver = {
    active: () => "editor",
    typing: () => false,
    scroll: (dy) => scrolls.push(dy),
  };
  const submit = loadCommand(t, Client, driver, () => ({ x: 0, y: 0 }));
  t.after(submit.stop);
  require("electron").app.getPath = () => directory;
  await submit({ senderFrame: {} }, "learn workflow denied");
  assert.equal(submit.lesson(), undefined);
  await submit({}, "learn workflow");
  await submit({}, "review workflow");
  assert.equal(submit.lesson(), undefined);
  await submit({}, "learn workflow Read Page");
  assert.deepEqual(submit.lesson(), { count: 0 });
  assert.match(submit.last().text, /ChatGPT/);
  await submit({}, "review workflow");
  assert.deepEqual(submit.lesson(), { count: 0 });
  await submit({}, "scroll down");
  await submit({}, "a little more");
  assert.deepEqual(scrolls, [600, 200]);
  await submit({}, "Describe the example");
  assert.deepEqual(submit.lesson(), { count: 2 });
  await submit({}, "learn workflow another");
  await submit({}, 'save workflow skip ["new tab"]');
  await submit({}, "review workflow");
  const { draft, editor } = submit.lesson();
  assert.equal(
    draft,
    'save workflow read-page ["scroll down 600","scroll down 200"]',
  );
  assert.match(submit.last().text, /scroll down 200/);
  assert(!fs.existsSync(file));
  for (const input of [
    "arbitrary private text",
    "browser type Search = secret",
    "scroll down",
    "delete workflow existing",
    "run workflow existing",
    'save workflow bad ["type private"]',
  ]) {
    await submit({}, input, editor);
    await submit.retry();
    assert.equal(submit.lesson().editor, editor);
    assert.equal(submit.last().kind, "reply");
    assert(!fs.existsSync(file));
  }
  await submit({ senderFrame: null }, draft, editor);
  await submit({}, draft);
  assert(!fs.existsSync(file));
  await submit({}, "cancel workflow", editor);
  assert.equal(submit.lesson(), null);
  await submit({}, draft, editor);
  await submit({}, "private text", editor);
  assert(!fs.existsSync(file));
  await submit({}, "learn workflow read");
  await submit({}, "scroll down");
  await submit({}, "review workflow");
  const current = submit.lesson();
  await submit({}, current.draft, editor);
  assert(!fs.existsSync(file));
  await Promise.all([
    submit({}, current.draft.replace("read", "edited"), current.editor),
    submit({}, current.draft.replace("read", "duplicate"), current.editor),
  ]);
  assert.deepEqual(JSON.parse(fs.readFileSync(file)), {
    edited: ["scroll down 600"],
  });
  assert.equal(submit.lesson(), null);
  assert.equal(
    voice.workflow("Please review workflow"),
    "Type workflow learning commands in the bar.",
  );
  await submit.retry();
  assert.deepEqual(asked, ["Describe the example"]);
  assert.deepEqual(scrolls, [600, 200, 600]);
});

test("learning the find command keeps the original search out of review and storage", async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "lesson-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const file = path.join(directory, "workflows.json");
  const keys = [];
  const typed = [];
  const driver = {
    active: () => "editor",
    typing: () => false,
    press: (key) => keys.push(key),
    type: (fragment) => typed.push(fragment),
  };
  const submit = loadCommand(t, null, driver, () => ({ x: 0, y: 0 }), {
    access: { close() {}, run: async () => null },
    approve: async () => false,
  });
  t.after(submit.stop);
  require("electron").app.getPath = () => directory;
  await submit({}, "learn workflow find-text");
  await submit({}, "find on page");
  await submit({}, "type ferry tickets");
  assert.deepEqual(keys, ["primary+f"]);
  assert.equal(typed.flat().join(""), "ferry tickets");
  await submit({}, "review workflow");
  const { draft, editor } = submit.lesson();
  assert.equal(
    draft,
    'save workflow find-text ["find on page","type {{text}}"]',
  );
  assert.doesNotMatch(submit.last().text, /ferry tickets/);
  assert(!fs.existsSync(file));
  await submit({}, draft.replace("{{text}}", "{{query}}"), editor);
  assert.deepEqual(JSON.parse(fs.readFileSync(file)), {
    "find-text": ["find on page", "type {{query}}"],
  });
  await submit.retry();
  assert.equal(typed.flat().join(""), "ferry tickets");
});

test("stop, inactivity, a failed action and late input erase the entire lesson", async (t) => {
  const gate = Promise.withResolvers();
  const entered = Promise.withResolvers();
  let fail = false;
  const driver = {
    active: () => "editor",
    typing: () => false,
    async scroll(dy) {
      if (fail) throw Error("Paused · You took control");
      if (dy === 100) {
        entered.resolve();
        await gate.promise;
      }
    },
  };
  const submit = loadCommand(t, null, driver, () => ({ x: 0, y: 0 }));
  t.after(submit.stop);
  await submit({}, "learn workflow original");
  await submit({}, "scroll down");
  const pending = submit({}, "scroll down 100");
  await Promise.race([
    entered.promise,
    pending.then(() =>
      assert.fail("Scroll finished without reaching the driver"),
    ),
  ]);
  submit.stop();
  await submit({}, "learn workflow replacement");
  gate.resolve();
  await pending;
  assert.deepEqual(submit.lesson(), { count: 0 });
  await submit({}, "scroll up");
  assert.deepEqual(submit.lesson(), { count: 1 });
  fail = true;
  await submit({}, "scroll down");
  assert.equal(submit.lesson(), null);
  await submit({}, "review workflow");
  assert(!submit.lesson());
  t.mock.timers.enable({ apis: ["setTimeout"] });
  await submit({}, "learn workflow idle");
  t.mock.timers.tick(300001);
  assert.equal(submit.lesson(), null);
});

test("only verified provider actions enter a draft, with no prompt, frame or answer", async (t) => {
  const scrolls = [];
  let frame = "Private screenshot";
  class Client {
    constructor(_, callbacks) {
      this.callbacks = callbacks;
      this.interrupt = callbacks.cancel;
    }
    async ask() {
      await this.callbacks.observe(frame, false);
      await this.callbacks.bind(frame)([{ action: "scroll", dy: 413 }]);
      this.callbacks.done("Private model answer");
    }
    fail(message) {
      assert.fail(message);
    }
    close() {}
  }
  const driver = {
    active: () => "editor",
    typing: () => false,
    scroll: (dy) => scrolls.push(dy),
  };
  const submit = loadCommand(t, Client, driver, () => ({ x: 0, y: 0 }), {
    access: { close() {}, run: async () => null },
    nativeImage: {
      createFromDataURL: (name) => ({
        isEmpty: () => false,
        getSize: () => ({ width: 128, height: 128 }),
        toBitmap: () => {
          const pixels = Buffer.alloc(128 * 128 * 4);
          for (let y = 0; y < 128; y++) {
            // A scroll moves the same rows upwards. An unchanged picture
            // cannot be verified, even if the provider claims success.
            const row = y + (name === "same" ? 17 : 0);
            pixels.fill(
              Math.abs(Math.floor(Math.sin(row * 45) * 100000)) % 230,
              y * 512,
              (y + 1) * 512,
            );
          }
          return pixels;
        },
      }),
    },
  });
  t.after(submit.stop);
  await submit({}, "learn workflow reports");
  await submit({}, "Private task");
  await submit({}, "review workflow");
  assert.equal(
    submit.lesson()?.draft,
    'save workflow reports ["scroll down 413"]',
  );
  assert.doesNotMatch(submit.last().text, /Private/);
  submit.stop();
  // The provider now claims success despite the desktop showing no change.
  frame = "same";
  await submit({}, "learn workflow reports");
  await submit({}, "scroll down");
  await submit({}, "Private task");
  assert.equal(submit.lesson(), null);
  assert.equal(submit.last().kind, "notice");
  assert.deepEqual(scrolls, [413, 600, 413]);
});

test("a different window or nested frame cannot submit a typed or browser command", async (t) => {
  const attempted = [];
  class Client {
    constructor(_, callbacks) {
      this.interrupt = callbacks.cancel;
    }
    async ask(text) {
      attempted.push(text);
    }
  }
  const command = loadCommand(t, Client);
  for (const event of [
    { sender: {} },
    { senderFrame: {} },
    { sender: null },
    { senderFrame: null },
  ]) {
    await command(event, "Describe the screen");
    await command(event, "browser type Search = test");
  }
  assert.deepEqual(attempted, []);
  await command({}, "Describe the second screen");
  assert.deepEqual(attempted, ["Describe the second screen"]);
});

test("retrying a numbered command stays local after its badges disappear", async (t) => {
  const asked = [],
    prompts = [],
    presses = [];
  let voice,
    onEndReason = "cancel",
    pause = false;
  class Client {
    constructor(_, callbacks) {
      voice = callbacks;
      this.interrupt = callbacks.cancel;
      this.done = callbacks.done;
    }
    async ask(text) {
      asked.push(text);
      this.done("ok");
    }
    close() {}
  }
  const driver = {
    active: () => "editor",
    monitorPixels: (bounds) => bounds,
    cursorPixels: () => ({ x: 0, y: 0 }),
    typing: () => false,
    enterHeld: () => pause,
    async waitForEnterRelease() {
      throw Error("Paused · The target changed. Ask again.");
    },
    click: () => presses.push("click"),
  };
  const access = {
    close() {},
    async run(method) {
      if (method === "snapshot")
        return {
          window: "editor",
          controls: [100, 400].map((x) => ({
            id: String(x),
            role: "button",
            name: "Save",
            x,
            y: 50,
            width: 60,
            height: 30,
          })),
        };
      if (method === "matches") return true;
      presses.push(method);
      return true;
    },
  };
  const submit = loadCommand(t, Client, driver, () => ({ x: 0, y: 0 }), {
    access,
    approve: async (proposal, _, { onEnd }) => {
      prompts.push(proposal.item.number);
      onEnd(onEndReason, "Click Save?");
      return false;
    },
  });
  t.after(submit.stop);
  const missing = {
    kind: "note",
    text: "No matching number. Try “show numbers”.",
  };
  for (const why of ["cancel", "timeout"]) {
    onEndReason = why;
    await submit({}, "show numbers");
    await submit({}, "click 2");
    const { notice } = submit.last();
    assert.equal(notice?.id, why === "cancel" ? "cancelled" : "timeout");
    assert.equal(notice.right.act, "carry");
    await submit.next(notice.right.act);
    assert.deepEqual(asked, []);
    assert.deepEqual(submit.last(), missing);
  }
  assert.deepEqual(prompts, [2, 2]);
  // These mean something else once the badges are gone. An interrupted
  // selection must never turn into a plain click or a model request.
  for (const text of ["click", "click # 2", "click Save"]) {
    await submit({}, "show numbers");
    pause = true;
    await submit({}, text);
    pause = false;
    assert.equal(submit.last().notice?.right.act, "carry");
    for (const retry of ["carry", "retry"]) {
      await submit.next(retry);
      assert.deepEqual(submit.last(), missing);
    }
  }
  assert.deepEqual(asked, []);
  assert.deepEqual(presses, []);
  await submit({}, "Describe this picture");
  await submit.next("carry");
  // Local speech recognition checks workflows before numbered controls.
  // A new spoken selection must replace the earlier model request.
  for (const text of ["show numbers", "click Save"]) {
    assert.equal(voice.workflow(text), undefined);
    await voice.numbers(text);
  }
  await submit.next("carry");
  assert.deepEqual(submit.last(), missing);
  assert.deepEqual(presses, []);
  assert.deepEqual(asked, [
    "Describe this picture",
    "Carry on with this request. Part of it may already be done, so look at the screen first: Describe this picture",
  ]);
});

test("computer commands stay local, and diagnostic IPC rejects an unrelated frame", async (t) => {
  const submit = loadCommand(
    t,
    class {
      constructor() {
        assert.fail("no client");
      }
    },
  );
  t.after(submit.stop);
  await submit({}, "check my computer");
  assert.equal(submit.opened(), "access");
  await submit({}, "use this window");
  assert.match(submit.last().text, /Turn on One window only/);
  await submit({}, "use this window private sample");
  assert.doesNotMatch(submit.last().text, /private/);
  await assert.rejects(
    submit.diagnostics({ sender: submit.bar.webContents, senderFrame: {} }),
    /current task/,
  );
});

// "Move the pointer onto the selected display" made no sense if none was chosen.
test("without a chosen screen, the computer check is about the one with the pointer", async (t) => {
  const bounds = { x: 1000, y: 0, width: 1600, height: 900 };
  const submit = loadCommand(t, class {}, {}, () => ({ x: 1200, y: 300 }), {
    platform: "win32",
    displays: [{ id: 2, bounds, scaleFactor: 1.5 }],
    media: () => ({ value: "data:image/jpeg;base64,QUJD" }),
    nativeImage: { createFromDataURL: () => ({ isEmpty: () => false }) },
  });
  const { webContents } = submit.bar;
  const event = { sender: webContents, senderFrame: webContents.mainFrame };
  const check = async () => {
    const rows = await submit.diagnostics(event);
    const row = (name) => rows.find((r) => r.name === name);
    return [row("Display").detail, row("Pointer").ok];
  };
  assert.deepEqual(await check(), ["1600 × 900 · 150%", true]);
  // A chosen screen stays, wherever the pointer is.
  await submit.choose(1);
  assert.deepEqual(await check(), ["1000 × 800 · 100%", false]);
});

test("window selection, reviewed native press, capture and Stop stay bound to the same source", async (t) => {
  const frame = { x: 100, y: 80, width: 800, height: 600 };
  const workArea = { x: 0, y: 20, width: 1080, height: 940 };
  const pin = {
    id: "123",
    token: "w",
    frame,
    display: { id: 1, bounds: frame, workArea, scaleFactor: 1, rotation: 0 },
  };
  let focus = pin;
  let changeAtApproval = false;
  const events = [];
  const control = {
    id: "one",
    role: "button",
    name: "Next",
    x: 480,
    y: 365,
    width: 40,
    height: 30,
  };
  const submit = loadCommand(
    t,
    class {
      constructor() {
        assert.fail("no model");
      }
    },
    {
      active: () => 123n,
      typing: () => false,
      click: assert.fail,
      press: assert.fail,
      move: assert.fail,
    },
    () => ({ x: 200, y: 200 }),
    {
      foreground: async () => focus,
      desktopCapturer: {
        getSources: async (options) => {
          assert.deepEqual(options, {
            types: ["window"],
            thumbnailSize: { width: 0, height: 0 },
            fetchWindowIcons: false,
          });
          return [{ id: "screen:123:0" }, { id: "window:123:0" }];
        },
      },
      media: (data) => {
        assert.equal(data.windowOnly, true);
        return events.includes("press") ? "after" : "before";
      },
      access: {
        close() {},
        run: async (method) => {
          if (method === "snapshot")
            return { window: "w", controls: [control] };
          if (method === "press") events.push("press");
          return true;
        },
      },
      approve: async (proposal, _, { display }) => {
        assert.deepEqual(display.workArea, workArea);
        assert.equal(proposal.item.name, "Next");
        events.push("review");
        if (changeAtApproval) focus = { ...pin, token: "other" };
        return true;
      },
    },
  );
  t.after(submit.stop);
  const bar = submit.bar;
  assert.equal(await bar.source(), null);
  await submit({}, "private request");
  assert.match(submit.last().text, /shortcut/);
  bar.prepareSelection("different");
  await submit({}, "use this window");
  assert.equal(await bar.source(), null);
  bar.prepareSelection("w");
  await submit({}, "use this window");
  assert.equal(submit.last().text, "Using this window only.");
  assert.deepEqual(await bar.source(), { video: { id: "window:123:0" } });
  assert.equal(await bar.take("frame"), "before");
  await assert.rejects(bar.take("record", 1), /One window only/);
  const click = { action: "click", x: 500, y: 500 };
  await bar.observe("before");
  await assert.rejects(
    bar.act([click, { action: "open", text: "browser" }]),
    /One window only/,
  );
  await assert.rejects(bar.act([{ ...click, x: 10 }]), /One window only/);
  assert.deepEqual(events, []);
  await bar.act([click]);
  assert.deepEqual(events, ["review", "press"]);
  changeAtApproval = true;
  await bar.observe("after");
  await assert.rejects(bar.act([click]), /shortcut/);
  assert.deepEqual(events, ["review", "press", "review"]);
  assert.equal(await bar.source(), null);
  await assert.rejects(bar.take("frame"), /shortcut/);
  focus = pin;
  submit.stop();
  assert.equal(await bar.source(), null);
  await assert.rejects(bar.take("frame"), /shortcut/);
});
test("Look again can inspect a model result but cannot execute more desktop actions", async (t) => {
  const inputs = [];
  let blocked = false;
  class Client {
    constructor(_, callbacks) {
      this.callbacks = callbacks;
      this.interrupt = callbacks.cancel;
    }
    async ask(text) {
      inputs.push(text);
      if (inputs.length === 1) return;
      await assert.rejects(
        this.callbacks.act([{ action: "scroll", dy: 40 }]),
        /only checks/,
      );
      blocked = true;
      this.callbacks.done("I looked again");
    }
    close() {}
  }
  const submit = loadCommand(t, Client, { scroll: assert.fail });
  t.after(submit.stop);
  await submit({}, "Read a document");
  submit.bar.uncertain();
  assert.equal(submit.last().notice.right.act, "carry");
  await submit.next("carry");
  assert.equal(blocked, true);
  assert.equal(inputs.length, 2);
  assert.match(inputs[1], /without taking any action/);
});

test("words spoken after Look again are a new request, with its actions and local commands", async (t) => {
  for (const [localVoice, interrupted] of [
    [true, false],
    [true, true],
    // Here the AI hears people directly.
    [false, false],
    [false, true],
  ]) {
    let spoken;
    const scrolls = [];
    const asked = [];
    class Client {
      constructor(_, callbacks) {
        spoken = callbacks;
        this.interrupt = callbacks.cancel;
      }
      async ask(text) {
        asked.push(text);
        // New speech can also cut the look at the result short.
        if (asked.length === 2 && !interrupted) spoken.done("It scrolled");
      }
      close() {}
    }
    const submit = loadCommand(
      t,
      Client,
      {
        active: () => 7n,
        typing: () => false,
        scroll: (...args) => scrolls.push(args),
      },
      () => ({ x: 10, y: 10 }),
      { config: { localVoice, reviewMode: "never" } },
    );
    t.after(submit.stop);
    await submit({}, "Read a document");
    submit.bar.uncertain();
    submit.bar.listening();
    const looked = submit.next("carry");
    if (!interrupted) await looked;
    await tick();
    assert.equal(asked.length, 2);
    spoken.cancel();
    spoken.status("Listening…");
    if (localVoice) {
      // This one must stay on the computer. Nothing returned means that it
      // goes to the AI.
      assert.equal(
        spoken.workflow("browser open https://example.com"),
        "Type browser commands in the bar.",
      );
      assert.equal(spoken.workflow("scroll down"), undefined);
    }
    await spoken.act([{ action: "scroll", dy: 40 }], true);
    assert.equal(scrolls.length, 1);
  }
});

test("voice that was still connecting leaves a newer request running", async (t) => {
  const connected = Promise.withResolvers();
  const answered = Promise.withResolvers();
  class Client {
    constructor(_, callbacks) {
      this.interrupt = callbacks.cancel;
      this.voiceReady = () => connected.promise;
    }
    ask() {
      return answered.promise;
    }
    close() {}
  }
  const submit = loadCommand(t, Client);
  t.after(submit.stop);
  const listening = submit.listen();
  await tick();
  assert.equal(submit.bar.busy(), true);
  const request = submit({}, "Describe this picture");
  await tick();
  connected.resolve();
  assert.equal(await listening, undefined);
  // Without this, the menu has no Stop while the request goes on.
  assert.equal(submit.bar.busy(), true);
  answered.resolve();
  await request;
});

test("Carry on in a live conversation never repeats an older typed request", async (t) => {
  let live;
  const asked = [];
  class Client {
    constructor(_, callbacks) {
      live = callbacks;
      this.interrupt = callbacks.cancel;
    }
    async ask(text) {
      asked.push(text);
      live.done("Bought");
    }
    close() {}
  }
  const submit = loadCommand(t, Client);
  t.after(submit.stop);
  await submit({}, "Buy the tickets");
  submit.bar.listening();
  live.status("Thinking…");
  live.done("Paused · The target changed. Ask again.");
  assert.equal(submit.last().notice.right.act, "carry");
  submit.next("carry");
  await tick();
  assert.deepEqual(asked, ["Buy the tickets"]);
});

for (const platform of ["darwin", "win32", "linux"]) {
  test(
    platform +
      " window selection binds the pre-shortcut foreground identity and native geometry",
    async (t) => {
      let generation = 1;
      const pid = process.pid + 100;
      let scale = platform === "win32" ? 2 : 1;
      const bounds = { x: -600, y: 20, width: 600, height: 480 };
      const frame = Object.fromEntries(
        Object.entries(bounds).map(([k, v]) => [k, v * scale]),
      );
      const handle = { darwin: "941", win32: "942", linux: "943" }[platform];
      const desktopCapturer = {
        getSources: async ({ types }) => {
          assert.deepEqual(types, ["window"]);
          return [{ id: "window:" + handle + ":0" }, { id: "window:99:0" }];
        },
      };
      const access = {
        close() {},
        focus: async () => ({
          window: "stable-" + generation,
          source: "943",
          frame,
        }),
      };
      const submit = loadCommand(
        t,
        class {
          constructor() {
            assert.fail("no model");
          }
        },
        { active: () => 942n, monitorPixels: assert.fail },
        () => ({ x: 0, y: 0 }),
        {
          platform,
          desktopCapturer,
          access,
          scale: () => scale,
          frontWindow: () => pid + ":" + generation,
          macSource: (owner, rect) =>
            owner === pid && rect === frame ? "941" : null,
        },
      );
      t.after(submit.stop);
      await submit.bar.showFromShortcut();
      generation++;
      await submit({}, "use this window");
      assert.equal(
        submit.bar.selection(),
        null,
        "never authorize a replacement that reused an ID",
      );
      await submit.bar.showFromShortcut();
      await submit({}, "use this window");
      const pin = submit.bar.selection();
      assert.equal(pin?.id, handle);
      assert.deepEqual(pin.frame, frame);
      assert.deepEqual(pin.display.bounds, bounds);
      if (platform === "win32")
        assert.deepEqual(submit.bar.inputPixels(), frame);
      assert.deepEqual(await submit.bar.source(), {
        video: { id: "window:" + handle + ":0" },
      });
      scale = 1.5;
      assert.equal(
        await submit.bar.source(),
        null,
        "fail closed if the scale changes",
      );
      scale = platform === "win32" ? 2 : 1;
      generation++;
      assert.equal(
        await submit.bar.source(),
        null,
        "changed owner is never shared",
      );
    },
  );
}

// The helper that knows the window isn't running at first, and leaves on Stop.
test("Windows starts its helper again to choose and check one window", async (t) => {
  const { createKeys } = require("../app/controls/windows");
  const { PassThrough } = require("node:stream");
  const token = "a".repeat(64);
  const frame = { x: 0, y: 0, width: 600, height: 480 };
  const helpers = [];
  let answers = true;
  let front = 942n;
  const keys = createKeys(() => {
    const child = Object.assign(new EventEmitter(), { exitCode: null });
    child.stdin = new PassThrough();
    child.stdout = new PassThrough();
    child.kill = () => (child.exitCode = 0);
    child.stdin.on("data", (line) => {
      const { id, self } = JSON.parse(line);
      if (!answers) return;
      const focus = self && { window: token, frame };
      setImmediate(() =>
        child.stdout.write(JSON.stringify({ id, focus }) + "\n"),
      );
    });
    helpers.push(child);
    return child;
  });
  t.after(keys.dispose);
  const running = () => helpers.filter((h) => h.exitCode === null).length;
  const submit = loadCommand(
    t,
    class {
      constructor() {
        assert.fail("no model");
      }
    },
    { active: () => front, monitorPixels: assert.fail },
    () => ({ x: 0, y: 0 }),
    {
      platform: "win32",
      frontWindow: () => null,
      access: {
        close: (options) => keys.close(options),
        warm: (signal) => keys.warm(signal),
        focus: () => keys.focus(),
      },
      desktopCapturer: { getSources: async () => [{ id: "window:942:0" }] },
    },
  );
  t.after(submit.stop);
  const select = async () => {
    await submit.bar.showFromShortcut();
    await submit({}, "use this window");
    return submit.last().text;
  };
  for (const attempt of ["first", "again"]) {
    assert.equal(await select(), "Using this window only.", attempt);
    assert.equal(submit.bar.selection().token, token);
    assert.equal(running(), 1);
  }
  // Another window came to the front while the helper was starting.
  submit.stop();
  let opening = submit.bar.showFromShortcut();
  await Promise.resolve();
  front = 943n;
  await opening;
  front = 942n;
  await submit({}, "use this window");
  assert.match(submit.last().text, /^Focus the window/);
  assert.equal(submit.bar.selection(), null);

  // Pressing the shortcut twice while it starts still chooses that window.
  submit.stop();
  let shown = 0;
  submit.bar.focus = () => shown++;
  submit.bar.isFocused = () => shown > 0;
  opening = [submit.bar.showFromShortcut(), submit.bar.showFromShortcut()];
  await Promise.all(opening);
  assert.equal(shown, 1);
  submit.bar.isFocused = () => false;
  await submit({}, "use this window");
  assert.equal(submit.last().text, "Using this window only.");

  // It left by itself, and the next picture still comes from that window.
  keys.dispose();
  assert.equal(running(), 0);
  assert.deepEqual(await submit.bar.source(), {
    video: { id: "window:942:0" },
  });

  // Stop doesn't wait for a helper that never answers, and chooses nothing.
  submit.stop();
  assert.equal(running(), 0);
  answers = false;
  opening = submit.bar.showFromShortcut();
  await tick();
  assert.equal(running(), 1);
  submit.stop();
  await opening;
  assert.equal(running(), 0);
  assert.equal(submit.bar.selection(), null);
});

// Windows 11 26H2 refuses live video of the screen to an app like this one.
function refusal(t, { off = false, empty = false } = {}) {
  const refused =
    "TB couldn’t see the screen. Check screen capture in Windows Settings.";
  const seen = { live: 0, sizes: [], screens: 1 };
  const image = (name, width, height) => ({
    isEmpty: () => empty,
    getSize: () => ({ width, height }),
    crop: ({ x, y, width, height }) =>
      image(name + [x, y, width, height], width, height),
    resize: ({ width: wide }) => image(name + "<" + wide, wide, wide / 2),
    toJPEG: () => Buffer.from(name),
    toDataURL: () => name,
  });
  const command = loadCommand(
    t,
    class {},
    {
      monitorPixels: () => ({ x: 0, y: 0, width: 2000, height: 1000 }),
      primaryScreen: () => 0,
    },
    () => ({ x: 0, y: 0 }),
    {
      platform: "win32",
      capturesOff: () => off,
      media: () => (seen.live++, seen.answer ?? { error: refused }),
      desktopCapturer: {
        async getSources({ types, thumbnailSize }) {
          assert.deepEqual(types, ["screen"]);
          seen.sizes.push(thumbnailSize);
          const { width, height } = thumbnailSize;
          return [
            {
              id: "screen:0:0",
              display_id: "1",
              thumbnail: image("still", width, height),
            },
          ];
        },
      },
    },
  );
  const read = async (kind, arg) => {
    const got = await command.bar.take(kind, arg);
    const words = (url) => Buffer.from(url.split(",")[1], "base64").toString();
    return typeof got === "string"
      ? got
      : { ...got, frame: words(got.frame), image: words(got.image) };
  };
  return { seen, read, refused, command };
}
test("if Windows refuses live video of the screen, TB takes single pictures", async (t) => {
  const { seen, read, command, refused } = refusal(t);
  // The bar says this only for that.
  const bar = fs.readFileSync(require.resolve("../app/bar.js"), "utf8");
  assert(bar.includes(`const refused =\n  "${refused}";`));
  const jpeg = "data:image/jpeg;base64,";
  const frame = jpeg + Buffer.from("still<1440").toString("base64");
  assert.equal(await read("frame"), frame);
  assert.deepEqual(seen.sizes, [{ width: 2000, height: 1000 }]);
  // It doesn't ask for live video again before every picture.
  assert.equal(await read("frame"), frame);
  assert.equal(
    await read("crop", { x: 100, y: 200, w: 500, h: 250 }),
    "still200,200,1000,250",
  );
  const { image, region } = await read("zoom", {
    x: 100,
    y: 200,
    w: 500,
    h: 250,
  });
  assert.equal(image, "still200,200,1000,250");
  assert.deepEqual(region, { x: 100, y: 200, w: 500, h: 250 });
  assert.equal(seen.live, 1);
  assert.equal(seen.sizes.length, 4);
  // A recording needs live video.
  await assert.rejects(read("record", 5), /couldn’t see the screen/);
  // The next request tries live video first.
  command.bar.release();
  seen.answer = "live";
  assert.equal(await read("frame"), "live");
});
test("single pictures never go around a choice in Windows", async (t) => {
  const { read, refused, seen } = refusal(t, { off: true });
  await assert.rejects(read("frame"), { message: refused });
  assert.equal(seen.sizes.length, 0);
});
test("an empty single picture is no picture", async (t) => {
  const { read, refused } = refusal(t, { empty: true });
  await assert.rejects(read("frame"), { message: refused });
});
test("only a refusal by Windows leads to single pictures", async (t) => {
  const { read, seen } = refusal(t);
  seen.answer = { error: "Cancelled" };
  await assert.rejects(read("frame"), { message: "Cancelled" });
  assert.equal(seen.sizes.length, 0);
});
test("each of Windows’ settings for pictures of the screen counts", () => {
  const { capturesOff, consent, ...roots } = require("../app/windows-capture");
  const { localMachine, currentUser } = roots;
  assert.equal(
    capturesOff(() => undefined),
    false,
  );
  assert.equal(
    capturesOff((root, key, name) => (name === "Value" ? "Allow" : 0)),
    false,
  );
  for (const root of [localMachine, currentUser])
    for (const key of [consent, consent + "\\NonPackaged"])
      assert.equal(
        capturesOff((at, of) => (at === root && of === key ? "Deny" : "Allow")),
        true,
      );
  assert.equal(
    capturesOff((root) => (root === localMachine ? 2 : "Allow")),
    true,
  );
  // If Windows doesn't say, nobody gets around it.
  assert.equal(
    capturesOff(() => {
      throw Error("denied");
    }),
    true,
  );
});
test(
  "Windows’ settings for pictures of the screen can be read",
  { skip: process.platform !== "win32" },
  () => {
    const { stored, localMachine } = require("../app/windows-capture");
    const version = "SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion";
    assert.match(stored(localMachine, version, "CurrentBuild"), /^\d{5,}$/);
    assert.equal(
      stored(localMachine, version, "CurrentMajorVersionNumber"),
      10,
    );
    assert.equal(stored(localMachine, version, "Not there"), undefined);
    assert.equal(stored(localMachine, version + "\\None", "Value"), undefined);
  },
);

// Requests that stay open until the test ends them.
function assistant() {
  const asked = [];
  class Client {
    constructor(_, callbacks) {
      Object.assign(this, callbacks);
      this.speech = { recognize: true };
    }
    ask(text) {
      const request = Promise.withResolvers();
      asked.push({
        text,
        finish: (reply) => (this.done(reply), request.resolve()),
      });
      return request.promise;
    }
    interrupt() {
      this.cancel();
    }
    close() {}
    fail() {}
  }
  return { Client, asked };
}
const soon = () => new Promise((resolve) => setTimeout(resolve, 20));
// Long enough for paused work to start again.
const later = () => new Promise((resolve) => setTimeout(resolve, 1500));
const task = "Draw a house";
const carried = (text) =>
  /^Carry on with this request\..*Draw a house$/.test(text);

test("paused work goes on by itself after another request", async (t) => {
  const { Client, asked } = assistant();
  const command = loadCommand(t, Client, {}, undefined, { config: {} });
  t.after(() => command.stop());
  command({}, task);
  await soon();
  command.bar.stepped();
  command({}, "What time is it in Tokyo");
  await soon();
  assert.equal(asked.length, 2);
  command.bar.stepped();
  asked[1].finish("Done");
  assert.equal(command.last().kind, "done");
  await soon();
  assert.equal(asked.length, 2, "The result shows for a moment");
  await later();
  assert(carried(asked[2].text), asked[2].text);
  // It's finished now, so it doesn't come back.
  command.bar.stepped();
  asked[2].finish("Drawn");
  assert.equal(command.last().kind, "done");
  await later();
  assert.equal(asked.length, 3);
});

test("a correction and the rest of a sentence aren't second tasks", async (t) => {
  for (const [stepped, text] of [
    [true, "No, make it green"],
    [false, "Draw a house with a red roof"],
  ]) {
    const { Client, asked } = assistant();
    const command = loadCommand(t, Client, {}, undefined, { config: {} });
    t.after(() => command.stop());
    command({}, task);
    await soon();
    if (stepped) command.bar.stepped();
    command({}, text);
    await soon();
    command.bar.stepped();
    asked[1].finish("Done");
    assert.equal(command.last().kind, "done", text);
    await later();
    assert.equal(asked.length, 2, text);
    command.stop();
  }
});

test("several tasks said one after another are all finished, the latest first", async (t) => {
  const { Client, asked } = assistant();
  const command = loadCommand(t, Client, {}, undefined, { config: {} });
  t.after(() => command.stop());
  // Not even the first step of any of them has run.
  for (const text of [
    task,
    "Write a poem",
    "Book a table",
    "Summarize my meeting",
  ]) {
    command({}, text);
    await soon();
  }
  for (const [i, text] of [
    [3, "Book a table"],
    [4, "Write a poem"],
    [5, task],
  ]) {
    asked[i].finish("Done");
    await later();
    assert.match(asked[i + 1].text, /^Carry on with this request/);
    assert(asked[i + 1].text.endsWith(text), asked[i + 1].text);
  }
  asked[6].finish("Done");
  await later();
  assert.equal(asked.length, 7);
});

test("a later request that changes the work ends it, and the AI decides that", async (t) => {
  const { Client, asked } = assistant();
  const command = loadCommand(t, Client, {}, undefined, { config: {} });
  t.after(() => command.stop());
  for (const text of ["Draw a straight line", "Now bend it", "Draw a circle"]) {
    command({}, text);
    await soon();
  }
  asked[2].finish("Done");
  await later();
  // It hears what came after, and only that.
  assert.match(asked[3].text, /asked for “Draw a circle”\..*: Now bend it$/);
  asked[3].finish("Nothing left.");
  assert.equal(command.last().text ?? "Done", "Done");
  await later();
  assert.match(
    asked[4].text,
    /asked for “Now bend it”, then “Draw a circle”\..*: Draw a straight line$/,
  );
  // Interrupted again, it still knows.
  command({}, "Make a square next to them");
  await soon();
  asked[5].finish("Done");
  await later();
  assert.match(asked[6].text, /circle”, then “Make a square/);
  asked[6].finish("Nothing left");
  await later();
  assert.equal(asked.length, 7);
});

test("Stop, a new request and a question keep paused work from starting", async (t) => {
  for (const [reply, then, count] of [
    ["Done", (command) => command.stop(), 2],
    ["Which city?", () => {}, 2],
    ["Done", (command) => command({}, "Summarize my meeting"), 3],
  ]) {
    const { Client, asked } = assistant();
    const command = loadCommand(t, Client, {}, undefined, { config: {} });
    t.after(() => command.stop());
    command({}, task);
    await soon();
    command({}, "Find a hotel");
    await soon();
    asked[1].finish(reply);
    then(command);
    await later();
    assert.equal(asked.length, count, reply);
    command.stop();
  }
});

test("“after that” carries on first and then runs the next request", async (t) => {
  const { Client, asked } = assistant();
  const command = loadCommand(t, Client, {}, undefined, { config: {} });
  t.after(() => command.stop());
  command({}, task);
  await soon();
  command.bar.stepped();
  command({}, "After that, tell me a joke");
  await soon();
  assert(carried(asked[1].text), asked[1].text);
  asked[1].finish("Drawn");
  await soon();
  assert.equal(asked[2].text, "tell me a joke");
  asked[2].finish("Done");
  await soon();
  assert.equal(asked.length, 3);
});

test("a new request before dispatch leaves queued work available", async (t) => {
  const { Client, asked } = assistant();
  const command = loadCommand(t, Client, {}, undefined, { config: {} });
  t.after(() => command.stop());
  command({}, task);
  await soon();
  command({}, "After that, tell me a joke");
  await soon();
  asked[1].finish("Drawn");
  command({}, "What time is it in Tokyo");
  await soon();
  assert.equal(asked[2].text, "What time is it in Tokyo");
  asked[2].finish("It is noon.");
  await soon();
  assert.equal(asked[3]?.text, "tell me a joke");
  asked[3].finish("Done");
});

test("a pending send survives a side request and holds automatic resume", async (t) => {
  const requests = [];
  const sent = Promise.withResolvers();
  const release = Promise.withResolvers();
  let sends = 0;
  let active = 1n;
  let canBring = false;
  class Client {
    constructor(_, callbacks) {
      Object.assign(this, callbacks);
    }
    async ask(text) {
      requests.push(text);
      if (requests.length > 1) return this.done("Done");
      await this.observe("same", false);
      try {
        await this.bind("same")([
          { action: "press", text: "enter", effect: "send" },
        ]);
      } catch (error) {
        assert.match(error.message, /cancelled/i);
      }
    }
    interrupt() {
      this.cancel();
    }
    close() {}
  }
  const command = loadCommand(
    t,
    Client,
    {
      active: () => active,
      typing: () => false,
      pressing: () => false,
      press: async () => {
        sends++;
        sent.resolve();
        await release.promise;
      },
    },
    () => ({ x: 0, y: 0 }),
    {
      platform: "win32",
      approve: async () => ({ allowed: true }),
      access: { close() {}, run: async () => null },
      windows: [
        { window: 1n, file: "browser.exe" },
        { window: 2n, file: "editor.exe" },
      ],
      activeWindow: () => active,
      bringWindow: async (window) => {
        assert.equal(window, 1n);
        if (canBring) active = window;
        return canBring;
      },
    },
  );
  t.after(command.stop);

  const original = command({}, "Send the message and read the reply");
  const timeout = setTimeout(
    () => sent.reject(Error("No input dispatched")),
    1500,
  );
  try {
    await sent.promise;
  } finally {
    clearTimeout(timeout);
  }
  active = 2n;
  await command({}, "Find the current time");
  release.resolve();
  await original;
  assert.equal(command.last().notice.title, "Did that work?");
  assert.equal(requests.length, 2);
  assert.equal(sends, 1);
  await command.next("resume");
  assert.equal(requests.length, 2, "A failed window switch cannot resume work");
  canBring = true;
  await command.next("resume");
  assert.match(requests[2], /press \/ send \/ result unconfirmed/);
  assert.match(requests[2], /look at the screen first/);
  assert.equal(sends, 1);
});

test("pause suspends work until instructed to carry on", async (t) => {
  const { Client, asked } = assistant();
  const command = loadCommand(t, Client);
  t.after(command.stop);
  command({}, task);
  await soon();
  command({}, "Pause this task");
  assert.equal(command.last().kind, "paused");
  await later();
  assert.equal(asked.length, 1);
  command({}, "Carry on");
  await soon();
  assert(carried(asked[1].text));
  asked[1].finish("Done");
});

test("the optional wake mic leaves a running task alone until addressed", async (t) => {
  const { Client, asked } = assistant();
  const heard = [
    "Open the other window",
    "Hey TB",
    "Pause the task",
    "Hey TB, carry on",
  ];
  const config = { onboarded: true, wakeVoice: true };
  const command = loadCommand(t, Client, {}, undefined, {
    config,
    wakeTranscribe: () => heard.shift(),
  });
  t.after(command.stop);
  const capture = await command.wake();
  assert.equal(capture.rate, 16000);
  const voice = Buffer.alloc(640, 20),
    quiet = Buffer.alloc(640);
  const speak = async () => {
    for (let i = 0; i < 35; i++) command.wakeAudio(voice, capture.id);
    for (let i = 0; i < 100; i++) command.wakeAudio(quiet, capture.id);
    await tick();
  };
  command({}, task);
  await soon();
  const active = command.bar.turn();
  await speak();
  await speak();
  assert.equal(command.bar.turn(), active);
  assert.equal(command.bar.busy(), true);
  assert.equal(asked.length, 1);
  await speak();
  assert.equal(command.last().kind, "paused");
  assert.equal(asked.length, 1);
  await speak();
  await soon();
  assert(carried(asked[1].text));
  asked[1].finish("Done");
  command.stop();
  await speak();
  assert.equal(asked.length, 2);
});

test("a question holds back the next request, and Stop forgets everything", async (t) => {
  const { Client, asked } = assistant();
  const command = loadCommand(t, Client, {}, undefined, { config: {} });
  t.after(() => command.stop());
  command({}, task);
  await soon();
  command({}, "then tell me a joke");
  await soon();
  asked[1].finish("Which color should the roof have?");
  await soon();
  assert.equal(asked.length, 2);
  command.stop();
  command({}, "What time is it in Tokyo");
  await soon();
  asked[2].finish("It is noon.");
  await soon();
  assert.equal(asked.length, 3);
  assert.equal(command.last().text, "It is noon.");
});

test("an answer stays readable before paused work goes on", async (t) => {
  const { Client, asked } = assistant();
  const command = loadCommand(t, Client, {}, undefined, { config: {} });
  t.after(() => command.stop());
  command({}, task);
  await soon();
  command.bar.stepped();
  command({}, "What time is it in Tokyo");
  await soon();
  asked[1].finish("It is noon.");
  const { kind, text } = command.last();
  assert.equal(kind, "reply");
  assert.match(
    text,
    /^It is noon\.\n\nGoing back to “Draw a house” in a moment/,
  );
  await new Promise((resolve) => setTimeout(resolve, 800));
  assert.equal(asked.length, 2, "There is time to read it");
  // Saying it is quicker.
  command({}, "Carry on");
  await soon();
  assert(carried(asked[2].text), asked[2].text);
});

test("“never mind” drops the work under way and offers what was paused before it", async (t) => {
  const { Client, asked } = assistant();
  const command = loadCommand(t, Client, {}, undefined, { config: {} });
  t.after(() => command.stop());
  command({}, task);
  await soon();
  command.bar.stepped();
  command({}, "Write a poem in Notepad");
  await soon();
  command.bar.stepped();
  command({}, "Never mind");
  await soon();
  assert.equal(asked.length, 2);
  assert.match(command.last().notice.text, /Draw a house/);
  command.next("drop");
  await soon();
  assert.equal(command.last().text, "Dropped");
  // With nothing left, the same words are an ordinary request.
  command({}, "Never mind");
  await soon();
  assert.equal(asked.at(-1).text, "Never mind");
});

test("opening the bar starts the plan's program early and sends nothing", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const clients = [];
  class Client {
    constructor() {
      this.begun = this.asked = this.closed = 0;
      clients.push(this);
    }
    begin() {
      this.begun++;
    }
    async ask() {
      this.asked++;
    }
    close() {
      this.closed++;
    }
  }
  const command = loadCommand(t, Client, {}, () => ({ x: 0, y: 0 }), {
    config: {},
  });
  t.after(() => command.stop());
  // Not before setup is finished.
  await command.bar.open();
  assert.equal(clients.length, 0);
  command.bar.options.config.onboarded = true;
  await command.bar.open();
  await command.bar.open();
  assert.equal(clients.length, 1);
  assert.deepEqual(
    [clients[0].begun, clients[0].asked, clients[0].closed],
    [2, 0, 0],
  );
  t.mock.timers.tick(90000);
  assert.equal(clients[0].closed, 1);
});

// What the shared voice path does with final words. See ask() in
// chat-completions.js.
test("spoken words manage the work like typed ones", async (t) => {
  const { Client, asked } = assistant();
  let client;
  class Speaking extends Client {
    constructor(...args) {
      super(...args);
      client = this;
    }
    async say(text) {
      this.cancel();
      const result = await this.workflow(text);
      if (result) return this.done(result);
      if (this.shortcuts.match(text)) return this.done("Done");
      return this.ask(text);
    }
  }
  const command = loadCommand(t, Speaking, {}, () => ({ x: 0, y: 0 }), {
    config: {},
  });
  t.after(() => command.stop());
  command({}, "What is on my screen");
  await soon();
  asked[0].finish("A page.");
  client.say(task);
  await soon();
  command.bar.stepped();
  // A built-in command in between is no task of its own.
  await client.say("Scroll down");
  await later();
  assert(carried(asked.at(-1).text), asked.at(-1).text);
  command.bar.stepped();
  asked.at(-1).finish("Drawn");
  client.say("After that, tell me a joke");
  await soon();
  // Nothing is under way any more, so this is an ordinary request.
  assert.equal(asked.at(-1).text, "After that, tell me a joke");
  asked.at(-1).finish("Knock knock.");
  assert.equal(command.last().text, "Knock knock.");
  client.say(task);
  await soon();
  client.say("What time is it in Tokyo");
  await soon();
  asked.at(-1).finish("Noon.");
  await client.say("Carry on");
  assert.equal(command.last().text, "OK");
  await soon();
  assert(carried(asked.at(-1).text), asked.at(-1).text);
  await client.say("After that, tell me a joke");
  await soon();
  assert(carried(asked.at(-1).text), asked.at(-1).text);
  await client.say("Pause this task");
  await soon();
  assert.equal(command.last().kind, "paused");
  await client.say("Carry on");
  await soon();
  assert(carried(asked.at(-1).text), asked.at(-1).text);
  asked.at(-1).finish("Drawn");
  await soon();
  assert.equal(asked.at(-1).text, "tell me a joke");
});

test("hearPersistent keeps Hey TB and Hey TV working when wakeVoice is false, rejects TV talk and wake+noise while busy, and keeps task running when stopping listening", (t) => {
  const realNow = Date.now;
  let clock = 1000;
  Date.now = () => clock;
  t.after(() => {
    Date.now = realNow;
  });

  const { Client } = assistant();
  const command = loadCommand(t, Client, {}, () => ({ x: 0, y: 0 }), {
    config: { wakeVoice: false, wakeFree: true },
    persistentHarness: true,
  });
  const p = command.bar.persistent;
  t.after(() => p.end());

  // 1. Per owner decision: Keep listening accepts both Hey TB and Hey TV even when wakeVoice is false.
  for (const bare of ["Hey TB", "Hey TV", "Hey TB, Hey TV"]) {
    const id = p.reset({
      wakeEnabled: false,
      wakeFree: true,
      active: false,
      armedUntil: 21000,
    });
    p.hear(bare, id);
    const armed = p.state();
    assert.deepEqual(armed.submitted, [], `bare wake submits nothing: ${bare}`);
    assert.equal(armed.wakeUntil, clock + 8000, bare);
    assert.equal(armed.armedUntil, 0, bare);
    p.hear("Open Calculator", id);
    const after = p.state();
    assert.deepEqual(after.submitted, ["Open Calculator"], bare);
    assert.equal(after.armedUntil, 0, bare);
    assert.equal(after.wakeUntil, 0, bare);
  }

  for (const [input, expected] of [
    ["Hey TB, open Chrome", "open Chrome"],
    ["Hey TV, open TV settings", "open TV settings"],
  ]) {
    const id = p.reset({
      wakeEnabled: false,
      wakeFree: true,
      active: false,
      armedUntil: 0,
    });
    p.hear(input, id);
    const st = p.state();
    assert.deepEqual(st.submitted, [expected], `wakeVoice=false: ${input}`);
    assert.equal(st.micOpen, true);
  }

  // 2. Clicked mic accepts requests with embedded or quoted wake phrases.
  for (const request of [
    "write an email that says hey TV fans welcome",
    'write an email that says "Hey TB, welcome"',
  ]) {
    const id = p.reset({
      wakeEnabled: false,
      wakeFree: true,
      active: false,
      armedUntil: clock + 20000,
    });
    p.hear(request, id);
    assert.deepEqual(p.state().submitted, [request], `armed: ${request}`);
  }

  // 3. Rejects TV conversation, noise/filler after wake prefix, reported speech, and pure noise
  // while busy, without interrupting the active task or losing a following command.
  {
    const id = p.reset({
      wakeEnabled: false,
      wakeFree: true,
      active: true,
      armedUntil: 0,
    });
    for (const ignored of [
      "Hey TV show was great last night",
      "Hey TB [noise]",
      "Hey TV um",
      "Hey TB, uh...",
      "Hey TV (cough)",
      "I told him Hey TV open calculator",
      "She said 'Hey TV'",
      "um",
      "[BLANK_AUDIO]",
    ]) {
      p.hear(ignored, id);
      assert.deepEqual(p.state().submitted, [], `busy ignored: ${ignored}`);
      assert.equal(p.state().busy, true, `task stays busy after: ${ignored}`);
      assert.equal(p.state().micOpen, true, `mic stays open after: ${ignored}`);
    }
    p.hear("Hey TV, open TV settings", id);
    assert.deepEqual(p.state().submitted, ["open TV settings"]);
    assert.equal(p.state().micOpen, true);
  }

  // 4. Extended idle (> 5 min): inline Hey TB and Hey TV commands still route cleanly.
  {
    const id = p.reset({
      wakeEnabled: false,
      wakeFree: true,
      active: false,
      armedUntil: 0,
    });
    clock += 6 * 60 * 1000;
    p.hear("Hey TB, open Chrome", id);
    p.hear("Hey TV, open TV settings", id);
    assert.deepEqual(p.state().submitted, ["open Chrome", "open TV settings"]);
    assert.equal(p.state().micOpen, true);
  }

  // 5. Stopping listening by either wake spelling closes capture without cancelling the running task.
  for (const stopCmd of ["Hey TB, stop listening", "Hey TV, stop listening"]) {
    const id = p.reset({
      wakeEnabled: false,
      wakeFree: true,
      active: true,
      armedUntil: 0,
    });
    p.hear(stopCmd, id);
    const st = p.state();
    assert.equal(st.micOpen, false, `${stopCmd} closes mic`);
    assert.equal(st.busy, true, `${stopCmd} keeps running task alive`);
    assert.deepEqual(st.submitted, []);
  }
});
