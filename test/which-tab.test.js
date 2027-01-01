const test = require("node:test");
const assert = require("node:assert/strict");
const { findTab, label, whichTab, written } = require("../app/which-tab");
const { local, validate } = require("../app/commands");

const windows = { skip: process.platform !== "win32" };
const tab = (name, index, selected = false) => ({ name, index, selected });
const mine = [
  "Inbox - Mail",
  "Undergrad CS Thesis Problem Discovery - Grok - Memory usage - 514 MB",
  "Usage & Billing — Grok Dashboard - Memory usage - 237 MB",
  "DeepSeek - Into the Unknown - Memory usage - 97.0 MB",
  "New Tab",
].map((name, i) => tab(name, i, i === 3));

test("words that name a tab", () => {
  for (const [text, app, at, title] of [
    ["the second grok tab in the brave browser", "brave", 2, "grok"],
    ["the second tab of the Grok on the Brave browser.", "brave", 2, "grok"],
    ["brave browser and go to the second grok tab", "brave", 2, "grok"],
    ["Brave, tab 2 “grok”", "brave", 2, "grok"],
    ['Google Chrome, tab "budget 2027"', "chrome", undefined, "budget 2027"],
    ["the grok.com tab in Edge", "edge", undefined, "grok"],
    ["tab 12 in chrome", "chrome", 12, undefined],
    ["the last tab in the browser", "browser", "last", undefined],
    ["the other grok tab in brave", "brave", "other", "grok"],
  ]) {
    const found = whichTab(text);
    assert.deepEqual(
      [found.app, found.at, found.title],
      [app, at, title],
      text,
    );
    // Reading what TB writes gives the same tab.
    const again = whichTab(written(found));
    assert.deepEqual([again.app, again.at, again.title], [app, at, title]);
  }
  assert(whichTab("Brave, all tabs").all);
  for (const text of [
    "a new tab in chrome",
    "the next tab in chrome",
    "this tab",
    "brave",
    "the taboo page",
    undefined,
  ])
    assert.equal(whichTab(text), undefined, text);
});

test("it finds the tab by its title and its place", () => {
  const at = (wanted, all = [mine]) => findTab(all, wanted).tab?.index;
  assert.equal(at({ title: "grok" }), 1);
  assert.equal(at({ title: "grok", at: 2 }), 2);
  assert.equal(at({ title: "grok", at: "last" }), 2);
  assert.equal(at({ title: "grok usage" }), 2);
  // Heard or written a little differently.
  assert.equal(at({ title: "grock", at: 2 }), 2);
  assert.equal(at({ title: "deep seek" }), 3);
  assert.equal(at({ at: 5 }), 4);
  assert.equal(at({ at: "last" }), 4);
  // Never something else instead.
  assert.equal(at({ title: "grok", at: 3 }), undefined);
  assert.equal(at({ title: "gemini" }), undefined);
  assert.equal(at({ at: 9 }), undefined);
  assert.equal(at({ title: "..." }), undefined);
  assert.equal(at({ title: "grok4" }), undefined);
  const years = [tab("Budget 2026", 0), tab("Budget 2027", 1)];
  assert.equal(at({ title: "budget 2027" }, [years]), 1);
  assert.equal(at({ title: "budget 2028" }, [years]), undefined);
  // The browser adds this itself.
  assert.equal(at({ title: "memory" }), undefined);
  assert.equal(
    label(mine[1].name),
    "Undergrad CS Thesis Problem Discovery - Grok",
  );
  // One that's in front already is the one they mean, unless they want the other.
  const front = mine.map((one, i) => ({ ...one, selected: i === 2 }));
  assert.equal(at({ title: "grok" }, [front]), 2);
  assert.equal(at({ title: "grok", at: "other" }, [front]), 1);
  // With titles, it goes on counting in the next window. A number alone doesn't.
  const second = [tab("Grok", 0, true)];
  assert.equal(
    findTab([mine, second], { title: "grok", at: 3 }).tab,
    second[0],
  );
  assert.equal(findTab([[], second], { at: 1 }).tab, second[0]);
});

test(
  "spoken words go straight to a tab, if they clearly mean one",
  windows,
  () => {
    for (const [text, step] of [
      ["go to the second grok tab in the brave browser", "brave, tab 2 “grok”"],
      ["switch to the grok usage tab in brave", "brave, tab “grok usage”"],
      ["go to the second grok tab", "browser, tab 2 “grok”"],
    ])
      assert.deepEqual(local(text), { action: "open", text: step });
    for (const text of [
      "go to the settings tab",
      "close the second grok tab in brave",
      "open a new tab in chrome",
      "go to the second grok tab in brave and scroll down",
    ])
      assert.notEqual(local(text)?.action, "open", text);
    const [step] = validate([{ action: "open", text: 'Brave, tab "Grok"' }]);
    assert.equal(step.text, "brave, tab “grok”");
  },
);
