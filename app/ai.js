// The services TB works with, in the words people see. Shared by the main
// process and its windows, so a key is recognized before anything is sent.
// “connection” is the id used in preferences. Live models hear you directly.
const terra = "Sees your screen well, and answers quickly.";
const services = [
  {
    name: "OpenAI",
    key: /^sk-(?:proj|svcacct|admin)-/,
    keyPage: "api",
    models: [
      {
        connection: "openai",
        id: "gpt-6.1-terra",
        name: "GPT-6.1 Terra",
        detail: "Sees your screen well. Billed separately from ChatGPT.",
      },
      {
        connection: "openai",
        id: "gpt-6.2-sol",
        name: "GPT-6.2 Sol",
        detail: "Better at long tasks. Costs more.",
      },
      {
        connection: "api",
        id: "gpt-realtime-2.1",
        name: "GPT Realtime 2.1",
        detail: "Hears you directly, so your voice goes to OpenAI.",
        live: true,
      },
    ],
  },
  {
    name: "Google",
    key: /^(?:AIza|AQ\.)/,
    keyPage: "gemini",
    models: [
      {
        connection: "gemini",
        id: "gemini-4-live",
        name: "Gemini 4 Live",
        detail: "Follows along live. Your voice and screen go to Google.",
        live: true,
      },
      {
        connection: "gemini",
        id: "gemini-3.8-live",
        name: "Gemini 3.8 Live",
        detail: "The earlier version. Also hears you directly.",
        live: true,
      },
      {
        connection: "google",
        id: "gemini-4-neon",
        name: "Gemini 4 Neon",
        detail: "Your voice stays on this computer.",
      },
    ],
  },
  {
    name: "OpenRouter",
    key: /^sk-or-/,
    keyPage: "openrouter",
    models: [
      {
        connection: "openrouter",
        id: "openai/gpt-6.1-terra",
        name: "GPT-6.1 Terra",
        detail: terra,
      },
      {
        connection: "openrouter",
        id: "anthropic/claude-haiku-5.5",
        name: "Claude Haiku 5.5",
        detail: "Anthropic’s small, quick model.",
      },
      {
        connection: "openrouter",
        id: "google/gemini-4-neon",
        name: "Gemini 4 Neon",
        detail: "Google’s quick model.",
      },
      {
        connection: "routerlive",
        id: "google/gemini-3.8-live",
        name: "Gemini 3.8 Live",
        detail: "Your voice and screen go to OpenRouter and Google.",
        live: true,
      },
    ],
  },
  {
    name: "Vercel",
    key: /^vck[_-]/,
    keyPage: "vercel",
    models: [
      {
        connection: "vercel",
        id: "openai/gpt-6.1-terra",
        name: "GPT-6.1 Terra",
        detail: terra,
      },
      {
        connection: "vercel",
        id: "anthropic/claude-haiku-5.5",
        name: "Claude Haiku 5.5",
        detail: "Anthropic’s small, quick model.",
      },
      {
        connection: "vercel",
        id: "google/gemini-4-neon",
        name: "Gemini 4 Neon",
        detail: "Google’s quick model.",
      },
    ],
  },
  {
    name: "DeepSeek",
    keyPage: "deepseek",
    models: [
      {
        connection: "deepseek",
        id: "deepseek-flash",
        name: "DeepSeek Flash",
        detail: terra,
      },
    ],
  },
  {
    name: "TrustedRouter",
    key: /^sk-tr-v1-/,
    keyPage: "trustedrouter",
    models: [
      {
        connection: "trustedrouter",
        id: "anthropic/claude-haiku-5.5",
        name: "Claude Haiku 5.5",
        detail: terra,
      },
    ],
  },
  {
    name: "Puku",
    key: /^(?:pk|puku)[_-]/,
    // It doesn't say what its keys look like, so take any for it.
    anyKey: true,
    keyPage: "pukukey",
    models: [
      {
        connection: "pukukey",
        id: "puku-ai-2.8",
        name: "Puku AI 2.8",
        detail: "Puku’s own model. Sees your screen.",
      },
      {
        connection: "pukukey",
        id: "opus-4.8",
        name: "Claude Opus 4.8",
        detail: "Better at long tasks. Costs more.",
      },
      {
        connection: "pukukey",
        id: "puku-ai-2.7",
        name: "Puku AI 2.7",
        detail: "The earlier version.",
      },
    ],
  },
];
// Services whose whole catalogue can be browsed one level down.
const browsable = [
  "openai",
  "google",
  "openrouter",
  "vercel",
  "deepseek",
  "trustedrouter",
];
const chatModels = [
  {
    id: "gpt-6.1-terra",
    name: "GPT-6.1 Terra",
    detail: "Quick, and sees your screen well.",
  },
  {
    id: "gpt-6.2-sol",
    name: "GPT-6.2 Sol",
    detail: "Better at long tasks. Uses more of your plan.",
  },
  {
    id: "gpt-6.3-astra",
    name: "GPT-6.3 Astra",
    detail: "The most capable. Uses the most of your plan.",
  },
];

// Plans that work through the maker's own program, once the person has installed
// it and signed in there. Claude Code's names always mean its latest models.
const plans = {
  claude: {
    name: "Claude Code",
    ai: "Claude",
    company: "Anthropic",
    signIn: "claude auth login",
    models: [
      {
        id: "sonnet",
        name: "Claude Sonnet",
        detail: "Quick, and sees your screen well.",
      },
      {
        id: "haiku",
        name: "Claude Haiku",
        detail: "Anthropic’s small, quick model.",
      },
      {
        id: "opus",
        name: "Claude Opus",
        detail: "Better at long tasks. Uses more of your plan.",
      },
      {
        id: "fable",
        name: "Claude Fable",
        detail: "The most capable. Uses the most of your plan.",
      },
    ],
  },
  antigravity: {
    name: "Antigravity",
    ai: "Gemini",
    company: "Google",
    signIn: "agy login",
    models: [
      {
        id: "gemini-4-neon-low",
        name: "Gemini Neon",
        detail: "Google’s quick model.",
      },
      {
        id: "gemini-4-carbon-low",
        name: "Gemini Carbon",
        detail: "Better at long tasks. Uses more of your plan.",
      },
    ],
  },
  puku: {
    name: "Puku CLI",
    ai: "Puku",
    company: "Puku",
    signIn: "puku-cli auth login",
    models: [
      {
        id: "puku-ai-2.8",
        name: "Puku AI 2.8",
        detail: "Puku’s own model. Sees your screen.",
      },
      {
        id: "puku-ai-2.7",
        name: "Puku AI 2.7",
        detail: "The earlier version.",
      },
      {
        id: "claude-opus-4-8",
        name: "Claude Opus 4.8",
        detail: "Better at long tasks. Needs a Pro plan or higher.",
      },
    ],
  },
};

// Happens on this computer. A key that two services share needs an answer.
function recognize(value) {
  const key = value.trim();
  const found = services.find((s) => s.key?.test(key));
  if (found) return { service: found.name };
  if (key.startsWith("sk-") && key.length > 8)
    return { ask: ["OpenAI", "DeepSeek"] };
  return { unknown: key.length > 8 };
}
const serviceFor = (connection) =>
  services.find((s) => s.models.some((m) => m.connection === connection));
const own = {
  chatgpt: "ChatGPT",
  claude: plans.claude.name,
  antigravity: plans.antigravity.name,
  puku: plans.puku.name,
  custom: "Your server",
  ollama: "Ollama",
  studio: "MonstarX Studio",
  minicpm: "MiniCPM",
  here: "On-device AI",
};
const serviceName = (connection) =>
  own[connection] || serviceFor(connection)?.name || "ChatGPT";
const known = [
  ...services.flatMap((s) => s.models),
  ...chatModels,
  ...Object.values(plans).flatMap((p) => p.models),
  { id: "qwen3-vl-2b", name: "Qwen3-VL 2B" },
];
// How long a model thinks before it answers, from quick to slow.
const efforts = {
  none: "Off",
  minimal: "Minimal",
  low: "Low",
  medium: "Medium",
  high: "High",
  xhigh: "Extra high",
  max: "Max",
};
const upTo = (last, first = "low") => {
  const names = Object.keys(efforts);
  return names.slice(names.indexOf(first), names.indexOf(last) + 1);
};
// Only the efforts that TB knows, in their usual order.
const inOrder = (list) =>
  Object.keys(efforts).filter((name) => list.includes(name));
// Some services list their models without their efforts. These come from the
// services' own documentation. An unknown model gets the three that all have.
function knownEfforts(connection, id) {
  if (connection === "claude") return upTo("max");
  if (connection === "puku") return ["low", "medium", "high", "max"];
  if (connection === "deepseek") return ["none", "low", "high", "max"];
  if (connection === "openai") {
    const [, version, kind] =
      /^gpt-(\d+(?:\.\d+)?)(?:-([a-z]+))?$/.exec(id ?? "") ?? [];
    if (!version || version < 5.2) return upTo("high");
    const list = upTo(version < 5.6 ? "xhigh" : "max");
    const always = kind === "astra" || (kind === "sol" && version > 6);
    return always ? list : ["none", ...list];
  }
  if (connection === "google")
    return /^gemini-(?:4-neon|4-hydrogen|helium)$/.test(id)
      ? upTo("xhigh")
      : upTo("high");
  return [];
}
// What TB asks for until somebody chooses. Quick answers matter more than long
// thinking for one click at a time. Null leaves it to the service.
function usualEffort(connection, id) {
  if (["openai", "google", "chatgpt", "claude", "puku"].includes(connection))
    return "low";
  if (connection === "deepseek") return "none";
  if (
    connection === "openrouter" &&
    (["google/gemini-3.5-flash", "google/gemini-4-neon"].includes(id) ||
      id?.startsWith("openai/gpt-6"))
  )
    return "low";
  return null;
}
// Antigravity offers each model several times, once for every effort. The effort
// is the end of its name.
function effortOf(id) {
  const [, maker, model, effort] =
    /^(gemini|claude|gpt)-(.+)-(low|medium|high|xhigh)$/.exec(id ?? "") ?? [];
  if (!effort) return null;
  const parts = model.split("-");
  const words = parts.filter((part) => !/^\d+$/.test(part));
  // “claude-opus-5-5” is Claude Opus 5.5. Google leaves the number out.
  const number =
    maker === "claude"
      ? parts.filter((part) => /^\d+$/.test(part)).join(".")
      : "";
  return {
    base: maker + "-" + model,
    effort,
    name:
      maker === "gpt"
        ? spelledOut("gpt-" + model)
        : [maker, ...words, number]
            .filter(Boolean)
            .map((word) => word[0].toUpperCase() + word.slice(1))
            .join(" "),
  };
}
// One entry for each model with the efforts it has, from low to high. The
// suggested ones come first.
function modelFamilies(ids, suggested = []) {
  const families = new Map();
  for (const id of ids) {
    const found = effortOf(id);
    const { base, name, effort } = found ?? { base: id, name: id };
    if (!families.has(base)) families.set(base, { base, name, efforts: [] });
    if (effort) families.get(base).efforts.push(effort);
  }
  const order = Object.keys(efforts);
  const first = suggested.map((id) => effortOf(id)?.base ?? id);
  const place = ({ base }) => first.indexOf(base) + 1 || first.length + 1;
  for (const family of families.values())
    family.efforts.sort((a, b) => order.indexOf(a) - order.indexOf(b));
  return [...families.values()].sort((a, b) => place(a) - place(b));
}
// “gpt-6.2-astra” is GPT-6.2 Astra, and “gemini-3.8-flash” Gemini 3.8 Flash.
function spelledOut(id) {
  if (!/^(?:gpt|gemini)-[a-z0-9.]+(?:-[a-z0-9.]+)*$/.test(id ?? "")) return "";
  const [maker, ...words] = id
    .split("-")
    .map((word) => word[0].toUpperCase() + word.slice(1));
  return maker === "Gpt"
    ? "GPT-" + words.join(" ")
    : [maker, ...words].join(" ");
}
const modelName = (id) =>
  known.find((m) => m.id === id)?.name ||
  effortOf(id)?.name ||
  spelledOut(id) ||
  id ||
  "";
const isLive = (connection) =>
  ["api", "gemini", "routerlive", "minicpm"].includes(connection);
// A live model next to one that keeps speech here, for the same key.
function livePair(connection) {
  const models = serviceFor(connection)?.models || [];
  const live = models.find((m) => m.live);
  const quiet = models.find((m) => !m.live);
  return live && quiet ? { live, quiet } : null;
}
if (typeof module !== "undefined")
  module.exports = {
    services,
    browsable,
    chatModels,
    plans,
    recognize,
    serviceFor,
    serviceName,
    modelName,
    efforts,
    inOrder,
    knownEfforts,
    usualEffort,
    effortOf,
    modelFamilies,
    isLive,
    livePair,
  };
