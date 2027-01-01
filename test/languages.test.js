const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync, existsSync } = require("node:fs");
const { join } = require("node:path");
const { local, validate } = require("../app/commands");
const { instructions, spokenStop } = require("../app/languages");
const { setOption } = require("../app/options");
const { saveConfig } = require("../app/providers");
const { transcribe } = require("../app/local-services");

test("speech is always read as English, whatever was chosen before", async () => {
  const passes = [];
  const request = async (_, { body }) => {
    passes.push([body.get("language"), body.get("translate")]);
    return { ok: true, json: async () => ({ text: "Scroll down." }) };
  };
  const { signal } = new AbortController();
  const text = await transcribe("data:audio/wav;base64,AAAA", request, signal);
  assert.equal(text, "Scroll down");
  // One pass. TB never asks which language it was.
  assert.deepEqual(passes, [["en", "false"]]);
});

test("every AI is told to answer in English", () => {
  assert.match(instructions, /Always reply in English/);
  // Writing or translating something for the person still works.
  assert.match(instructions, /asked to write or translate/);
});

test("there is no language to choose or to save any more", () => {
  assert.throws(() => setOption({}, "language", "id"), /couldn’t be changed/);
  const form = {
    provider: "chatgpt",
    model: "test",
    language: "id",
    preferences: "Keep it short.",
  };
  const saved = saveConfig({}, form);
  assert.equal(saved.language, undefined);
  assert.equal(saved.preferences, form.preferences);
});

test("the short commands are exact", () => {
  for (const [text, expected] of [
    ["scroll up", { action: "scroll", dy: -600 }],
    ["scroll down", { action: "scroll", dy: 600 }],
    ["open calculator", { action: "open", text: "calculator" }],
    ["open browser", { action: "open", text: "browser" }],
  ]) {
    assert.deepEqual(validate([local(text)]), [expected]);
    assert.deepEqual(local(" " + text.toUpperCase() + ". "), expected);
    assert.equal(local(text + " and click"), undefined);
    assert.equal(spokenStop(text), false);
  }
  for (const text of [
    "Gulir ke bawah",
    "Desplázate hacia abajo",
    "向下滚动",
    "constructor",
    "__proto__",
  ])
    assert.equal(local(text), undefined, text);
  // Whatever someone types themselves stays as it is.
  assert.equal(local("type मराठी 日本語 café!").text, "मराठी 日本語 café!");
});

test("a spoken stop works only alone", () => {
  for (const text of ["Stop", "stop listening.", " STOP! "]) {
    assert.ok(spokenStop(text), text);
    assert.equal(local(text), undefined);
  }
  for (const text of ["Stop and click", "Don’t stop", "Berhenti"])
    assert.equal(spokenStop(text), false, text);
});

test("the README walkthrough links to its video and uses local media", () => {
  const root = join(__dirname, "..");
  const page = readFileSync(join(root, "README.md"), "utf8");
  const preview = "docs/demo/tb-walkthrough.gif";
  const video = "docs/demo/tb-walkthrough.mp4";
  assert.match(
    page,
    /\]\(docs\/demo\/tb-walkthrough\.gif\)\]\(docs\/demo\/tb-walkthrough\.mp4\?raw=true\)/,
  );
  for (const file of [preview, video])
    assert.ok(existsSync(join(root, file)), file);
});

test("the repository has no separate language documentation directory", () => {
  const root = join(__dirname, "..");
  assert.ok(!existsSync(join(root, "docs/languages")));
});
