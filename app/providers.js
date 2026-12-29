const { localModel, studioId } = require("./local-services");
const { normalizeBaseUrl } = require("./gateway-url");
const { efforts, inOrder, isLive, services } = require("./ai");
// “clicks” is from earlier versions. Settings no longer offers it.
const reviewModes = ["matters", "all", "never"];
// Earlier versions also had “clicks”, or saved no answer at all. Both ask only
// when it matters, like a new setup.
const reviewLevel = (config) =>
  reviewModes.includes(config.reviewMode) ? config.reviewMode : "matters";
// 0.8.0 saved “all” for everyone, so it doesn't show what somebody wants. Move
// it once. `asksLess` is false until the bar has said so, and true after that or
// after any choice in Settings, which then stays.
const askLess = (config) =>
  config.reviewMode === "all" && config.asksLess === undefined
    ? { ...config, reviewMode: "matters", asksLess: false }
    : config;
// Opening the bar starts listening, unless someone turned that off. A live
// conversation sends sound and the screen away, so there it waits for a yes.
const listensOnOpen = (config, { voiceHere, direct }) =>
  config.voice !== false && (config.autoListen ?? (voiceHere && !direct));
const names = {
  openai: "OpenAI",
  google: "Google",
  api: "OpenAI",
  vercel: "Vercel AI Gateway",
  deepseek: "DeepSeek",
  custom: "OpenAI-compatible API",
  openrouter: "OpenRouter",
  trustedrouter: "TrustedRouter",
  pukukey: "Puku",
  routerlive: "OpenRouter",
  gemini: "Google",
  // Only turns speech into text.
  groq: "Groq",
};
// Two ways to use one service share its key.
const slots = {
  openai: "secret",
  google: "geminiSecret",
  api: "secret",
  vercel: "gatewaySecret",
  deepseek: "deepseekSecret",
  custom: "customSecret",
  openrouter: "routerSecret",
  trustedrouter: "trustedRouterSecret",
  pukukey: "pukuSecret",
  routerlive: "routerSecret",
  gemini: "geminiSecret",
  groq: "groqSecret",
};
const variables = {
  openai: "OPENAI_API_KEY",
  google: "GEMINI_API_KEY",
  api: "OPENAI_API_KEY",
  vercel: "AI_GATEWAY_API_KEY",
  deepseek: "DEEPSEEK_API_KEY",
  custom: "TB_CUSTOM_API_KEY",
  openrouter: "OPENROUTER_API_KEY",
  trustedrouter: "TRUSTEDROUTER_API_KEY",
  pukukey: "PUKU_API_KEY",
  routerlive: "OPENROUTER_API_KEY",
  gemini: "GEMINI_API_KEY",
  groq: "GROQ_API_KEY",
};
// Read only the provider settings we use. Keep credentials out of the
// environment inherited by helpers, browsers and other apps we start.
function takeProviderEnvironment(env) {
  const settings = Object.create(null);
  const names = new Set(Object.values(variables));
  for (const name of [...names, "TB_CUSTOM_BASE_URL", "TB_MODEL"]) {
    if (env[name] !== undefined) settings[name] = env[name];
  }
  // Windows names are case-insensitive. A spread copy of process.env isn't.
  for (const name of Object.keys(env)) {
    if (names.has(name.toUpperCase()) || /_API_KEY$/i.test(name))
      delete env[name];
  }
  return settings;
}
const liveModels = {
  gemini: ["gemini-4-live", "gemini-3.8-live"],
  routerlive: ["google/gemini-3.8-live"],
};
// Button names make Gemini Live click worse. Where several buttons share a
// name, it often picks the wrong one. MiniCPM can't click at all.
const sharesNames = (id) => id !== "gemini" && id !== "minicpm";
const defaults = {
  openai: "gpt-6.1-terra",
  google: "gemini-4-neon",
  api: "gpt-realtime-2.1",
  vercel: "openai/gpt-6.1-terra",
  deepseek: "deepseek-flash",
  custom: "",
  openrouter: "openai/gpt-6.1-terra",
  trustedrouter: "anthropic/claude-haiku-5.5",
  pukukey: "puku-ai-2.8",
  gemini: liveModels.gemini[0],
  routerlive: liveModels.routerlive[0],
  here: "qwen3-vl-2b",
  ollama: "qwen3-vl:2b-instruct",
  studio: "",
  minicpm: "MiniCPM-o 4.5",
  chatgpt: "",
  claude: "sonnet",
  antigravity: "gemini-4-neon-low",
  puku: "puku-ai-2.8",
};

// Keep existing fallback priority so adding another key does not reroute requests.
function availableKey(config, env = process.env) {
  return [
    "gemini",
    "api",
    "openrouter",
    "vercel",
    "deepseek",
    "trustedrouter",
    "pukukey",
  ].find((id) => env[variables[id]] || config[slots[id]]);
}
// The effort somebody chose for the current model of this connection, if any.
function chosenEffort(config, id) {
  const effort = config.efforts?.[id];
  return typeof effort === "string" && Object.hasOwn(efforts, effort)
    ? effort
    : "";
}
function modelSettings(config, env = process.env) {
  return {
    ...defaults,
    ollama: config.model || defaults.ollama,
    api: env.TB_MODEL || defaults.api,
    ...config.models,
  };
}
// A custom key only applies to its configured root, including any tenant path.
function customEnvRoot(env) {
  if (!env.TB_CUSTOM_API_KEY || !env.TB_CUSTOM_BASE_URL) return "";
  try {
    return normalizeBaseUrl(env.TB_CUSTOM_BASE_URL);
  } catch {
    return "";
  }
}
// A key set on the computer comes before a saved one, unless somebody entered
// theirs while it was set. Two ways to use one service still share that choice.
function activeVariable(id, config, env) {
  if (
    id === "custom" &&
    (!config.customBaseUrl || config.customBaseUrl !== customEnvRoot(env))
  )
    return null;
  const slot = slots[id];
  if (config[slot] && config.enteredKeys?.includes(slot)) return null;
  return env[variables[id]] ? variables[id] : null;
}
// Without the saved key, the one set on the computer counts again.
function forgetKey(config, slot) {
  const { [slot]: _, enteredKeys = [], ...next } = config;
  const rest = enteredKeys.filter((name) => name !== slot);
  return rest.length ? { ...next, enteredKeys: rest } : next;
}
function credentials(config, env = process.env) {
  const result = Object.fromEntries(
    Object.keys(slots).map((id) => [
      id,
      {
        saved: Boolean(config[slots[id]]),
        env: activeVariable(id, config, env),
      },
    ]),
  );
  result.custom.envBaseUrl = customEnvRoot(env);
  return result;
}
// The AIs somebody can go back to without entering anything again, apart from
// the one in use. It names keys and never reads them.
function earlier(config, env, current) {
  const models = modelSettings(config, env);
  const found = [];
  for (const { models: offered } of services) {
    const ways = [...new Set(offered.map((m) => m.connection))];
    const variable = activeVariable(ways[0], config, env);
    if (ways.includes(current) || !(variable || config[slots[ways[0]]]))
      continue;
    // A live conversation sends the voice away, so it only comes back if
    // that's the only way this key was used.
    const used = ways.filter((id) => config.models?.[id]);
    const connection =
      used.length === 1 ? used[0] : (ways.find((id) => !isLive(id)) ?? ways[0]);
    const known = liveModels[connection];
    found.push({
      connection,
      model:
        known && !known.includes(models[connection])
          ? defaults[connection]
          : models[connection],
      variable,
    });
  }
  if (current !== "custom" && config.customBaseUrl && config.models?.custom)
    found.push({
      connection: "custom",
      model: config.models.custom,
      variable: activeVariable("custom", config, env),
      address: config.customBaseUrl,
    });
  return found;
}
function readKey(id, config, storage, env = process.env) {
  if (!Object.hasOwn(slots, id)) return null;
  const variable = activeVariable(id, config, env);
  if (variable) return env[variable];
  const value = config[slots[id]];
  if (!value) return "";
  const secret = storage.decryptString(Buffer.from(value, "base64"));
  if (id !== "custom") return secret;
  // Also check at use time in case the preferences file was edited directly.
  const prefix = config.customBaseUrl + "\n";
  return secret.startsWith(prefix) ? secret.slice(prefix.length) : "";
}

// Saves a key that somebody entered, encrypted by the system.
function keepKey(config, id, key, storage, env = process.env) {
  if (
    !storage.isEncryptionAvailable() ||
    (typeof storage.getSelectedStorageBackend === "function" &&
      storage.getSelectedStorageBackend() === "basic_text")
  )
    throw Error(
      id === "custom"
        ? "Unlock the system key store or set both TB_CUSTOM_BASE_URL and TB_CUSTOM_API_KEY."
        : "Unlock the system key store or set " + variables[id] + ".",
    );
  const slot = slots[id];
  const secret = id === "custom" ? config.customBaseUrl + "\n" + key : key;
  const next = {
    ...config,
    [slot]: storage.encryptString(secret).toString("base64"),
  };
  // Someone who enters a key wants that one, whatever is set already.
  if (activeVariable(id, config, env))
    next.enteredKeys = [...(next.enteredKeys ?? []), slot];
  return next;
}

function validModel(id, model) {
  if (typeof model !== "string") return false;
  if (id === "studio") return studioId(model);
  if (id === "minicpm" || id === "here") return model === defaults[id];
  // A custom ID is sent as a JSON string. Gateways can use names like @org/model+vision.
  if (id === "custom")
    return !!model.trim() && /^[^\p{Cc}]{1,256}$/u.test(model);
  return /^[~a-zA-Z0-9._:/-]{1,160}$/.test(model);
}
function saveConfig(config, prefs, storage, env = process.env) {
  const { provider: id, model, key, remove, effort } = prefs;
  if (effort && !Object.hasOwn(efforts, effort))
    throw Error("Choose an effort from the list.");
  if (!Object.hasOwn(defaults, id)) throw Error("Unknown connection.");
  if (!validModel(id, model)) throw Error("Choose a model first.");
  if (id === "ollama" && !localModel(model))
    throw Error("Use a locally installed model.");
  if (liveModels[id] && !liveModels[id].includes(model))
    throw Error("Select a supported Gemini Live model.");
  // Settings resubmits the previous approval level on every save. A new
  // connection or custom API root must not inherit it silently.
  const customRoot = id === "custom" ? normalizeBaseUrl(prefs.baseUrl) : null;
  const connectionChanged =
    !!config.provider &&
    (id !== config.provider ||
      (id === "custom" && customRoot !== config.customBaseUrl));
  let next = {
    ...config,
    provider: id,
    models: { ...config.models, [id]: model },
    slow: !!prefs.slow,
    reviewMode: reviewModes.includes(prefs.reviewMode)
      ? prefs.reviewMode
      : reviewLevel(config),
    shareControls: sharesNames(id) && prefs.shareControls === true,
    localVoice:
      id === "chatgpt" && typeof prefs.localVoice === "boolean"
        ? prefs.localVoice
        : !!config.localVoice,
    speed:
      id === "chatgpt"
        ? ["priority", "ultrafast"].includes(prefs.speed)
          ? prefs.speed
          : ""
        : config.speed,
    preferences: prefs.preferences.slice(0, 3000),
    onboarded: true,
    autoListen:
      typeof prefs.autoListen === "boolean"
        ? prefs.autoListen
        : config.autoListen,
  };
  // An effort belongs to the model it was chosen for.
  if (effort || model !== config.models?.[id]) {
    const { [id]: _, ...others } = config.efforts ?? {};
    next.efforts = effort ? { ...others, [id]: effort } : others;
    if (!Object.keys(next.efforts).length) delete next.efforts;
  }
  if (connectionChanged && next.reviewMode === "never")
    next.reviewMode = "matters";
  if (id === "custom") {
    next.customBaseUrl = customRoot;
    if (config.customBaseUrl !== next.customBaseUrl) {
      next = forgetKey(next, slots.custom);
      if (config.customBaseUrl) next.shareControls = false;
      if (config.customBaseUrl) next.autoListen = false;
    }
  }
  if (slots[id]) {
    const slot = slots[id];
    if (remove) next = forgetKey(next, slot);
    if (key) {
      if (
        id !== "trustedrouter" &&
        id !== "custom" &&
        key.startsWith("sk-tr-v1-")
      )
        throw Error("Choose TrustedRouter for this key.");
      if (id !== "vercel" && id !== "custom" && /^vck[_-]/.test(key))
        throw Error("Choose Vercel AI Gateway for this key.");
      if (id === "vercel" && /^(sk-|AIza|AQ\.|vcp_)/.test(key))
        throw Error("Use a Vercel AI Gateway API key.");
      if (
        ["openai", "api", "deepseek", "trustedrouter"].includes(id) &&
        key.startsWith("sk-or-")
      )
        throw Error("Choose OpenRouter for this key.");
      if (
        ["deepseek", "trustedrouter"].includes(id) &&
        key.startsWith("sk-proj-")
      )
        throw Error("Choose OpenAI for this key.");
      if (slot === "routerSecret" && !key.startsWith("sk-or-"))
        throw Error("Use an OpenRouter key beginning with sk-or-.");
      if (["gemini", "google"].includes(id) && key.startsWith("sk-"))
        throw Error("Use a Gemini API key from Google AI Studio.");
      if (
        ["openai", "api", "deepseek", "trustedrouter"].includes(id) &&
        /^(AIza|AQ\.)/.test(key)
      )
        throw Error("Choose Google for this key.");
      next = keepKey(next, id, key, storage, env);
    }
    if (id !== "custom" && !env[variables[id]] && !next[slot] && !remove)
      throw Error("Enter your " + names[id] + " API key.");
    if (remove && !key) next.autoListen = false;
  }
  return next;
}
// The efforts that a service's own list gives a model. Services write this in
// three ways. An empty answer means that there's nothing to choose.
function listedEfforts(m) {
  const { reasoning } = m;
  if (Array.isArray(m.supportedReasoningEfforts))
    return inOrder(
      m.supportedReasoningEfforts.map((e) => e?.reasoningEffort ?? e),
    );
  if (Array.isArray(reasoning?.supported_efforts))
    return inOrder(reasoning.supported_efforts);
  // Null says that every effort works.
  if (reasoning?.supported_efforts === null)
    return ["low", "medium", "high", "xhigh", "max"];
  const option =
    Array.isArray(m.reasoning_options) &&
    m.reasoning_options.find(
      (o) => o?.type === "effort" && Array.isArray(o.values),
    );
  return option ? inOrder(option.values) : [];
}
// What the service does if TB doesn't ask for an effort.
function listedDefault({ reasoning: r }) {
  if (!r) return null;
  if (r.mandatory !== true && r.default_enabled !== true)
    return hasCapability(r.supported_efforts, "none") ? "none" : null;
  return Object.hasOwn(efforts, r.default_effort ?? "")
    ? r.default_effort
    : null;
}
const withEfforts = (m) => {
  const list = listedEfforts(m);
  const usual = listedDefault(m);
  return list.length > 1
    ? { efforts: list, ...(usual && { effort: usual }) }
    : {};
};
function codexModels(data) {
  if (!Array.isArray(data)) return [];
  return data
    .filter(
      (m) =>
        validModel("chatgpt", m?.model) &&
        hasCapability(m.inputModalities, "image") &&
        !m.hidden,
    )
    .map((m) => ({
      id: m.model,
      ...(typeof m.displayName === "string" && { name: m.displayName }),
      ...withEfforts(m),
      audio: m.inputModalities.includes("audio"),
      preferred: m.isDefault === true,
      tiers: (Array.isArray(m.serviceTiers) ? m.serviceTiers : [])
        .filter((t) => ["priority", "ultrafast"].includes(t?.id))
        .map((t) => ({
          id: t.id,
          name: typeof t.name === "string" ? t.name : t.id,
        })),
    }))
    .sort(
      (a, b) =>
        Number(b.audio) - Number(a.audio) ||
        Number(b.preferred) - Number(a.preferred),
    );
}
// One malformed catalog entry should not hide the other models. Strings also
// have includes(), but only an array can declare individual capabilities.
function hasCapability(list, name) {
  return Array.isArray(list) && list.includes(name);
}
function routerModels(data) {
  return data
    .filter(
      (m) =>
        validModel("openrouter", m?.id) &&
        hasCapability(m.architecture?.input_modalities, "image") &&
        hasCapability(m.supported_parameters, "tools") &&
        !m.id.endsWith(":batch"),
    )
    .map((m) => ({
      id: m.id,
      audio: m.architecture.input_modalities.includes("audio"),
      ...withEfforts(m),
    }))
    .sort(
      (a, b) => Number(b.audio) - Number(a.audio) || a.id.localeCompare(b.id),
    );
}
module.exports = {
  takeProviderEnvironment,
  availableKey,
  modelSettings,
  credentials,
  earlier,
  readKey,
  saveConfig,
  forgetKey,
  keepKey,
  validModel,
  hasCapability,
  codexModels,
  chosenEffort,
  withEfforts,
  routerModels,
  liveModels,
  sharesNames,
  defaults,
  slots,
  reviewModes,
  reviewLevel,
  askLess,
  listensOnOpen,
};
