const test = require("node:test");
const assert = require("node:assert/strict");
const { mkdtempSync, readFileSync, rmSync, writeFileSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const pauses = require("../app/pauses");

test("a pause leaves its reason on this computer, without anything private", (t) => {
  const folder = mkdtempSync(join(tmpdir(), "tb-trace-"));
  t.after(() => {
    pauses.open({});
    rmSync(folder, { recursive: true, force: true });
  });
  const file = join(folder, "pauses.json");
  const read = () => JSON.parse(readFileSync(file, "utf8"));
  const pause = () => Error("Paused · The target changed. Ask again.");
  const compare = () => ({ pixels: 12, box: [1, 2, 3, 4] });
  pauses.open({ file, compare, version: "1.2.3" });
  pauses.note("step", {
    role: "menuitem",
    app: "chrome.exe",
    name: "Dinner with Sam at 7",
    link: "https://example.com/private",
    keys: ["id", "my secret words"],
  });
  pauses.picture("private picture", "private picture 2");
  // It goes on, so nothing is written yet.
  pauses.stopped(pause(), { again: true, looks: 1 });
  assert.throws(read);
  pauses.stopped(pause(), { looks: 2 });
  const [first] = read();
  assert.equal(first.version, "1.2.3");
  const [step, again, picture, paused] = first.steps;
  assert.equal(step.role, "menuitem");
  assert.equal(step.app, "chrome.exe");
  assert.deepEqual([step.name, step.link], ["other", "other"]);
  assert.deepEqual(step.keys, ["id", "other"]);
  assert.match(again.places[0], /^pause:.*test\.js:\d+$/);
  assert.equal(picture.pixels, 12);
  assert.equal(paused.looks, 2);
  assert.doesNotMatch(readFileSync(file, "utf8"), /private|secret|Sam|example/);
  // An AI can end without its last step, and then only the message says so.
  pauses.shown({ unfinished: true });
  assert.equal(read().length, 1, "It was written already");
  pauses.note("step", { role: "button" });
  pauses.shown({ unfinished: true, reason: "click" });
  assert.equal(read().at(-1).steps.at(-1).unfinished, true);
  // A failure is kept as TB's own reason, never in the words of a service.
  const { code } = require("../app/trouble");
  assert.equal(code("Unsupported action"), "unsupported-action");
  assert.equal(code("Puku returned 503."), "503");
  assert.equal(code("Your key sk-secret isn’t valid"), null);
  pauses.failed({ kind: "impossible", code: code("Unsupported action") });
  const [failed] = read().at(-1).steps;
  assert.deepEqual(
    [failed.what, failed.code],
    ["failed", "unsupported-action"],
  );
  // Only the last five, also after a damaged file.
  for (let i = 0; i < 7; i++) pauses.stopped(pause());
  assert.equal(read().length, 5);
  writeFileSync(file, "{ not json");
  pauses.stopped(pause());
  assert.equal(read().length, 1);
  // A folder that is gone doesn't get in the way.
  pauses.open({ file: join(folder, "gone", "pauses.json") });
  pauses.stopped(pause());
});
