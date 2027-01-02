const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const {
  normalizeAliasMap,
  loadAppAliases,
  saveAppAliases,
  resolveCommandAliases,
  detectLanguageSupport,
} = require("../app/voice-aliases");
const {
  evaluateEndOfTurn,
  resolveTurnCorrections,
} = require("../app/voice-turn");
const { runTurnBenchmark } = require("../scripts/eval-voice-turns");

test("editable app alias store round-trips, validates bad keys, and scopes to installedApps", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tb-aliases-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "app-aliases.json");

  assert.deepEqual(loadAppAliases(file), {});
  saveAppAliases(file, { "My Browser": "Brave", "Code Editor": "VS Code" });
  assert.deepEqual(loadAppAliases(file), {
    "my browser": "Brave",
    "code editor": "VS Code",
  });

  // Invalid keys/values fail validation.
  assert.throws(() => normalizeAliasMap({ ["__proto__"]: "Calc" }));
  assert.throws(() => normalizeAliasMap({ constructor: "Calc" }));
  assert.throws(() => normalizeAliasMap({ "": "Calc" }));
  assert.throws(() => normalizeAliasMap({ foo: "" }));

  // Installed-app scoping prevents inventing an uninstalled app.
  const scoped = resolveCommandAliases("open breve", {
    installedApps: ["Chrome", "Notepad"],
  });
  assert.equal(scoped.aliasMatched, false);
  assert.equal(scoped.target, "breve");

  const installed = resolveCommandAliases("open breve", {
    installedApps: ["Chrome", "Brave"],
  });
  assert.equal(installed.aliasMatched, true);
  assert.equal(installed.text, "open Brave");
});

test("command-slot aliases handle English ASR mishearings, Bangla script, and Banglish", () => {
  const cases = [
    ["open anti gravity", "open Antigravity"],
    ["open age", "open Edge"],
    ["open breve", "open Brave"],
    ["open comb", "open Chrome"],
    ["chrome kholo", "open Chrome"],
    ["edge open koro", "open Edge"],
    ["notepad bondho koro", "close Notepad"],
    ["ক্রোম খোলো", "open Chrome"],
    ["ব্রেভ খোলো", "open Brave"],
    ["niche scroll koro", "scroll down"],
    ["নিচে স্ক্রল করো", "scroll down"],
    ["উপরে স্ক্রল করো", "scroll up"],
  ];
  for (const [input, expected] of cases) {
    const res = resolveCommandAliases(input);
    assert.equal(res.text, expected, input);
    assert.equal(res.literal, false, input);
  }
});

test("dictation content and non-command prose stay strictly literal", () => {
  for (const text of [
    "type my age is 25",
    "type anti gravity",
    "type Open Edge... actually Brave",
    "type ক্রোম খোলো",
    "search for brave new world",
    "label edge case",
  ]) {
    const resolved = resolveCommandAliases(text);
    assert.equal(resolved.text, text, text);
    assert.equal(resolved.literal, true, text);
    assert.equal(resolved.rewritten, false, text);

    const turn = resolveTurnCorrections(text);
    assert.equal(turn.text, text, text);
    assert.equal(turn.literal, true, text);
    assert.equal(turn.corrected, false, text);
  }

  // Ordinary prose outside command slots is never rewritten.
  for (const prose of [
    "the age of the file",
    "the brave knight",
    "a dark cloud",
  ]) {
    const res = resolveCommandAliases(prose);
    assert.equal(res.text, prose, prose);
    assert.equal(res.rewritten, false, prose);
  }
});

test("end-of-turn detection is independent of intent and extends unfinished utterances", () => {
  for (const unfinished of [
    "Open Edge…",
    "Open Chrome and",
    "Open",
    "Click the button,",
    "Switch to um",
    "খোলো",
  ]) {
    const atBase = evaluateEndOfTurn({
      text: unfinished,
      silenceMs: 1200,
      basePauseMs: 1200,
      unfinishedExtraMs: 1500,
    });
    assert.equal(atBase.complete, false, unfinished);
    assert.equal(atBase.reason, "unfinished", unfinished);
    assert.equal(atBase.requiredSilenceMs, 2700, unfinished);

    const afterExtra = evaluateEndOfTurn({
      text: unfinished,
      silenceMs: 2700,
      basePauseMs: 1200,
      unfinishedExtraMs: 1500,
    });
    assert.equal(afterExtra.complete, true, unfinished);
  }

  // maxHoldMs caps total silence wait.
  const capped = evaluateEndOfTurn({
    text: "Open Chrome and",
    silenceMs: 3000,
    basePauseMs: 2500,
    unfinishedExtraMs: 2500,
    maxHoldMs: 3500,
  });
  assert.equal(capped.requiredSilenceMs, 3500);
  assert.equal(capped.complete, false);

  // Complete command finishes at basePauseMs; standalone Stop finishes faster.
  const complete = evaluateEndOfTurn({
    text: "Open Calculator",
    silenceMs: 1200,
    basePauseMs: 1200,
  });
  assert.equal(complete.complete, true);
  assert.equal(complete.reason, "complete");

  const stop = evaluateEndOfTurn({
    text: "Stop",
    silenceMs: 700,
    basePauseMs: 1200,
  });
  assert.equal(stop.complete, true);
  assert.equal(stop.reason, "standalone-stop");
});

test("self-corrections produce one final action on the corrected target", () => {
  const inline = resolveTurnCorrections("Open Edge… actually Brave");
  assert.equal(inline.text, "open Brave");
  assert.equal(inline.corrected, true);
  assert.equal(inline.replacedTarget, "Edge");
  assert.equal(inline.finalTarget, "Brave");
  assert.equal(inline.actionCount, 1);

  const split = resolveTurnCorrections([
    { text: "Open Edge…", startMs: 0, endMs: 800 },
    { text: "actually Brave", startMs: 2200, endMs: 3000 },
  ]);
  assert.equal(split.text, "open Brave");
  assert.equal(split.corrected, true);
  assert.equal(split.actionCount, 1);

  const aliased = resolveTurnCorrections("Open age… actually breve");
  assert.equal(aliased.text, "open Brave");
  assert.equal(aliased.actionCount, 1);

  const banglish = resolveTurnCorrections("Edge kholo… actually Brave");
  assert.equal(banglish.text, "open Brave");
  assert.equal(banglish.actionCount, 1);

  const scroll = resolveTurnCorrections("Scroll down… actually scroll up");
  assert.equal(scroll.text, "scroll up");
  assert.equal(scroll.corrected, true);
  assert.equal(scroll.actionCount, 1);

  const full = resolveTurnCorrections("Open Edge… sorry, close Notepad");
  assert.equal(full.text, "close Notepad");
  assert.equal(full.corrected, true);
  assert.equal(full.actionCount, 1);

  // Gaps beyond mergeWindowMs stay distinct turns.
  const separate = resolveTurnCorrections(
    [
      { text: "Open Edge", startMs: 0, endMs: 800 },
      { text: "Open Brave", startMs: 5000, endMs: 5800 },
    ],
    { mergeWindowMs: 2500 },
  );
  assert.equal(separate.turns.length, 2);
  assert.equal(separate.actionCount, 2);
});

test("unsupported languages and non-command Bangla on English-only models are flagged honestly", () => {
  for (const [text, script] of [
    ["افتح المتصفح", "arabic"],
    ["打开浏览器", "cjk"],
    ["открой браузер", "cyrillic"],
    ["ब्राउज़र खोलो", "devanagari"],
  ]) {
    const lang = detectLanguageSupport(text, { modelLanguages: ["en", "bn"] });
    assert.equal(lang.supported, false, text);
    assert.equal(lang.script, script, text);
    assert.equal(lang.reason, "unsupported-language", text);
  }

  // General Bangla dictation on an English-only model is honestly flagged.
  const bnOnEn = detectLanguageSupport("আজকে আবহাওয়া ভালো", {
    modelLanguages: ["en"],
  });
  assert.equal(bnOnEn.supported, false);
  assert.equal(bnOnEn.script, "bengali");
  assert.equal(bnOnEn.reason, "model-language-unsupported");

  // Supported when the model includes Bangla or in a local mixed command slot.
  assert.equal(
    detectLanguageSupport("আজকে আবহাওয়া ভালো", { modelLanguages: ["en", "bn"] })
      .supported,
    true,
  );
  assert.equal(
    resolveCommandAliases("ক্রোম খোলো", { modelLanguages: ["en"] }).language
      .supported,
    true,
  );
});

test("per-model benchmark reports zero early cuts and valid JSON from CLI", () => {
  const results = runTurnBenchmark();
  for (const id of ["whisper-base", "whisper-small", "tinyasr", "parakeet"]) {
    assert.ok(results[id], id);
    assert.equal(results[id].earlyCuts, 0, id);
    assert.equal(
      results[id].singleActionCorrections,
      results[id].correctionTotal,
      id,
    );
    assert.equal(results[id].unsupportedFlagged, results[id].unsupportedTotal);
  }
  assert.equal(
    results["whisper-small"].literalDictationPreserved,
    results["whisper-small"].dictationTotal,
  );

  const script = path.join(__dirname, "../scripts/eval-voice-turns.js");
  const raw = execFileSync(process.execPath, [script, "--json"], {
    encoding: "utf8",
  });
  const parsed = JSON.parse(raw);
  assert.ok(
    parsed["tinyasr"].medianDelayMs < parsed["whisper-small"].medianDelayMs,
  );
});
