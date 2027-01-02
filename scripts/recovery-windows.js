// Hosted Windows restart-recovery end-to-end verification.
// Launches real TB (unmodified app/main.js, real Windows safeStorage, real
// action guard) in disposable profiles, serves a synthetic HTTP provider on
// loopback, and drives a separate fixture Electron app that independently logs
// every received OS action. Refuses to run outside a GitHub-hosted runner.
const env = process.env;
if (env.GITHUB_ACTIONS !== "true" || env.RUNNER_ENVIRONMENT !== "github-hosted")
  throw Error(
    "This check drives real Windows input. It only runs on a hosted runner.",
  );
if (process.platform !== "win32")
  throw Error("This check only runs on Windows.");

const assert = require("node:assert/strict");
const { execFileSync, spawn } = require("node:child_process");
const fs = require("node:fs");
const http = require("node:http");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");
const { once } = require("node:events");
const { setTimeout: wait } = require("node:timers/promises");

require("./windows-helper").build();
const electronPath = require("electron");
const root = path.resolve(__dirname, "..");

async function freePort() {
  const srv = net.createServer();
  await new Promise((resolve) => srv.listen(0, "127.0.0.1", resolve));
  const { port } = srv.address();
  await new Promise((resolve) => srv.close(resolve));
  return port;
}

async function waitFor(check, what, timeoutMs = 20_000, stepMs = 100) {
  const deadline = performance.now() + timeoutMs;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (performance.now() >= deadline)
      throw Error("Timed out waiting for " + what);
    await wait(stepMs);
  }
}

function readJsonl(file) {
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, "utf8")
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

function killTree(pid) {
  try {
    execFileSync("taskkill", ["/F", "/T", "/PID", String(pid)], {
      stdio: "ignore",
      windowsHide: true,
    });
  } catch {}
}

function assertEncryptedCheckpoint(tasksFile, forbiddenPlaintext) {
  assert.equal(fs.existsSync(tasksFile), true, "tasks.json must exist");
  const raw = fs.readFileSync(tasksFile, "utf8");
  for (const needle of forbiddenPlaintext) {
    assert.equal(
      raw.includes(needle),
      false,
      `tasks.json must not leak plaintext: ${needle}`,
    );
  }
  const envelope = JSON.parse(raw);
  assert.equal(envelope.version, 1);
  assert.equal(envelope.encoding, "safeStorage");
  assert.equal(typeof envelope.data, "string");
  assert(envelope.data.length > 0);
  return envelope;
}

async function postJson(port, route, body = {}) {
  const res = await fetch(`http://127.0.0.1:${port}${route}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  return res.json();
}

function createFixture(baseDir) {
  const ordersFile = path.join(baseDir, "fixture-orders.txt");
  const actionsFile = path.join(baseDir, "fixture-actions.jsonl");
  const profileDir = path.join(baseDir, "fixture-profile");
  fs.writeFileSync(ordersFile, "");
  fs.writeFileSync(actionsFile, "");
  let last = null;
  let all = [];
  const child = spawn(
    electronPath,
    [
      path.join(__dirname, "recovery-fixture-app.js"),
      profileDir,
      ordersFile,
      actionsFile,
    ],
    { stdio: ["ignore", "pipe", "pipe"], windowsHide: false },
  );
  let stderr = "";
  child.stdout.setEncoding("utf8").on("data", (chunk) => {
    for (const line of chunk.split(/\r?\n/)) {
      if (line.startsWith("FIXTURE ")) {
        const msg = JSON.parse(line.slice(8));
        last = msg;
        all.push(msg);
      }
    }
  });
  child.stderr.setEncoding("utf8").on("data", (chunk) => (stderr += chunk));

  const send = async (order, predicate, what) => {
    const startLen = all.length;
    fs.appendFileSync(ordersFile, order + "\n");
    return waitFor(
      () => all.slice(startLen).find(predicate),
      what || order,
      15_000,
      30,
    );
  };

  return {
    child,
    actionsFile,
    getStderr: () => stderr,
    ready: () =>
      waitFor(() => all.find((m) => m.ready), "fixture ready", 20_000, 50),
    focus: () => send("focus", (m) => "focused" in m, "fixture focus"),
    reset: async (holdSend = false) => {
      fs.writeFileSync(actionsFile, "");
      await send(
        `reset ${holdSend ? "true" : "false"}`,
        (m) => m.reset === true,
        "fixture reset",
      );
    },
    where: (id) =>
      send(`where ${id}`, (m) => m.id === id, `fixture where ${id}`),
    actions: () => readJsonl(actionsFile),
    rows: () =>
      readJsonl(actionsFile)
        .filter((e) => e.kind === "row")
        .map((e) => e.row),
    sends: () => readJsonl(actionsFile).filter((e) => e.kind === "send"),
    stop: async () => {
      try {
        fs.appendFileSync(ordersFile, "quit\n");
      } catch {}
      await Promise.race([once(child, "exit"), wait(3000)]);
      if (child.exitCode === null) killTree(child.pid);
    },
  };
}

function createSyntheticProvider() {
  const requests = [];
  let handler = null;
  let heldResponses = [];

  const server = http.createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk.toString("utf8");
    const url = req.url || "";
    if (url.endsWith("/models")) {
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify({ data: [{ id: "synthetic-vision" }] }));
    }
    if (!url.endsWith("/chat/completions")) {
      res.writeHead(404, { "content-type": "application/json" });
      return res.end(JSON.stringify({ error: "unexpected route" }));
    }
    const body = JSON.parse(raw);
    const messages = body.messages || [];
    const lastUser = messages.findLast((m) => m.role === "user");
    const lastTool = messages.findLast((m) => m.role === "tool");
    const userText = Array.isArray(lastUser?.content)
      ? lastUser.content
          .filter((c) => c.type === "text")
          .map((c) => c.text)
          .join("\n")
      : String(lastUser?.content || "");
    const record = {
      index: requests.length + 1,
      at: Date.now(),
      userText,
      lastTool: lastTool ? String(lastTool.content || "") : null,
      rawMessages: messages.length,
    };
    requests.push(record);
    const reply = handler
      ? await handler(record, {
          hold: () =>
            new Promise((resolve) => {
              heldResponses.push(resolve);
            }),
        })
      : { content: "Done." };
    if (res.destroyed || res.writableEnded) return;
    if (reply?.ignore) return;
    const message = reply.toolCall
      ? {
          role: "assistant",
          tool_calls: [
            {
              id: reply.toolCall.id || "call-" + record.index,
              type: "function",
              function: {
                name: "desktop",
                arguments: JSON.stringify({ steps: reply.toolCall.steps }),
              },
            },
          ],
        }
      : { role: "assistant", content: reply.content ?? "Done." };
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ choices: [{ message }] }));
  });

  return {
    requests,
    setHandler: (fn) => {
      handler = fn;
    },
    releaseHeld: () => {
      const list = heldResponses;
      heldResponses = [];
      for (const fn of list) fn({ content: "Interrupted." });
    },
    start: async () => {
      await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
      return server.address().port;
    },
    stop: () => new Promise((resolve) => server.close(resolve)),
  };
}

async function waitForLocalState(profileDir, timeoutMs = 20_000) {
  // Electron 45 writes Chromium's Local State (holding safeStorage's
  // DPAPI-wrapped os_crypt.encrypted_key) ~10s after launch on a fresh profile.
  // A hard kill before that first flush discards the profile's key forever.
  const localState = path.join(profileDir, "Local State");
  const start = Date.now();
  await waitFor(
    () => {
      try {
        const data = JSON.parse(fs.readFileSync(localState, "utf8"));
        return (
          typeof data?.os_crypt?.encrypted_key === "string" &&
          data.os_crypt.encrypted_key.length > 0
        );
      } catch {
        return false;
      }
    },
    "Chromium Local State os_crypt key flush",
    timeoutMs,
    150,
  );
  console.log(`Local State key flushed in ${Date.now() - start} ms`);
}

async function launchTB(profileDir, providerPort) {
  fs.mkdirSync(profileDir, { recursive: true });
  const prefsFile = path.join(profileDir, "preferences.json");
  if (!fs.existsSync(prefsFile)) {
    fs.writeFileSync(
      prefsFile,
      JSON.stringify({
        onboarded: true,
        provider: "custom",
        models: { custom: "synthetic-vision" },
        customBaseUrl: `http://127.0.0.1:${providerPort}/v1`,
        voice: false,
        autoListen: false,
        reviewMode: "never",
        automaticUpdates: false,
      }),
    );
  }
  const controlPort = await freePort();
  const tbEnv = {
    ...process.env,
    TB_CUSTOM_API_KEY: "synthetic",
    TB_CUSTOM_BASE_URL: `http://127.0.0.1:${providerPort}/v1`,
  };
  delete tbEnv.ELECTRON_RUN_AS_NODE;

  const child = spawn(
    electronPath,
    [
      path.join(__dirname, "recovery-tb-launch.js"),
      profileDir,
      String(controlPort),
    ],
    { env: tbEnv, stdio: ["ignore", "pipe", "pipe"], windowsHide: false },
  );
  let output = "";
  let controlReady = false;
  child.stdout.setEncoding("utf8").on("data", (chunk) => {
    output += chunk;
    if (chunk.includes("TB_CONTROL ")) controlReady = true;
  });
  child.stderr.setEncoding("utf8").on("data", (chunk) => {
    output += chunk;
  });

  await waitFor(
    () => controlReady || child.exitCode !== null,
    "TB control server",
    20_000,
    50,
  );
  assert.equal(child.exitCode, null, "TB exited prematurely: " + output);

  const state = () => postJson(controlPort, "/state");
  await waitFor(
    async () => {
      try {
        const s = await state();
        return s.ui?.ready && s.ui?.settled === true;
      } catch {
        return false;
      }
    },
    "TB bar ready and settled",
    20_000,
    100,
  );

  return {
    child,
    controlPort,
    getOutput: () => output,
    state,
    show: () => postJson(controlPort, "/show"),
    submit: (text) => postJson(controlPort, "/submit", { text }),
    clickSheet: (label) => postJson(controlPort, "/click-sheet", { label }),
    clearEvents: () => postJson(controlPort, "/clear-events"),
    quit: async () => {
      if (child.exitCode !== null) return;
      try {
        await postJson(controlPort, "/quit");
      } catch {}
      await Promise.race([once(child, "exit"), wait(8000)]);
      if (child.exitCode === null) killTree(child.pid);
    },
    kill: async () => {
      if (child.exitCode !== null) return;
      const exited = once(child, "exit");
      killTree(child.pid);
      await Promise.race([exited, wait(5000)]);
    },
  };
}

function toGrid(point, screenSize) {
  return {
    x: Math.round((point.x * 1000) / screenSize.width),
    y: Math.round((point.y * 1000) / screenSize.height),
  };
}

async function getPrimaryScreenSize() {
  // Query primary screen pixels via PowerShell .NET on Windows runner.
  const out = execFileSync(
    "powershell.exe",
    [
      "-NoProfile",
      "-Command",
      "Add-Type -AssemblyName System.Windows.Forms; $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds; Write-Output ($b.Width.ToString() + 'x' + $b.Height.ToString())",
    ],
    { encoding: "utf8", windowsHide: true },
  ).trim();
  const [width, height] = out.split("x").map(Number);
  assert(width > 0 && height > 0, "Invalid screen size: " + out);
  return { width, height };
}

async function run() {
  const baseDir = fs.mkdtempSync(path.join(os.tmpdir(), "tb-win-recovery-"));
  const provider = createSyntheticProvider();
  const providerPort = await provider.start();
  const fixture = createFixture(baseDir);
  const screenSize = await getPrimaryScreenSize();
  console.log("Hosted screen:", screenSize);
  let activeTB = null;

  const clickStep = (pt, effect = "none") => {
    const g = toGrid(pt, screenSize);
    return { action: "click", x: g.x, y: g.y, effect };
  };

  try {
    await fixture.ready();
    await fixture.focus();
    await wait(500);
    const coords = {};
    for (const id of ["row1", "row2", "row3", "row4", "send"]) {
      coords[id] = await fixture.where(id);
    }
    console.log("Fixture button coords:", coords);

    // ------------------------------------------------------------------
    // Scenario 1: Normal Quit TB
    // ------------------------------------------------------------------
    console.log("\n=== Scenario 1: Normal Quit TB ===");
    {
      const profileDir = path.join(baseDir, "profile-quit");
      const tasksFile = path.join(profileDir, "tasks.json");
      await fixture.reset(false);
      await fixture.focus();
      provider.requests.length = 0;

      let step = 0;
      let heldReached = false;
      provider.setHandler(async (_rec, { hold }) => {
        step++;
        if (step === 1)
          return { toolCall: { steps: [clickStep(coords.row1)] } };
        if (step === 2)
          return { toolCall: { steps: [clickStep(coords.row2)] } };
        heldReached = true;
        await hold();
        return { ignore: true };
      });

      const tb1 = (activeTB = await launchTB(profileDir, providerPort));
      await waitForLocalState(profileDir);
      assert.equal(provider.requests.length, 0);
      await fixture.focus();
      await wait(300);
      await tb1.show();
      await wait(250);
      await tb1.submit("Complete rows 1-4 in Recovery Checklist");

      await waitFor(() => heldReached, "round 3 held after row 2", 25_000, 100);
      assert.deepEqual(fixture.rows(), [1, 2]);
      assertEncryptedCheckpoint(tasksFile, [
        "Complete rows 1-4",
        "Recovery Checklist",
      ]);

      await tb1.quit();
      activeTB = null;
      provider.releaseHeld();
      assertEncryptedCheckpoint(tasksFile, [
        "Complete rows 1-4",
        "Recovery Checklist",
      ]);

      // Restart fresh TB process against the same disposable profile.
      provider.requests.length = 0;
      let resumeStep = 0;
      let resumePrompt = "";
      provider.setHandler(async (rec) => {
        resumeStep++;
        if (resumeStep === 1) {
          resumePrompt = rec.userText;
          return { toolCall: { steps: [clickStep(coords.row3)] } };
        }
        if (resumeStep === 2)
          return { toolCall: { steps: [clickStep(coords.row4)] } };
        return { content: "Done." };
      });

      const tb2 = (activeTB = await launchTB(profileDir, providerPort));
      await tb2.show();
      const offer = await waitFor(
        async () => {
          const s = await tb2.state();
          return s.ui?.heading === "Carry on with your last task?"
            ? s.ui
            : null;
        },
        "Carry on recovery offer after normal quit",
        20_000,
        100,
      );
      console.log("Quit recovery offer:", offer.heading, "|", offer.text);
      await wait(1000);
      assert.equal(
        provider.requests.length,
        0,
        "Restart must not call provider before Carry on",
      );
      assert.deepEqual(
        fixture.rows(),
        [1, 2],
        "Restart must not send fixture input before Carry on",
      );

      const clicked = await tb2.clickSheet("Carry on");
      assert.equal(clicked.ok, true, "Carry on button must exist");
      await waitFor(
        () => fixture.rows().length === 4,
        "rows 3 and 4 completed after resume",
        25_000,
        100,
      );
      assert.deepEqual(fixture.rows(), [1, 2, 3, 4]);
      assert.match(resumePrompt, /Complete rows 1-4/);
      assert.match(resumePrompt, /first unfinished step/i);
      await waitFor(
        () => !fs.existsSync(tasksFile),
        "tasks.json cleared",
        10_000,
        100,
      );
      await tb2.quit();
      activeTB = null;
      console.log("PASS Scenario 1: Normal Quit TB");
    }

    // ------------------------------------------------------------------
    // Scenario 2: Forced termination after confirmed progress
    // ------------------------------------------------------------------
    console.log("\n=== Scenario 2: Termination after confirmed progress ===");
    {
      const profileDir = path.join(baseDir, "profile-crash-confirmed");
      const tasksFile = path.join(profileDir, "tasks.json");
      await fixture.reset(false);
      await fixture.focus();
      provider.requests.length = 0;

      let step = 0;
      let readyToKill = false;
      provider.setHandler(async (_rec, { hold }) => {
        step++;
        if (step === 1)
          return { toolCall: { steps: [clickStep(coords.row1)] } };
        if (step === 2)
          return { toolCall: { steps: [clickStep(coords.row2)] } };
        readyToKill = true;
        await hold();
        return { ignore: true };
      });

      const tb1 = (activeTB = await launchTB(profileDir, providerPort));
      await waitForLocalState(profileDir);
      await fixture.focus();
      await wait(300);
      await tb1.show();
      await wait(250);
      await tb1.submit("Complete rows 1-4 in Recovery Checklist");

      await waitFor(
        () => readyToKill,
        "row 2 confirmed and persisted",
        25_000,
        100,
      );
      assert.deepEqual(fixture.rows(), [1, 2]);
      assertEncryptedCheckpoint(tasksFile, ["Complete rows 1-4"]);
      console.log(
        "Scenario 2: rows 1-2 confirmed, killing TB PID",
        tb1.child.pid,
      );

      await tb1.kill();
      activeTB = null;
      provider.releaseHeld();
      assertEncryptedCheckpoint(tasksFile, ["Complete rows 1-4"]);

      provider.requests.length = 0;
      let resumeStep = 0;
      let resumePrompt = "";
      provider.setHandler(async (rec) => {
        resumeStep++;
        if (resumeStep === 1) {
          resumePrompt = rec.userText;
          return { toolCall: { steps: [clickStep(coords.row3)] } };
        }
        if (resumeStep === 2)
          return { toolCall: { steps: [clickStep(coords.row4)] } };
        return { content: "Done." };
      });

      const tb2 = (activeTB = await launchTB(profileDir, providerPort));
      console.log("Scenario 2: tb2 launched PID", tb2.child.pid);
      await tb2.show();
      const offer = await waitFor(
        async () => {
          const s = await tb2.state();
          return s.ui?.heading === "Carry on with your last task?"
            ? s.ui
            : null;
        },
        "Carry on recovery offer after crash",
        20_000,
        100,
      );
      console.log("Crash recovery offer:", offer.heading, "|", offer.text);
      await wait(1000);
      assert.equal(provider.requests.length, 0);
      assert.deepEqual(fixture.rows(), [1, 2]);

      const clicked = await tb2.clickSheet("Carry on");
      assert.equal(clicked.ok, true);
      await waitFor(
        () => fixture.rows().length === 4,
        "rows 3 and 4 completed",
        25_000,
        100,
      );
      assert.deepEqual(fixture.rows(), [1, 2, 3, 4]);
      assert.match(resumePrompt, /Complete rows 1-4/);
      await waitFor(
        () => !fs.existsSync(tasksFile),
        "tasks.json cleared",
        10_000,
        100,
      );
      await tb2.quit();
      activeTB = null;
      console.log("PASS Scenario 2: Termination after confirmed progress");
    }

    // ------------------------------------------------------------------
    // Scenarios 3 and 4: Forced termination after Send reached the app. First
    // before anything changed on screen, then after the button visibly changed.
    // Neither proves that it arrived, so neither may be repeated.
    // ------------------------------------------------------------------
    for (const visible of [false, true]) {
      const name = visible
        ? "Scenario 4: Termination after a visible change"
        : "Scenario 3: Termination after dispatch before confirmation";
      console.log("\n=== " + name + " ===");
      const profileDir = path.join(
        baseDir,
        visible ? "profile-crash-visible" : "profile-crash-dispatched",
      );
      const tasksFile = path.join(profileDir, "tasks.json");
      // Holding Send keeps the button from repainting before the kill.
      await fixture.reset(!visible);
      await fixture.focus();
      provider.requests.length = 0;

      let step = 0;
      let reported = false;
      provider.setHandler(async () => {
        step++;
        if (step === 1)
          return { toolCall: { steps: [clickStep(coords.send, "send")] } };
        // TB has saved the visible change by the time it reports the result.
        reported = true;
        if (visible) await wait(20_000);
        return { content: "Waiting." };
      });

      const tb1 = (activeTB = await launchTB(profileDir, providerPort));
      await waitForLocalState(profileDir);
      await fixture.focus();
      await wait(300);
      await tb1.show();
      await wait(250);
      await tb1.submit("Send the checklist");

      await waitFor(
        () => fixture.sends().length === 1,
        "fixture received Send click",
        25_000,
        15,
      );
      if (visible)
        await waitFor(() => reported, "TB reported the result", 15_000, 15);
      console.log(
        name + ": Send received by fixture, killing TB PID",
        tb1.child.pid,
      );
      await tb1.kill();
      activeTB = null;
      assert.equal(
        fixture.sends().length,
        1,
        "Send must be recorded exactly once",
      );
      assertEncryptedCheckpoint(tasksFile, ["Send the checklist"]);

      // Restart fresh TB process and verify read-only inspection refuses repeat.
      provider.requests.length = 0;
      let resumeStep = 0;
      let resumePrompt = "";
      provider.setHandler(async (rec) => {
        resumeStep++;
        if (resumeStep === 1) {
          resumePrompt = rec.userText;
          // Deliberately try to repeat the sensitive Send click.
          return {
            toolCall: {
              id: "repeat-send-1",
              steps: [clickStep(coords.send, "send")],
            },
          };
        }
        return { content: "Send action could not be repeated." };
      });

      const tb2 = (activeTB = await launchTB(profileDir, providerPort));
      await tb2.show();
      const offer = await waitFor(
        async () => {
          const s = await tb2.state();
          return s.ui?.heading === "Check your last action first" ? s.ui : null;
        },
        "Check your last action first offer after uncertain crash",
        20_000,
        100,
      );
      console.log("Uncertain recovery offer:", offer.heading, "|", offer.text);
      await wait(1000);
      assert.equal(provider.requests.length, 0);
      assert.equal(fixture.sends().length, 1);

      const clicked = await tb2.clickSheet("Carry on");
      assert.equal(clicked.ok, true);
      const refusal = await waitFor(
        async () => {
          const s = await tb2.state();
          return s.events.find(
            (e) =>
              e.name === "end" &&
              /Look again only checks the result/i.test(JSON.stringify(e.data)),
          );
        },
        "TB refusal for repeated uncertain action",
        25_000,
        100,
      );
      console.log("Refusal event:", JSON.stringify(refusal.data));
      assert.match(resumePrompt, /without taking any action/i);
      assert.match(
        resumePrompt,
        visible
          ? /click \/ send \/ visible change/
          : /click \/ send \/ result unconfirmed/,
      );
      await wait(500);
      assert.equal(
        fixture.sends().length,
        1,
        "Uncertain Send action must NEVER be repeated automatically",
      );
      await tb2.quit();
      activeTB = null;
      console.log("PASS " + name);
    }

    console.log("\nALL WINDOWS RESTART-RECOVERY E2E CHECKS PASSED");
  } catch (error) {
    console.error("RECOVERY ERROR:", error.stack || error.message);
    if (activeTB) {
      try {
        console.error(
          "Active TB state:",
          JSON.stringify(await activeTB.state()),
        );
      } catch (stateErr) {
        console.error("Active TB state error:", stateErr.message);
      }
      console.error("Active TB output:\n" + activeTB.getOutput());
    }
    console.error("Fixture actions:", fixture.actions());
    console.error("Fixture stderr:", fixture.getStderr());
    console.error("Provider requests:", provider.requests);
    throw error;
  } finally {
    if (activeTB) {
      await activeTB.kill();
      activeTB = null;
    }
    provider.releaseHeld();
    await fixture.stop();
    await provider.stop();
    try {
      fs.rmSync(baseDir, {
        recursive: true,
        force: true,
        maxRetries: 5,
        retryDelay: 200,
      });
    } catch {}
  }
}

run().catch((error) => {
  console.error("FAIL:", error.stack || error.message);
  process.exit(1);
});
