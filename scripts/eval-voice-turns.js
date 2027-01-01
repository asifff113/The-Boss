// Synthetic per-model benchmark for TB-10 end-of-turn pause cuts, delays,
// single-action corrections, literal dictation, and unsupported-language flags.
// NOTE: Uses modeled latency profiles only; real-audio runs await TB-04 clips.

const { measureTurnModels } = require("../app/voice-turn");

const defaultModelProfiles = [
  {
    id: "whisper-base",
    basePauseMs: 1200,
    unfinishedExtraMs: 1500,
    transcribeLatencyMs: 280,
    partialIntervalMs: 300,
    languages: ["en"],
  },
  {
    id: "whisper-small",
    basePauseMs: 1200,
    unfinishedExtraMs: 1500,
    transcribeLatencyMs: 620,
    partialIntervalMs: 450,
    languages: ["en", "bn"],
  },
  {
    id: "tinyasr",
    basePauseMs: 1200,
    unfinishedExtraMs: 1500,
    transcribeLatencyMs: 140,
    partialIntervalMs: 220,
    languages: ["en"],
  },
  {
    id: "parakeet",
    basePauseMs: 1200,
    unfinishedExtraMs: 1500,
    transcribeLatencyMs: 190,
    partialIntervalMs: 240,
    languages: ["en"],
  },
];

function buildTurnBenchmarkCases() {
  return [
    {
      id: "corr-inline-edge-brave",
      text: "Open Edge… actually Brave",
      pauseCheckText: "Open Edge…",
      gapMs: 1400,
      expectsWaitThroughPause: true,
      isCorrection: true,
    },
    {
      id: "corr-split-edge-brave",
      segments: [
        { text: "Open Edge…", startMs: 0, endMs: 900 },
        { text: "actually Brave", startMs: 2300, endMs: 3100 },
      ],
      gapMs: 1400,
      expectsWaitThroughPause: true,
      isCorrection: true,
    },
    {
      id: "corr-alias-age-breve",
      text: "Open age… actually breve",
      pauseCheckText: "Open age…",
      gapMs: 1300,
      expectsWaitThroughPause: true,
      isCorrection: true,
    },
    {
      id: "corr-banglish-edge-brave",
      text: "Edge kholo… actually Brave",
      pauseCheckText: "Edge kholo…",
      gapMs: 1400,
      expectsWaitThroughPause: true,
      isCorrection: true,
    },
    {
      id: "corr-full-scroll",
      text: "Scroll down… actually scroll up",
      pauseCheckText: "Scroll down…",
      gapMs: 1300,
      expectsWaitThroughPause: true,
      isCorrection: true,
    },
    {
      id: "corr-full-close",
      text: "Open Edge… sorry, close Notepad",
      pauseCheckText: "Open Edge…",
      gapMs: 1300,
      expectsWaitThroughPause: true,
      isCorrection: true,
    },
    {
      id: "pause-thinking-and",
      text: "Open Chrome and",
      gapMs: 1500,
      expectsWaitThroughPause: true,
    },
    {
      id: "pause-bare-verb",
      text: "Open",
      gapMs: 1400,
      expectsWaitThroughPause: true,
    },
    {
      id: "pause-complete-calc",
      text: "Open Calculator",
      gapMs: 1200,
      expectsWaitThroughPause: false,
    },
    {
      id: "pause-quick-stop",
      text: "Stop",
      gapMs: 700,
      expectsWaitThroughPause: false,
    },
    {
      id: "dictation-age",
      text: "type my age is 25",
      expectedText: "type my age is 25",
      gapMs: 1200,
      isDictation: true,
    },
    {
      id: "dictation-correction-literal",
      text: "type Open Edge... actually Brave",
      expectedText: "type Open Edge... actually Brave",
      gapMs: 1200,
      isDictation: true,
    },
    {
      id: "dictation-bangla-literal",
      text: "type ক্রোম খোলো",
      expectedText: "type ক্রোম খোলো",
      gapMs: 1200,
      isDictation: true,
    },
    {
      id: "unsupported-arabic",
      text: "افتح المتصفح",
      gapMs: 1200,
      expectUnsupported: true,
    },
    {
      id: "unsupported-cjk",
      text: "打开浏览器",
      gapMs: 1200,
      expectUnsupported: true,
    },
    {
      id: "unsupported-cyrillic",
      text: "открой браузер",
      gapMs: 1200,
      expectUnsupported: true,
    },
  ];
}

function runTurnBenchmark(models = defaultModelProfiles) {
  return measureTurnModels(buildTurnBenchmarkCases(), models);
}

function formatTable(results) {
  const lines = [
    "TB-10 Synthetic End-of-Turn & Correction Model Benchmark",
    "NOTE: Modeled latency profiles only; real-audio timing requires TB-04 clips.",
    "",
    "Model          Langs   Cases  EarlyCuts  MedMs  P95Ms  MaxMs  Corr1Act  DictLit  UnsupFlag",
    "-------------  ------  -----  ---------  -----  -----  -----  --------  -------  ---------",
  ];
  for (const r of Object.values(results)) {
    lines.push(
      [
        r.model.padEnd(13),
        r.languages.join(",").padEnd(6),
        String(r.totalCases).padStart(5),
        String(r.earlyCuts).padStart(9),
        String(r.medianDelayMs).padStart(5),
        String(r.p95DelayMs).padStart(5),
        String(r.maxDelayMs).padStart(5),
        `${r.singleActionCorrections}/${r.correctionTotal}`.padStart(8),
        `${r.literalDictationPreserved}/${r.dictationTotal}`.padStart(7),
        `${r.unsupportedFlagged}/${r.unsupportedTotal}`.padStart(9),
      ].join("  "),
    );
  }
  return lines.join("\n");
}

if (require.main === module) {
  const results = runTurnBenchmark();
  if (process.argv.includes("--json"))
    console.log(JSON.stringify(results, null, 2));
  else console.log(formatTable(results));
}

module.exports = {
  defaultModelProfiles,
  buildTurnBenchmarkCases,
  runTurnBenchmark,
};
