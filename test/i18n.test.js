const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { translate } = require("../app/i18n");
const { written } = require("./fixtures/ui-strings");

test("values fill the gaps of a sentence, and nothing else changes", () => {
  assert.equal(translate("Start listening"), "Start listening");
  assert.equal(translate("Signed in to {service}"), "Signed in to {service}");
  // A value is never read as another gap to fill in.
  assert.equal(
    translate("{service} didn’t accept your key", {
      service: "NotAllowedError {service}",
    }),
    "NotAllowedError {service} didn’t accept your key",
  );
  assert.equal(translate(undefined), undefined);
});

test("the app speaks only English", () => {
  const foreign =
    /[\p{Script=Han}\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Arabic}\p{Script=Cyrillic}\p{Script=Devanagari}]/u;
  // Names of keys and buttons that TB meets in other apps are never shown.
  const readsOnly = ["cost.js"];
  const app = path.join(__dirname, "../app");
  const found = [];
  for (const file of fs.readdirSync(app, { recursive: true })) {
    if (!/\.(?:js|json|html)$/.test(file)) continue;
    if (readsOnly.includes(path.basename(file))) continue;
    const text = fs.readFileSync(path.join(app, file), "utf8");
    for (const [i, line] of text.split("\n").entries())
      // Invisible fillers are only named, so that nobody can hide text with them.
      if (foreign.test(line.replace(/[ᅟᅠㅤﾠ]/g, "")))
        found.push(file + ":" + (i + 1));
  }
  assert.deepEqual(found, []);
  assert.ok(written().has("Voice"));
  assert.ok(!written().has("Search languages"));
});
