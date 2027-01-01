const { test } = require("node:test");
const assert = require("node:assert/strict");
const { Guard } = require("../app/controls/guard");

const click = { action: "click", x: 200, y: 600 };
const noop = async () => {};
function setup() {
  let destination = "original";
  const sent = [];
  const guard = new Guard({
    bounds: () => ({ x: 0, y: 0, width: 1000, height: 1000 }),
    read: async () => "same pixels",
    front: () => null,
    approve: async () => true,
    delay: noop,
    patchMatches: (a, b) => a === b,
    access: {
      close() {},
      focus: async () => ({
        window: destination,
        frame: { x: 0, y: 0, width: 1000, height: 1000 },
      }),
      run: async () => ({ window: destination, controls: [] }),
    },
  });
  function bind(frame = "same pixels") {
    return guard.bind(frame, async (steps, check) => {
      check();
      sent.push(steps);
    });
  }
  return {
    guard,
    sent,
    bind,
    change: () => {
      destination = "other";
    },
  };
}
test("a model cannot spend the same observation twice, even concurrently", async () => {
  const { guard, bind, sent } = setup();
  await guard.observe("same pixels");
  const first = bind(),
    second = bind();
  const attempts = await Promise.allSettled([first([click]), second([click])]);
  assert.deepEqual(
    attempts.map((a) => a.status),
    ["fulfilled", "rejected"],
  );
  assert.equal(sent.length, 1);
  await assert.rejects(first([click]), /target changed/);
});
test("a new capture with identical pixels, a mismatched frame and Stop invalidate a delayed click", async () => {
  const { guard, bind, sent } = setup();
  await guard.observe("same pixels");
  const old = bind();
  await guard.observe("same pixels");
  await assert.rejects(old([click]), /target changed/);
  assert.throws(() => bind("wrong"), /target changed/);
  const pending = bind();
  guard.reset();
  await assert.rejects(pending([click]));
  assert.equal(sent.length, 0);
});
test("a second click in one plan waits for another image, and the steps before it still run", async () => {
  const type = { action: "type", text: "hello" };
  const wait = { action: "wait" };
  const later = { ...click, x: 700 };
  for (const [first, rest] of [
    [[click], [later]],
    [[{ action: "open", text: "browser" }], [click, type]],
    [[{ action: "scroll", dy: 2 }, wait], [click]],
    [
      [click, { action: "press", text: "tab" }, type],
      [later, later],
    ],
  ]) {
    const { guard, bind, sent } = setup();
    await guard.observe("same pixels");
    const run = bind();
    assert.match(
      await run([...first, ...rest]),
      new RegExp(`^Step ${first.length + 1} and later were not sent\\.`),
    );
    assert.deepEqual(sent, [first]);
    // The picture is spent. Only a new one lets the rest follow.
    await assert.rejects(run(rest), /target changed/);
    await guard.observe("same pixels");
    await bind()(rest.slice(0, 1));
    assert.deepEqual(sent, [first, rest.slice(0, 1)]);
  }
  const { guard, bind, sent } = setup();
  await guard.observe("same pixels");
  assert.equal(await bind()([wait, click, type]), undefined);
  assert.deepEqual(sent, [[wait, click, type]]);
});
test("what happened to the first steps is still said when a later click waits", async () => {
  const { guard } = setup();
  await guard.observe("same pixels");
  const run = guard.bind("same pixels", async () => "No visible change.");
  assert.match(
    await run([click, { ...click, x: 700 }]),
    /^No visible change\. Step 2 and later were not sent\./,
  );
});
test("a stored check runs again at delivery and never transfers to a newer observation", async () => {
  const { guard } = setup();
  await guard.observe("same pixels");
  let release;
  const waiting = new Promise((resolve) => {
    release = resolve;
  });
  const act = guard.bind("same pixels", async (_, check) => {
    await waiting;
    check();
  });
  const pending = act([click]);
  await guard.observe("same pixels");
  release();
  await assert.rejects(pending, /target changed/);
});
test("even an unlabelled click cannot change windows while the picture stays identical", async () => {
  const { guard, change } = setup();
  guard.saw("same pixels", {});
  await guard.observe("same pixels");
  await guard.observation.focus;
  const before = await guard.before(click, noop);
  change();
  await assert.rejects(guard.recheck(before, click), /target changed/);
});

test("a desktop reporting only a stable window ID can still verify native clicks", async () => {
  const { guard } = setup();
  guard.access.focus = async () => ({ window: "stable" });
  guard.saw("same pixels", {});
  await guard.observe("same pixels");
  const before = await guard.before(click, noop);
  await guard.recheck(before, click);
  guard.access.focus = async () => null;
  await assert.rejects(guard.recheck(before, click), /target changed/);
});

// A small form. Each control has a name, a place and a state, as the system tells it.
function form({ after = () => {}, mode = "matters", names = {} } = {}) {
  const sent = [];
  const controls = ["Large", "Milk", "Sugar"].map((name, i) => ({
    id: "id-" + i,
    role: "checkbox",
    name: names[name] ?? name,
    x: 100,
    y: 100 + 200 * i,
    width: 100,
    height: 40,
    state: false,
  }));
  // What each place shows. The comparison looks only near the click.
  const screen = { window: "form", spots: ["a", "b", "c"], gone: new Set() };
  const picture = () => JSON.stringify([screen.window, ...screen.spots]);
  const place = (y) => Math.floor((y - 100) / 200);
  const guard = new Guard({
    bounds: () => ({ x: 0, y: 0, width: 1000, height: 1000 }),
    read: async () => picture(),
    front: () => ({ id: "app", name: "App" }),
    clicks: () => 0,
    strokes: () => 0,
    approve: async () => true,
    delay: noop,
    reviewMode: () => mode,
    patchMatches: (a, b, step) => {
      const [one, two] = [JSON.parse(a), JSON.parse(b)];
      const spot = step?.action?.includes("click") && place(step.y) + 1;
      return spot ? one[spot] === two[spot] : a === b;
    },
    access: {
      close() {},
      focus: async () => ({
        window: screen.window,
        frame: { x: 0, y: 0, width: 1000, height: 1000 },
      }),
      run: async (kind, target) =>
        kind === "snapshot"
          ? {
              window: screen.window,
              controls: controls.map((c) => ({ ...c })),
            }
          : target.window === screen.window &&
            !screen.gone.has(target.control.id),
    },
  });
  // Stands in for the desktop: it makes the usual checks, then the click counts.
  const run = async (plan) => {
    const frame = picture();
    guard.saw(frame, guard.hands());
    await guard.observe(frame);
    return guard.bind(frame, async (steps, check) => {
      let result = "";
      for (const [i, step] of steps.entries()) {
        check();
        const before = await guard.before(step, noop);
        const hand = { ...guard.hands(), own: {} };
        sent.push(step);
        if (step.action === "click") {
          screen.spots[place(step.y)] += "!";
          controls[place(step.y)].state = true;
        }
        after(step, { screen, controls, guard });
        result = await guard.after(step, steps[i + 1], {
          arrived: true,
          target: before.target,
          hand,
        });
      }
      return result;
    })(plan);
  };
  return { run, sent, guard };
}
const tick = (i, more) => ({
  action: "click",
  x: 150,
  y: 120 + 200 * i,
  effect: "none",
  ...more,
});
test("clicks on controls that stayed as the AI saw them go out in one call", async () => {
  const { run, sent } = form();
  const plan = [tick(0), tick(1), tick(2)];
  assert.doesNotMatch(await run(plan), /not sent/);
  assert.deepEqual(sent, plan);
});
test("a later click waits for a new picture as soon as anything about it is different", async () => {
  const second = /Step 2 and later were not sent/;
  const plan = [tick(0), tick(1)];
  for (const [what, options, steps = plan] of [
    [
      "its place looks different",
      { after: (_, { screen }) => (screen.spots[1] = "x") },
    ],
    [
      "another window has the keyboard",
      { after: (_, { screen }) => (screen.window = "other") },
    ],
    [
      "the control is gone",
      { after: (_, { screen }) => screen.gone.add("id-1") },
    ],
    [
      "the person clicked",
      { after: (_, { guard }) => (guard.clicks = () => 9) },
    ],
    ["its name costs something", { names: { Milk: "Delete" } }],
    ["the AI says that it sends", {}, [tick(0), tick(1, { effect: "send" })]],
    [
      "nobody counts the person's clicks",
      { after: (_, { guard }) => (guard.clicks = () => null) },
    ],
    ["there is no control", {}, [tick(0), tick(1, { x: 700 })]],
    ["it has no place", {}, [tick(0), { action: "click", effect: "none" }]],
    [
      "it is a double click",
      {},
      [tick(0), tick(1, { action: "double_click" })],
    ],
  ]) {
    const { run, sent } = form(options);
    // A window that changed can also end the call before the question comes up.
    const said = await run(steps).catch((error) => error.message);
    assert.deepEqual(sent, [steps[0]], what);
    if (what !== "another window has the keyboard")
      assert.match(said, /not sent|skipped/, what);
  }
  for (const first of [
    { action: "scroll", dy: 5, effect: "none" },
    { action: "press", text: "enter", effect: "none" },
    { action: "open", text: "browser", effect: "none" },
  ]) {
    const { run, sent } = form();
    assert.match(await run([first, tick(1)]), second, first.action);
    assert.deepEqual(sent, [first]);
  }
});
