// Thin real-Electron launcher for the hosted Windows restart-recovery check.
// Loads the unmodified production app/main.js with real Windows safeStorage,
// real action guard, real window inspection, and real OS input.
const env = process.env;
if (env.GITHUB_ACTIONS !== "true" || env.RUNNER_ENVIRONMENT !== "github-hosted")
  throw Error(
    "This check drives real Windows input. It only runs on a hosted runner.",
  );

const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { app, BrowserWindow } = require("electron");

const [userDataDir, controlPortText] = process.argv.slice(-2);
const controlPort = Number(controlPortText);
if (!userDataDir || !Number.isFinite(controlPort))
  throw Error("Usage: recovery-tb-launch.js <userDataDir> <controlPort>");

fs.mkdirSync(userDataDir, { recursive: true });
app.setPath("userData", userDataDir);
app.getPreferredSystemLanguages = () => ["en-US"];

const events = [];
let hookedBar = null;

function findBar() {
  return BrowserWindow.getAllWindows().find((win) =>
    win.webContents.getURL().endsWith("bar.html"),
  );
}

function attachBar(bar) {
  if (!bar || hookedBar === bar) return bar;
  hookedBar = bar;
  const origSend = bar.webContents.send.bind(bar.webContents);
  bar.webContents.send = (channel, name, data) => {
    if (["offer", "end", "status", "busy"].includes(name)) {
      events.push({
        at: Date.now(),
        name,
        data: data ?? null,
      });
      if (events.length > 100) events.shift();
    }
    return origSend(channel, name, data);
  };
  return bar;
}

const server = http.createServer(async (req, res) => {
  const send = (status, body) => {
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify(body));
  };
  let raw = "";
  for await (const chunk of req) raw += chunk.toString("utf8");
  let body = {};
  try {
    body = raw ? JSON.parse(raw) : {};
  } catch {}
  try {
    const bar = attachBar(findBar());
    if (req.url === "/state") {
      let ui = null;
      if (bar && !bar.isDestroyed()) {
        ui = await bar.webContents.executeJavaScript(
          `(() => {
            const sheet = document.getElementById("sheet");
            const buttons = [...document.querySelectorAll("#sheet button")].map((b) => b.textContent.trim());
            const heading = document.querySelector("#sheet b")?.textContent?.trim() ?? null;
            const text = document.querySelector("#sheet p")?.textContent?.trim() ?? null;
            return {
              ready: typeof prefs === "object" && !!prefs?.configured,
              settled: typeof settled === "boolean" ? settled : null,
              mode: typeof mode === "string" ? mode : null,
              sheetHidden: sheet ? sheet.hidden : true,
              sheetKind: sheet?.dataset?.kind ?? null,
              heading,
              text,
              buttons,
              visible: ${bar.isVisible()},
              focused: ${bar.isFocused()},
            };
          })()`,
          true,
        );
      }
      return send(200, { ok: true, pid: process.pid, ui, events });
    }
    if (req.url === "/show") {
      app.emit("second-instance", {}, ["tb"], userDataDir, {
        waylandOnly: false,
      });
      return send(200, { ok: true });
    }
    if (req.url === "/submit") {
      if (!bar || bar.isDestroyed())
        return send(400, { ok: false, error: "no bar" });
      await bar.webContents.executeJavaScript(
        `(() => {
          const el = document.getElementById("prompt");
          el.value = ${JSON.stringify(String(body.text || ""))};
          if (typeof refresh === "function") refresh();
          document.getElementById("command").requestSubmit();
          return true;
        })()`,
        true,
      );
      return send(200, { ok: true });
    }
    if (req.url === "/click-sheet") {
      if (!bar || bar.isDestroyed())
        return send(400, { ok: false, error: "no bar" });
      const clicked = await bar.webContents.executeJavaScript(
        `(() => {
          const target = ${JSON.stringify(String(body.label || ""))};
          const btn = [...document.querySelectorAll("#sheet button")].find(
            (b) => b.textContent.trim() === target,
          );
          if (!btn) return false;
          btn.click();
          return true;
        })()`,
        true,
      );
      return send(200, { ok: clicked });
    }
    if (req.url === "/clear-events") {
      events.length = 0;
      return send(200, { ok: true });
    }
    if (req.url === "/quit") {
      send(200, { ok: true });
      setTimeout(() => app.quit(), 25);
      return;
    }
    send(404, { ok: false, error: "unknown route" });
  } catch (error) {
    send(500, { ok: false, error: error.message });
  }
});

app.on("browser-window-created", () => {
  setTimeout(() => attachBar(findBar()), 50);
});

server.listen(controlPort, "127.0.0.1", () => {
  process.stdout.write(
    "TB_CONTROL " +
      JSON.stringify({ port: controlPort, pid: process.pid }) +
      "\n",
  );
});

require("../app/main");
