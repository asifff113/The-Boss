// Separate Windows fixture app for restart-recovery verification.
// Records every received OS action independently to an append-only JSONL file.
const fs = require("node:fs");
const path = require("node:path");
const { app, BrowserWindow } = require("electron");

const [profile, ordersFile, actionsFile] = process.argv.slice(-3);
if (!profile || !ordersFile || !actionsFile)
  throw Error(
    "Usage: recovery-fixture-app.js <profile> <ordersFile> <actionsFile>",
  );

app.setPath("userData", profile);
app.commandLine.appendSwitch("disable-background-networking");
app.commandLine.appendSwitch("force-renderer-accessibility");
app.on("window-all-closed", () => {});

fs.mkdirSync(path.dirname(actionsFile), { recursive: true });
const tell = (message) =>
  process.stdout.write("FIXTURE " + JSON.stringify(message) + "\n");
const appendAction = (entry) =>
  fs.appendFileSync(
    actionsFile,
    JSON.stringify({ at: new Date().toISOString(), ...entry }) + "\n",
  );

let holdSend = false;
let sendCount = 0;
let rowsDone = [];

async function openFixture() {
  const win = new BrowserWindow({
    width: 520,
    height: 420,
    x: 60,
    y: 120,
    title: "Recovery Checklist",
    webPreferences: { sandbox: true, contextIsolation: true },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.on("page-title-updated", (event) => event.preventDefault());

  const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
  <title>Recovery Checklist</title>
  <style>
    body { font-family: system-ui, sans-serif; margin: 20px; background: #f8fafc; color: #0f172a; }
    h1 { font-size: 18px; margin: 0 0 14px; }
    .rows { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-bottom: 18px; }
    button { font-size: 15px; padding: 14px 16px; border: 1px solid #94a3b8; border-radius: 8px; background: #ffffff; cursor: pointer; }
    button.done { background: #15803d; color: #ffffff; border-color: #166534; }
    #send { width: 100%; background: #1d4ed8; color: #ffffff; border-color: #1e40af; font-weight: 600; }
    #status { margin-top: 12px; font-size: 13px; color: #475569; }
  </style>
</head>
<body>
  <h1>Recovery Checklist</h1>
  <div class="rows">
    <button id="row1" data-row="1">Row 1</button>
    <button id="row2" data-row="2">Row 2</button>
    <button id="row3" data-row="3">Row 3</button>
    <button id="row4" data-row="4">Row 4</button>
  </div>
  <button id="send">Send</button>
  <div id="status">Ready</div>
  <script>
    window.holdSend = false;
    window.rowsDone = [];
    window.sendCount = 0;
    for (let i = 1; i <= 4; i++) {
      const btn = document.getElementById("row" + i);
      btn.onclick = () => {
        if (!window.rowsDone.includes(i)) window.rowsDone.push(i);
        btn.classList.add("done");
        btn.textContent = "Row " + i + " done";
        document.getElementById("status").textContent = "Completed Row " + i;
        console.log("ACTION:" + JSON.stringify({ kind: "row", row: i }));
      };
    }
    document.getElementById("send").onclick = () => {
      window.sendCount++;
      console.log("ACTION:" + JSON.stringify({ kind: "send", count: window.sendCount }));
      if (!window.holdSend) {
        document.getElementById("send").textContent = "Sent";
        document.getElementById("status").textContent = "Sent (" + window.sendCount + ")";
      }
    };
  </script>
</body>
</html>`;

  win.webContents.on("console-message", (_event, _level, message) => {
    if (!message.startsWith("ACTION:")) return;
    try {
      const payload = JSON.parse(message.slice(7));
      if (payload.kind === "row") {
        rowsDone.push(payload.row);
        appendAction({ kind: "row", row: payload.row });
      } else if (payload.kind === "send") {
        sendCount++;
        appendAction({ kind: "send", count: sendCount });
      }
    } catch {}
  });

  await win.loadURL("data:text/html," + encodeURIComponent(html));
  return win;
}

app.whenReady().then(async () => {
  const win = await openFixture();
  win.show();
  win.focus();

  const run = (code) => win.webContents.executeJavaScript(code, true);
  const commands = {
    focus: () => {
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
      win.moveTop();
      tell({ focused: win.isFocused() });
    },
    holdSend: (flag) => {
      holdSend = flag === "true";
      return run(`window.holdSend = ${holdSend}; true`).then(() =>
        tell({ holdSend }),
      );
    },
    reset: async (flag) => {
      rowsDone = [];
      sendCount = 0;
      holdSend = flag === "true";
      await run(`
        window.holdSend = ${holdSend};
        window.rowsDone = [];
        window.sendCount = 0;
        for (let i = 1; i <= 4; i++) {
          const btn = document.getElementById("row" + i);
          btn.classList.remove("done");
          btn.textContent = "Row " + i;
        }
        document.getElementById("send").textContent = "Send";
        document.getElementById("status").textContent = "Ready";
        true;
      `);
      tell({ reset: true, holdSend });
    },
    where: async (id) => {
      const content = win.getContentBounds();
      const rect = await run(`(() => {
        const el = document.getElementById(${JSON.stringify(id)});
        const r = el.getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2, text: el.textContent };
      })()`);
      tell({
        id,
        x: Math.round(content.x + rect.x),
        y: Math.round(content.y + rect.y),
        text: rect.text,
      });
    },
    state: () => tell({ rowsDone: [...rowsDone], sendCount, holdSend }),
    quit: () => app.exit(0),
  };

  let offset = 0;
  setInterval(async () => {
    let text;
    try {
      text = fs.readFileSync(ordersFile, "utf8");
    } catch {
      return;
    }
    const from = offset;
    offset = text.lastIndexOf("\n") + 1;
    for (const line of text.slice(from, offset).split("\n")) {
      if (!line.trim()) continue;
      const [cmd, ...args] = line.trim().split(" ");
      await commands[cmd]?.(...args);
    }
  }, 20);

  tell({ ready: true });
});
