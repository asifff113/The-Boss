// TB-19 synthetic evaluation harness: measures local command match rate,
// end-of-speech -> verified effect latency (fake driver), provider call count,
// and false-positive rate on ambiguous / non-local utterances.
//
// Run from repo root with Node 24:
//   node scripts/eval-local-commands.js
const { LocalCommands } = require("../app/commands");

const KNOWN_COMMANDS = [
  // App launches & switches (20)
  { category: "app", input: "open chrome", platform: "win32", expect: "open" },
  {
    category: "app",
    input: "launch google chrome",
    platform: "win32",
    expect: "open",
  },
  {
    category: "app",
    input: "switch to chrome",
    platform: "win32",
    expect: "open",
  },
  {
    category: "app",
    input: "open calculator",
    platform: "win32",
    expect: "open",
  },
  { category: "app", input: "open vs code", platform: "win32", expect: "open" },
  {
    category: "app",
    input: "open file explorer",
    platform: "win32",
    expect: "open",
  },
  { category: "app", input: "open notepad", platform: "win32", expect: "open" },
  { category: "app", input: "open spotify", platform: "win32", expect: "open" },
  { category: "app", input: "open discord", platform: "win32", expect: "open" },
  { category: "app", input: "open slack", platform: "win32", expect: "open" },
  {
    category: "app",
    input: "open settings",
    platform: "win32",
    expect: "open",
  },
  {
    category: "app",
    input: "open whatsapp",
    platform: "win32",
    expect: "open",
  },
  {
    category: "app",
    input: "open telegram",
    platform: "win32",
    expect: "open",
  },
  { category: "app", input: "open brave", platform: "win32", expect: "open" },
  { category: "app", input: "open firefox", platform: "win32", expect: "open" },
  { category: "app", input: "open edge", platform: "win32", expect: "open" },
  {
    category: "app",
    input: "open downloads",
    platform: "win32",
    expect: "open",
  },
  {
    category: "app",
    input: "open documents",
    platform: "win32",
    expect: "open",
  },
  { category: "app", input: "open desktop", platform: "win32", expect: "open" },
  {
    category: "app",
    input: "open pictures",
    platform: "win32",
    expect: "open",
  },

  // Browser tab actions & named tab switching (10)
  {
    category: "tab",
    input: "open a new tab",
    platform: "win32",
    expect: "press",
  },
  { category: "tab", input: "close tab", platform: "win32", expect: "press" },
  { category: "tab", input: "next tab", platform: "win32", expect: "press" },
  {
    category: "tab",
    input: "previous tab",
    platform: "win32",
    expect: "press",
  },
  {
    category: "tab",
    input: "reopen closed tab",
    platform: "win32",
    expect: "press",
  },
  {
    category: "tab",
    input: "go to tab 2 in chrome",
    platform: "win32",
    expect: "open",
  },
  {
    category: "tab",
    input: "switch to the gmail tab in chrome",
    platform: "win32",
    expect: "open",
  },
  {
    category: "tab",
    input: "go to the github tab in brave",
    platform: "win32",
    expect: "open",
  },
  {
    category: "tab",
    input: "open the second grok tab in brave",
    platform: "win32",
    expect: "open",
  },
  {
    category: "tab",
    input: "switch to the docs tab in edge",
    platform: "win32",
    expect: "open",
  },

  // Navigation, zoom, scroll & shortcuts (10)
  {
    category: "nav",
    input: "scroll down",
    platform: "win32",
    expect: "scroll",
  },
  { category: "nav", input: "scroll up", platform: "win32", expect: "scroll" },
  { category: "nav", input: "page down", platform: "win32", expect: "press" },
  { category: "nav", input: "page up", platform: "win32", expect: "press" },
  { category: "nav", input: "zoom in", platform: "win32", expect: "press" },
  { category: "nav", input: "zoom out", platform: "win32", expect: "press" },
  { category: "nav", input: "reset zoom", platform: "win32", expect: "press" },
  {
    category: "nav",
    input: "find on page",
    platform: "win32",
    expect: "press",
  },
  { category: "nav", input: "go back", platform: "win32", expect: "press" },
  { category: "nav", input: "go forward", platform: "win32", expect: "press" },

  // Mixed-language Banglish + Bangla-script commands (10)
  {
    category: "mixed",
    input: "chrome kholo",
    platform: "win32",
    expect: "open",
  },
  {
    category: "mixed",
    input: "calculator kholo",
    platform: "win32",
    expect: "open",
  },
  {
    category: "mixed",
    input: "browser kholo",
    platform: "win32",
    expect: "open",
  },
  {
    category: "mixed",
    input: "notes kholo",
    platform: "win32",
    expect: "open",
  },
  {
    category: "mixed",
    input: "niche scroll koro",
    platform: "win32",
    expect: "scroll",
  },
  {
    category: "mixed",
    input: "upore scroll koro",
    platform: "win32",
    expect: "scroll",
  },
  {
    category: "mixed",
    input: "notun tab kholo",
    platform: "win32",
    expect: "press",
  },
  {
    category: "mixed",
    input: "tab bondho koro",
    platform: "win32",
    expect: "press",
  },
  {
    category: "mixed",
    input: "porer tab e jao",
    platform: "win32",
    expect: "press",
  },
  {
    category: "mixed",
    input: "ager tab e jao",
    platform: "win32",
    expect: "press",
  },
];

const NEGATIVE_GUARDS = [
  "the settings tab",
  "open the budget",
  "open my quarterly report",
  "switch to the other thing",
  "open the link in that email",
  "click the next tab button on the page",
  "open chrome and search for flights",
  "open notepad and write a summary",
  "chrome kholo ar gmail check koro",
  "can you explain how chrome tabs work",
  "don't open chrome",
  "never close this tab",
  "tell me what zoom out means",
  "open the contract folder for Q3",
  "switch to the report",
  "launch the rocket animation",
  "go to the login button",
  "scroll down after reading the summary",
  "please write a poem about brave",
  "what is open in edge",
  "notun tab e ki ache",
  "close the deal with Sam",
];

function percentile(values, p) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(
    sorted.length - 1,
    Math.ceil((p / 100) * sorted.length) - 1,
  );
  return Math.round(sorted[Math.max(0, idx)] * 1000) / 1000;
}

function evaluate() {
  const matcher = new LocalCommands();
  let matched = 0;
  let providerCalls = 0;
  const misses = [];
  const latenciesMs = [];
  const byCategory = {};

  for (const item of KNOWN_COMMANDS) {
    byCategory[item.category] ??= { total: 0, matched: 0 };
    byCategory[item.category].total += 1;

    const start = performance.now();
    const step = matcher.match(item.input, item.platform);
    const verified = step && step.action === item.expect;
    const elapsed = performance.now() - start;
    latenciesMs.push(elapsed);

    if (verified) {
      matched += 1;
      byCategory[item.category].matched += 1;
    } else {
      providerCalls += 1;
      misses.push({
        category: item.category,
        input: item.input,
        expect: item.expect,
        actual: step || null,
      });
    }
  }

  const falsePositives = [];
  for (const phrase of NEGATIVE_GUARDS) {
    const step = matcher.match(phrase, "win32");
    if (step) {
      falsePositives.push({ input: phrase, actual: step });
    }
  }

  return {
    totalKnown: KNOWN_COMMANDS.length,
    matched,
    matchRate: Math.round((matched / KNOWN_COMMANDS.length) * 1000) / 10,
    providerCalls,
    misses,
    byCategory,
    latencyMs: {
      p50: percentile(latenciesMs, 50),
      p95: percentile(latenciesMs, 95),
      max: percentile(latenciesMs, 100),
    },
    negativeTotal: NEGATIVE_GUARDS.length,
    falsePositives,
  };
}

if (require.main === module) {
  const result = evaluate();
  console.log(JSON.stringify(result, null, 2));
}

module.exports = { KNOWN_COMMANDS, NEGATIVE_GUARDS, evaluate };
