// Editable local app aliases resolved strictly inside command slots,
// plus honest script/language support detection for mixed Bangla-English
// and unsupported languages. Zero external dependencies.

const fs = require("node:fs");
const { saveFile } = require("./save-file");

const maxAliases = 200;
const maxLength = 64;
const forbiddenKeys = new Set(["__proto__", "constructor", "prototype"]);
const systemPlaces = new Set(["settings", "calculator", "notepad", "files"]);

// Built-in ASR mishearings and Bangla script names, used ONLY inside
// recognized app-command slots (never in dictation or ordinary prose).
const defaultAppAliases = Object.freeze({
  "anti gravity": "Antigravity",
  "anti-gravity": "Antigravity",
  antigrav: "Antigravity",
  "vs code": "Visual Studio Code",
  "v s code": "Visual Studio Code",
  "visual studio": "Visual Studio Code",
  age: "Edge",
  "ms edge": "Edge",
  "edge browser": "Edge",
  grave: "Brave",
  breve: "Brave",
  "brave browser": "Brave",
  comb: "Chrome",
  crome: "Chrome",
  "google comb": "Chrome",
  "note pad": "Notepad",
  "not pad": "Notepad",
  calc: "Calculator",
  "cal culator": "Calculator",
  "chat gpt": "ChatGPT",
  "chat g p t": "ChatGPT",
  cloud: "Claude",
  clod: "Claude",
  claud: "Claude",
  "what's app": "WhatsApp",
  "whats app": "WhatsApp",
  "telly gram": "Telegram",
  ক্রোম: "Chrome",
  এজ: "Edge",
  ব্রেভ: "Brave",
  নোটপ্যাড: "Notepad",
  ক্যালকুলেটর: "Calculator",
  সেটিংস: "Settings",
  অ্যান্টিগ্রাভিটি: "Antigravity",
});

const scripts = [
  ["bengali", /[\u0980-\u09FF]/],
  ["devanagari", /[\u0900-\u097F]/],
  ["arabic", /[\u0600-\u06FF]/],
  ["japanese", /[\u3040-\u30FF]/],
  ["hangul", /[\uAC00-\uD7AF]/],
  ["cjk", /[\u4E00-\u9FFF]/],
  ["cyrillic", /[\u0400-\u04FF]/],
  ["latin", /[A-Za-z]/],
];

const dictationPrefix =
  /^(?:type|label|search(?:\s+google|\s+the\s+web)?\s+for|search\s+google)\b/i;
const wrappedQuote =
  /^(?:["\u201c\u201d][\s\S]+["\u201c\u201d]|['\u2018][\s\S]+['\u2019])$/;

const englishCommand =
  /^(open(?:\s+up)?|launch|start|close|quit|focus|bring\s+up|minimize|maximize|(?:switch|go)(?:\s+back|\s+over)?\s+to)\s+(?:(?:the|my)\s+)?(.+?)(?:\s+app)?$/i;
const banglishOpen = /^(.+?)\s+(?:kholo|khulun|open\s+koro)$/i;
const banglishClose = /^(.+?)\s+(?:bondho\s+koro|close\s+koro)$/i;
const banglaOpenSuffix = /^(.+?)\s+(?:খোলো|খুলুন|ওপেন\s+করো)$/;
const banglaCloseSuffix = /^(.+?)\s+(?:বন্ধ\s+করো|ক্লোজ\s+করো)$/;
const banglaOpenPrefix = /^(?:ওপেন|খোলো)\s+(.+)$/;
const banglishScrollDown = /^(?:niche\s+scroll\s+koro|নিচে\s+স্ক্রল\s+করো)$/i;
const banglishScrollUp = /^(?:upore\s+scroll\s+koro|উপরে\s+স্ক্রল\s+করো)$/i;

const cleanKey = (value) =>
  String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");

function normalizeAliasMap(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    throw Error("Alias map must be a plain object.");
  const entries = Object.entries(raw);
  if (entries.length > maxAliases)
    throw Error(`Alias map cannot exceed ${maxAliases} entries.`);
  const out = {};
  for (const [rawKey, rawValue] of entries) {
    if (forbiddenKeys.has(rawKey))
      throw Error(`Disallowed alias key: ${rawKey}`);
    const key = cleanKey(rawKey);
    if (typeof rawValue !== "string")
      throw Error(`Alias target for "${rawKey}" must be a string.`);
    const value = rawValue.trim().replace(/\s+/g, " ");
    if (!key || !value)
      throw Error("Alias keys and targets must be non-empty.");
    if (key.length > maxLength || value.length > maxLength)
      throw Error(`Alias entries cannot exceed ${maxLength} characters.`);
    if (forbiddenKeys.has(key)) throw Error(`Disallowed alias key: ${key}`);
    out[key] = value;
  }
  return out;
}

function loadAppAliases(file) {
  try {
    if (!file || !fs.existsSync(file)) return {};
    const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
    return normalizeAliasMap(parsed);
  } catch {
    return {};
  }
}

function saveAppAliases(file, map) {
  const normalized = normalizeAliasMap(map);
  saveFile(file, JSON.stringify(normalized, null, 2));
  return normalized;
}

function isDictationCommand(text) {
  const trimmed = String(text ?? "").trim();
  if (!trimmed) return false;
  return dictationPrefix.test(trimmed) || wrappedQuote.test(trimmed);
}

function detectLanguageSupport(
  text,
  { modelLanguages = ["en"], allowMixedCommand = false } = {},
) {
  const sample = String(text ?? "").trim();
  const found = scripts
    .filter(([, re]) => re.test(sample))
    .map(([name]) => name);
  const nonLatin = found.find((name) => name !== "latin") ?? null;
  const mixed = Boolean(nonLatin && found.includes("latin"));
  const langs = new Set(
    (Array.isArray(modelLanguages) ? modelLanguages : ["en"]).map(
      (code) => String(code).toLowerCase().split(/[-_]/)[0],
    ),
  );

  if (!nonLatin) {
    return {
      supported: true,
      script: "latin",
      mixed: false,
      reason: "supported",
      message: "",
    };
  }

  if (nonLatin === "bengali") {
    if (langs.has("bn") || allowMixedCommand) {
      return {
        supported: true,
        script: "bengali",
        mixed,
        reason: langs.has("bn") ? "supported" : "mixed-command-slot",
        message: "",
      };
    }
    return {
      supported: false,
      script: "bengali",
      mixed,
      reason: "model-language-unsupported",
      message:
        "This recognition model does not support general Bangla speech. Use a Bangla-capable model or a supported app-open phrase.",
    };
  }

  return {
    supported: false,
    script: nonLatin,
    mixed,
    reason: "unsupported-language",
    message: `Script "${nonLatin}" is not supported by the current local command resolver.`,
  };
}

function parseAppCommandSlot(text) {
  const trimmed = String(text ?? "")
    .trim()
    .replace(/[.!?。।]+$/u, "")
    .trim();
  if (!trimmed) return null;

  if (banglishScrollDown.test(trimmed))
    return {
      verb: "scroll",
      target: "down",
      fixed: "scroll down",
      mixed: true,
    };
  if (banglishScrollUp.test(trimmed))
    return { verb: "scroll", target: "up", fixed: "scroll up", mixed: true };

  const en = englishCommand.exec(trimmed);
  if (en) {
    const rawVerb = en[1].toLowerCase().replace(/\s+/g, " ");
    const verb = /^open|^launch|^start|^bring|^focus|^switch|^go/.test(rawVerb)
      ? rawVerb.startsWith("close") || rawVerb.startsWith("quit")
        ? "close"
        : rawVerb
      : rawVerb;
    return { verb, target: en[2].trim(), mixed: false };
  }

  for (const [re, verb] of [
    [banglishOpen, "open"],
    [banglishClose, "close"],
    [banglaOpenSuffix, "open"],
    [banglaCloseSuffix, "close"],
    [banglaOpenPrefix, "open"],
  ]) {
    const m = re.exec(trimmed);
    if (m) return { verb, target: m[1].trim(), mixed: true };
  }
  return null;
}

function allowedTarget(candidate, installedApps) {
  if (!Array.isArray(installedApps)) return true;
  const lower = cleanKey(candidate);
  if (systemPlaces.has(lower)) return true;
  return installedApps.some((app) => cleanKey(app) === lower);
}

const canonicalNames = new Map(
  Object.values(defaultAppAliases).map((name) => [name.toLowerCase(), name]),
);

function resolveTargetAlias(
  rawTarget,
  { customAliases = {}, installedApps, includeDefaults = true } = {},
) {
  const trimmed = String(rawTarget ?? "").trim();
  const key = cleanKey(trimmed);
  const table = {
    ...(includeDefaults ? defaultAppAliases : {}),
    ...normalizeAliasMap(customAliases),
  };
  if (Object.hasOwn(table, key)) {
    const mapped = table[key];
    if (allowedTarget(mapped, installedApps))
      return { target: mapped, aliasMatched: true };
  }
  if (
    includeDefaults &&
    canonicalNames.has(key) &&
    allowedTarget(canonicalNames.get(key), installedApps)
  ) {
    return { target: canonicalNames.get(key), aliasMatched: false };
  }
  return { target: trimmed, aliasMatched: false };
}

function resolveCommandAliases(
  text,
  {
    customAliases = {},
    installedApps,
    includeDefaults = true,
    modelLanguages = ["en"],
  } = {},
) {
  const original = String(text ?? "");
  const trimmed = original.trim();
  if (!trimmed) {
    return {
      text: original,
      rewritten: false,
      literal: false,
      verb: null,
      target: null,
      aliasMatched: false,
      language: detectLanguageSupport(original, { modelLanguages }),
    };
  }

  if (isDictationCommand(trimmed)) {
    return {
      text: original,
      rewritten: false,
      literal: true,
      verb: null,
      target: null,
      aliasMatched: false,
      language: detectLanguageSupport(original, { modelLanguages }),
    };
  }

  const slot = parseAppCommandSlot(trimmed);
  if (!slot) {
    return {
      text: original,
      rewritten: false,
      literal: false,
      verb: null,
      target: null,
      aliasMatched: false,
      language: detectLanguageSupport(original, { modelLanguages }),
    };
  }

  if (slot.fixed) {
    return {
      text: slot.fixed,
      rewritten: slot.fixed.toLowerCase() !== trimmed.toLowerCase(),
      literal: false,
      verb: slot.verb,
      target: slot.target,
      aliasMatched: false,
      language: detectLanguageSupport(original, {
        modelLanguages,
        allowMixedCommand: slot.mixed,
      }),
    };
  }

  const resolved = resolveTargetAlias(slot.target, {
    customAliases,
    installedApps,
    includeDefaults,
  });
  const rewritten =
    resolved.aliasMatched || slot.mixed || resolved.target !== slot.target;
  const outputText = rewritten ? `${slot.verb} ${resolved.target}` : original;

  return {
    text: outputText,
    rewritten: outputText !== original,
    literal: false,
    verb: slot.verb,
    target: resolved.target,
    aliasMatched: resolved.aliasMatched,
    language: detectLanguageSupport(original, {
      modelLanguages,
      allowMixedCommand: slot.mixed,
    }),
  };
}

module.exports = {
  defaultAppAliases,
  normalizeAliasMap,
  loadAppAliases,
  saveAppAliases,
  isDictationCommand,
  detectLanguageSupport,
  parseAppCommandSlot,
  resolveTargetAlias,
  resolveCommandAliases,
};
