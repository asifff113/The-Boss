const test = require("node:test");
const assert = require("node:assert/strict");
const { choose, note, whichWindow, written } = require("../app/which-window");
const { findAppWindow, keep, openAppWindow } = require("../app/start-apps");
const { local, validate, openHint } = require("../app/commands");

const windows = { skip: process.platform !== "win32" && "Windows only" };
const titles = new Map([
  [11, "Trip plan - ChatGPT"],
  [12, "Household budget 2026 - ChatGPT"],
  [13, "News - Google Chrome"],
  [14, "Mail - Google Chrome"],
]);
// The one used last comes first.
let open, active;
test.beforeEach(() => {
  open = [
    { window: 12, file: "ChatGPT.exe" },
    { window: 14, file: "chrome.exe" },
    { window: 11, file: "ChatGPT.exe" },
    { window: 13, file: "chrome.exe" },
    { window: 15, file: "WindowsTerminal.exe" },
  ];
  active = 12;
  note([], () => false);
  note(open);
  keep(
    [
      { Name: "ChatGPT", AppID: "OpenAI.Codex!App" },
      { Name: "Claude", AppID: "Claude!Claude" },
      { Name: "Terminal", AppID: "Microsoft.WindowsTerminal!App" },
    ],
    () => open,
    { active: () => active, title: (window) => titles.get(window) },
  );
});
test.after(() => keep([]));

test("people can say which window they mean", () => {
  for (const [text, app, pick] of [
    ["the first window of the ChatGPT app", "chatgpt app", 1],
    ["second window of ChatGPT", "chatgpt", 2],
    ["the 2nd ChatGPT window", "chatgpt", 2],
    ["the other ChatGPT window", "chatgpt", "other"],
    ["ChatGPT window two", "chatgpt", 2],
    ["the last window of Chrome", "chrome", "last"],
    ["ChatGPT, window 2", "chatgpt", 2],
    ["ChatGPT, other window", "chatgpt", "other"],
  ])
    assert.deepEqual(whichWindow(text), { app, pick }, text);
  assert.deepEqual(whichWindow("the ChatGPT window about the budget"), {
    app: "chatgpt",
    pick: { title: "the budget" },
  });
  for (const text of ["ChatGPT", "the first chat", "window 2", "", null])
    assert.equal(whichWindow(text), undefined, String(text));
  // What a step says means the same when it's read again.
  for (const pick of [1, 9, "other", "last", { title: "budget" }])
    assert.deepEqual(whichWindow(written("chatgpt", pick)), {
      app: "chatgpt",
      pick,
    });
});

test("a window keeps its number while others come to the front", () => {
  const at = (pick) => choose(open.slice(), pick, { active })?.window;
  assert.equal(at(1), 15);
  const before = [1, 2, 3, 4, 5].map(at);
  open.reverse();
  note(open);
  assert.deepEqual([1, 2, 3, 4, 5].map(at), before);
  // A new one comes last, and a closed one gives up its place.
  open.unshift({ window: 20, file: "ChatGPT.exe" });
  note(open);
  assert.equal(at("last"), 20);
  open = open.filter(({ window }) => window !== 15);
  note(open, () => false);
  assert.equal(at(1), before[1]);
  // One on another virtual desktop is only out of sight.
  const away = open.filter(({ window }) => window !== before[1]);
  note(away, () => true);
  note(open);
  assert.equal(at(1), before[1]);
});

test("TB goes to exactly that window and never opens a new one", async () => {
  const brought = [];
  const bring = async (window) => !!brought.push(window);
  const go = (text) => openAppWindow(text, { bring });
  assert.equal(await go("ChatGPT, window 1"), "ChatGPT.exe");
  await go("ChatGPT, window 2");
  await go("ChatGPT, other window");
  await go("ChatGPT, window “budget”");
  await go("chrome, window 1");
  assert.deepEqual(brought, [11, 12, 11, 12, 13]);
  await assert.rejects(go("ChatGPT, window 3"), /only 2 windows open/);
  await assert.rejects(go("ChatGPT, window “taxes”"), /No open ChatGPT/);
  await assert.rejects(go("Claude, window 1"), /Claude isn’t open/);
  for (const text of ["Terminal, window 1", "WindowsTerminal, window 1"])
    await assert.rejects(go(text), /Unsupported app/, text);
  await assert.rejects(
    openAppWindow("ChatGPT, window 1", { bring: async () => false }),
    /Could not switch/,
  );
  assert.equal(brought.length, 5);
});

test("these requests need no AI", () => {
  for (const [text, step] of [
    ["go to the first window of ChatGPT app", "ChatGPT, window 1"],
    ["Go to the second window of the ChatGPT app.", "ChatGPT, window 2"],
    ["switch to the other chat GPT window", "ChatGPT, other window"],
    ["open the second Chrome window", "chrome, window 2"],
    ["open the start menu", "start menu"],
    ["go to the start menu", "start menu"],
    ["open start", "start menu"],
    ["show the taskbar", "taskbar"],
    ["open my minimized taskbar", "taskbar"],
    ["open the hidden task bar", "taskbar"],
  ])
    assert.deepEqual(
      local(text, "win32"),
      { action: "open", text: step },
      text,
    );
  for (const text of [
    "go to the first window",
    "go to the first window of terminal",
    "don’t open the start menu",
    "open the start menu and type notepad",
  ])
    assert.equal(local(text, "win32"), undefined, text);
  assert.equal(local("open the start menu", "darwin"), undefined);
});

test("an AI can ask for them too", windows, () => {
  const text = (value) => validate([{ action: "open", text: value }])[0].text;
  assert.equal(text("ChatGPT, window 2"), "ChatGPT, window 2");
  assert.equal(text("second ChatGPT window"), "ChatGPT, window 2");
  assert.equal(
    text(text('ChatGPT, window "Budget"')),
    "ChatGPT, window “budget”",
  );
  assert.equal(text("Start menu"), "start menu");
  assert.equal(text("Taskbar"), "taskbar");
  assert.throws(() => text("Terminal, window 1"), /Unsupported app/);
  assert.match(openHint, /“ChatGPT, window 2”/);
  assert.match(openHint, /“taskbar” or “start menu”/);
  assert.equal(findAppWindow("ChatGPT"), undefined);
});
