const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { runInNewContext } = require("node:vm");
const {
  Drawing,
  choiceOf,
  linesOf,
  moved,
  shapeProblem,
} = require("../app/drawing");
const { validate, validateModel, repeats } = require("../app/commands");
const { View } = require("../app/zoom");

const circle = { action: "circle", x: 100, y: 100, w: 80, h: 40 };
const arrow = { action: "arrow", path: "100,100 400,400" };
const sketch = { action: "sketch", path: "600,600 700,600 | 650,550 650,650" };
const windows = process.platform === "win32";

test("the points of a drawing are read, and anything else is refused", () => {
  assert.deepEqual(linesOf("1,2 3,4 | 5.5,6 7,8"), [
    [
      [1, 2],
      [3, 4],
    ],
    [
      [5.5, 6],
      [7, 8],
    ],
  ]);
  assert.deepEqual(linesOf(" 1, 2  3 ,4 | "), [
    [
      [1, 2],
      [3, 4],
    ],
  ]);
  for (const path of [
    undefined,
    "",
    "|",
    "1,2",
    "1,2 1001,4",
    "1,2 -3,4",
    "1,2 a,b",
    "1,2 3",
    "1,2 1e3,4",
    '1,2 3,4"/><script>',
    Array(401).fill("1,1").join(" "),
    Array(41).fill("1,1 2,2").join("|"),
    "1,1 ".repeat(3000),
  ])
    assert.equal(linesOf(path), null, String(path).slice(0, 40));
});

test("a shape needs its place, and the AI hears what to correct", () => {
  for (const step of [circle, arrow, sketch, { ...circle, text: "Here" }])
    assert.equal(shapeProblem(step), "");
  assert.match(shapeProblem({ action: "circle", x: 1, y: 1 }), /x, y, w and h/);
  assert.match(shapeProblem({ ...circle, x: 950 }), /inside the image/);
  assert.match(shapeProblem({ action: "arrow" }), /one line/);
  assert.match(shapeProblem({ ...sketch, action: "arrow" }), /one line/);
  assert.match(shapeProblem({ action: "sketch", path: "1,1" }), /Put \|/);
  assert.match(shapeProblem({ ...circle, text: "x".repeat(81) }), /80/);
});

test("a question has two or three short answers", () => {
  assert.deepEqual(choiceOf("Which one? | This | That | Both"), {
    question: "Which one?",
    options: ["This", "That", "Both"],
  });
  for (const text of [
    undefined,
    "Which one?",
    "Which one? | This",
    "Which one? | a | b | c | d",
    "Which one? | a | a",
    "Which one? | a | ",
    "Which one? | a | " + "b".repeat(25),
    "q".repeat(81) + " | a | b",
  ])
    assert.equal(choiceOf(text), null);
});

test("the AI can draw on Windows, where TB can tell that the page moved", () => {
  const plan = [circle, arrow, sketch].map((step) => ({ ...step }));
  const ask = [{ action: "choose", text: "Which one? | This | That" }];
  if (!windows) {
    assert.throws(() => validate(plan), /Unsupported action/);
    assert.throws(() => validate(ask), /Unsupported action/);
    return;
  }
  assert.ok(validateModel(plan).every((step) => step.effect === "none"));
  validate(ask);
  assert.throws(() => validate([{ action: "arrow" }]), /Invalid drawing/);
  assert.throws(() => validate([...ask, circle]), /Invalid question/);
  // The same kind of shape somewhere else is no repeated action.
  assert.equal(repeats([arrow], [{ ...arrow }]), true);
  assert.equal(repeats([arrow], [{ ...arrow, path: "1,1 2,2" }]), false);
});

test("a drawing chosen in a close-up lands on the full screen", async (t) => {
  if (!windows) return t.skip();
  const png = (n) => "data:image/png;base64," + n.repeat(4);
  let sent;
  const view = new View({
    frame: async () => png("a"),
    act: async (steps) => (sent = steps),
    zoom: async (region) => ({ frame: png("b"), image: png("c"), region }),
  });
  await view.read(() => true);
  const box = { action: "zoom", x: 200, y: 400, w: 100, h: 100 };
  const next = view.resolve([{ ...box, effect: "none" }]);
  await view.read(() => true, next.box);
  const { steps } = view.resolve([
    { action: "arrow", path: "0,0 500,1000", effect: "none" },
  ]);
  await view.act(steps);
  assert.equal(sent[0].path, "200,400 250,500");
});

// Small pictures: a white place with dark dots at these positions.
const picture = (dots, base = 255, size = 400) => {
  const bitmap = Buffer.alloc(size * 4, base);
  for (const i of dots) bitmap.fill(0, i * 4, i * 4 + 3);
  return bitmap;
};
const letters = [...Array(40)].map((_, i) => 20 + i * 3);

test("words that scrolled away count, and a blinking cursor doesn't", () => {
  const before = picture(letters);
  assert.equal(moved(before, picture(letters)), false);
  assert.equal(moved(before, picture([...letters, 5, 6, 7, 8])), false);
  assert.equal(moved(before, picture(letters.map((i) => i + 1))), true);
  assert.equal(moved(before, picture([])), true);
  assert.equal(moved(before, picture([], 30)), true);
  assert.equal(moved(null, before), false);
  assert.equal(moved(before, picture([], 255, 100)), false);
});

function setup(t, overrides = {}) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const desk = {
    window: 7n,
    frame: { x: 0, y: 0, width: 1000, height: 800 },
    dots: letters,
    used: true,
    pointer: { x: 900, y: 900 },
    looks: 0,
    sent: [],
    log: [],
    windows: [],
  };
  const drawing = new Drawing({
    open: async () => {
      const win = {
        destroyed: false,
        isDestroyed: () => win.destroyed,
        destroy: () => (win.destroyed = true),
        showInactive() {},
        webContents: { send: (name, step) => desk.sent.push(step.action) },
      };
      desk.windows.push(win);
      return win;
    },
    front: () => desk.window,
    frameOf: () => desk.frame,
    look: async (places) => {
      desk.looks++;
      return places.map(() => (desk.covered ? null : picture(desk.dots)));
    },
    used: () => desk.used,
    pointer: () => desk.pointer,
    changed: (active) => desk.log.push(active),
    gone: (text) => desk.log.push("gone: " + text),
    ...overrides,
  });
  const pass = async (ms) => {
    for (let i = 0; i < ms; i += 100) {
      t.mock.timers.tick(100);
      for (let j = 0; j < 8; j++) await Promise.resolve();
    }
  };
  const request = { by: {}, text: "Circle the total", display: { id: 1 } };
  return { desk, drawing, pass, request };
}

test("a drawing stays until someone clears it", async (t) => {
  const { desk, drawing, pass, request } = setup(t);
  assert.equal(drawing.clears("clear"), false);
  await drawing.add(circle, request);
  await drawing.add(arrow, request);
  await pass(60000);
  assert.equal(drawing.active, true);
  assert.deepEqual(desk.sent, ["circle", "arrow"]);
  assert.equal(desk.windows.length, 1);
  drawing.clear();
  assert.equal(drawing.active, false);
  await pass(100);
  assert.equal(desk.windows[0].destroyed, true);
  assert.deepEqual(desk.log, [true, true, false]);
  const { looks } = desk;
  await pass(5000);
  assert.equal(desk.looks, looks, "It still looks at the screen");
});

test("the next drawing replaces the last one, unless it's meant to add", async (t) => {
  const { desk, drawing, request } = setup(t);
  await drawing.add(circle, request);
  await drawing.add(arrow, {
    ...request,
    by: {},
    text: "Also draw an arrow to the total",
  });
  assert.equal(drawing.shapes.length, 2);
  await drawing.add(circle, { ...request, by: {}, text: "Circle the rent" });
  assert.equal(drawing.shapes.length, 1);
  await Promise.resolve();
  assert.deepEqual(
    desk.windows.map((win) => win.destroyed),
    [true, false],
  );
});

test("only words about the drawing clear it", async (t) => {
  const { drawing, request } = setup(t);
  await drawing.add(circle, request);
  for (const text of [
    "clear",
    "clear it",
    "clear the drawing",
    "erase that",
    "remove the arrow",
    "delete the circles",
    "clear the screen",
  ])
    assert.equal(drawing.clears(text), true, text);
  for (const text of [
    "delete it",
    "remove this",
    "delete the file",
    "clear the cart",
    "clear my history",
    "delete",
  ])
    assert.equal(drawing.clears(text), false, text);
});

test("a page that scrolls takes the drawing with it", async (t) => {
  const { desk, drawing, pass, request } = setup(t);
  await drawing.add(circle, request);
  await pass(1200);
  desk.dots = letters.map((i) => i + 1);
  await pass(1500);
  assert.equal(drawing.active, false);
  assert.equal(desk.log.at(-1), "gone: Circle the total");
});

test("a menu that opens there for a moment doesn't clear it", async (t) => {
  const { desk, drawing, pass, request } = setup(t);
  await drawing.add(circle, request);
  await pass(1100);
  desk.dots = [];
  await pass(500);
  desk.dots = letters;
  await pass(3000);
  assert.equal(drawing.active, true);
});

test("a button that lights up under the mouse is no other page", async (t) => {
  const { desk, drawing, pass, request } = setup(t);
  await drawing.add(circle, request);
  await pass(1100);
  desk.pointer = { x: 120, y: 120 };
  desk.dots = [];
  await pass(3000);
  assert.equal(drawing.active, true);
});

test("nobody touched anything, so TB doesn't look at the screen", async (t) => {
  const { desk, drawing, pass, request } = setup(t);
  desk.used = false;
  await drawing.add(circle, request);
  await pass(20000);
  assert.equal(desk.looks, 1);
});

test("a place under the bar counts from when it can be seen", async (t) => {
  const { desk, drawing, pass, request } = setup(t);
  desk.covered = true;
  await drawing.add(circle, request);
  await pass(1100);
  desk.covered = false;
  desk.dots = letters.map((i) => i + 1);
  await pass(3000);
  assert.equal(drawing.active, true);
  desk.dots = letters;
  await pass(1500);
  assert.equal(drawing.active, false);
});

test("moving or closing the window clears it", async (t) => {
  for (const frame of [{ x: 40, y: 0, width: 1000, height: 800 }, null]) {
    const { desk, drawing, pass, request } = setup(t);
    await drawing.add(circle, request);
    await pass(300);
    desk.frame = frame;
    await pass(1500);
    assert.equal(drawing.active, false);
    t.mock.timers.reset();
  }
});

test("a sketch is about its window, not about what's under it", async (t) => {
  const { desk, drawing, pass, request } = setup(t);
  await drawing.add(sketch, request);
  desk.dots = [];
  await pass(2000);
  assert.equal(drawing.active, true);
  // TB's own bar has the keyboard.
  desk.window = null;
  await pass(2000);
  assert.equal(drawing.active, true);
  assert.equal(desk.looks, 0);
  desk.window = 8n;
  await pass(1500);
  assert.equal(drawing.active, false);
});

test("a drawing cleared while its window opens never shows", async (t) => {
  let ready;
  const win = {
    isDestroyed: () => false,
    destroy: () => (win.gone = true),
    showInactive: () => assert.fail("It showed"),
  };
  const { drawing, request } = setup(t, {
    open: () => new Promise((resolve) => (ready = resolve)),
  });
  const added = drawing.add(circle, request);
  drawing.clear();
  ready(win);
  assert.equal(await added, false);
  await Promise.resolve();
  assert.equal(win.gone, true);
});

test("a window that can't open ends the step and leaves nothing behind", async (t) => {
  const { drawing, request } = setup(t, {
    open: async () => {
      throw Error("No window");
    },
  });
  await assert.rejects(drawing.add(circle, request), /No window/);
  assert.equal(drawing.active, false);
});

test("lines bend gently and keep their corners", () => {
  const context = { document: {}, performance };
  runInNewContext(
    readFileSync(require.resolve("../app/ink.js"), "utf8"),
    context,
  );
  const { smooth, arrowPaths } = context;
  // Control points on the corners themselves make straight lines.
  assert.equal(
    smooth([
      [0, 0],
      [100, 0],
      [100, 100],
    ]),
    "M0 0C0 0 100 0 100 0C100 0 100 100 100 100",
  );
  assert.notEqual(
    smooth([
      [0, 0],
      [100, 0],
      [200, 50],
    ]),
    "M0 0C0 0 100 0 100 0C100 0 200 50 200 50",
  );
  const { paths, line } = arrowPaths([
    [0, 0],
    [300, 0],
  ]);
  assert.equal(line.length, 3);
  assert.ok(Math.abs(line[1][1]) > 10, "It bends a little");
  assert.match(paths[0], / 300 0$/);
  assert.match(paths[1], /L300 0L/);
});
