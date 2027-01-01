// Settings, one page at a time inside the bar. Changes apply at once. If one
// can't be saved, the control goes back and the page says why.
let page = "";
const followsWindow = () =>
  prefs.screens?.some((s) => s.id === "auto" && s.selected);
const here = () =>
  tr(
    prefs.platform === "darwin"
      ? "this Mac"
      : prefs.platform === "win32"
        ? "this PC"
        : "this computer",
  );
const set = async (name, value) =>
  applyPrefs(await sky.invoke("set", name, value));
// Run something from a page and show its problem there, not over it.
const attempt = (fn) => async (value) => {
  $("settings").querySelector(".problem")?.remove();
  try {
    await fn(value);
  } catch (error) {
    const text = tr(reason(error));
    $("settings").append(h("p.problem", { role: "alert" }, text));
    throw error;
  }
};
const quietly = (fn) => (value) => attempt(fn)(value).catch(() => {});
const askNames = {
  matters: "Moving, sending, buying, deleting",
  all: "Every click and keystroke",
  never: "Never asks",
};
function accessRows() {
  const { input, screen, mic } = prefs.permissions;
  const fix = (action) => () =>
    prefs.platform === "darwin" && action !== "mic"
      ? sky.invoke("openSetup", "access").catch(fail)
      : sky.invoke("permissions", action).then(watchAccess, fail);
  const rows = [];
  const add = (title, detail, state, action) => {
    const off = ["allow", "settings", "help", "restricted"].includes(state);
    rows.push({
      off,
      node: off
        ? h(
            "button.ln",
            { onclick: fix(action), disabled: state === "restricted" },
            h("span.st.no"),
            words(
              title,
              state === "restricted"
                ? tr("Turned off by whoever manages this computer")
                : detail,
            ),
            h(
              "span.r",
              null,
              h(
                "span.btn.sec.sm",
                null,
                tr(state === "help" ? "Help" : "Turn on"),
              ),
            ),
          )
        : row(title, detail, tr("On"), "ok"),
    });
  };
  if (prefs.voice) add(tr("Microphone"), tr("To hear you"), mic, "mic");
  if (prefs.platform === "win32") return rows;
  const action = prefs.platform === "linux" ? "help" : "input";
  add(
    tr("Click and type"),
    tr("Only when you ask for something"),
    input,
    action,
  );
  add(
    tr("See your screen"),
    tr("To find the right button"),
    screen,
    prefs.platform === "linux" ? "help" : "screen",
  );
  return rows;
}
// Access changes in System Settings. Notice when people come back.
async function watchAccess() {
  applyPrefs(await sky.invoke("settings"));
}
window.addEventListener("focus", () => {
  if (page === "access" || page === "main") watchAccess().catch(() => {});
});

function aiLine() {
  if (!prefs.configured) return tr("Not set up yet");
  const name = modelName(prefs.model);
  const effort =
    effortOf(prefs.model)?.effort ||
    (isLive(prefs.provider)
      ? ""
      : prefs.effort || usualEffort(prefs.provider, prefs.model));
  return [tr(serviceName(prefs.provider)), name, effort && tr(efforts[effort])]
    .filter(Boolean)
    .join(", ");
}
function aiStatus() {
  const id = prefs.provider;
  if (id === "chatgpt" || plans[id]) return tr("Signed in");
  if (["here", "ollama", "studio", "minicpm"].includes(id))
    return tr("On {computer}", { computer: here() });
  const saved = prefs.credentials[id];
  if (id === "custom") return prefs.customBaseUrl;
  return saved?.env
    ? tr("Key from {variable}", { variable: saved.env })
    : tr("Key saved on {computer}", { computer: here() });
}
// Where the sound goes. Only ChatGPT works both ways without a live
// conversation, so only there it's a choice.
function hearing() {
  const computer = { computer: here() };
  const service = prefs.hears === "here" && onlineVoice();
  const online =
    service &&
    tip(
      tr(
        "What you say goes to {service}, which turns it into text. This can cost money. Your answers to TB’s questions stay on {computer}.",
        { ...computer, service },
      ),
    );
  if (online && prefs.provider !== "chatgpt") return online;
  if (prefs.provider !== "chatgpt")
    return tip(
      prefs.hears === "ai"
        ? tr("{service} hears you directly while you talk.", {
            service: tr(serviceName(prefs.provider)),
          })
        : tr(
            "Speech is turned into text on {computer}. The sound is never saved or sent.",
            computer,
          ),
    );
  return [
    prefs.voice &&
      toggles(
        service
          ? tr("Turn speech into text first")
          : tr("Turn speech into text on {computer}", computer),
        tr(
          prefs.hears === "here"
            ? service
              ? "With the voice model you chose below. ChatGPT gets the text."
              : "The sound is never saved or sent"
            : "Off. ChatGPT hears you directly.",
        ),
        prefs.hears === "here",
        attempt((on) => set("localVoice", on)),
      ),
    online,
  ];
}
// Which model turns speech into text, where TB brings more than one.
let voiceAsked = "",
  voiceTimer;
const amount = (bytes) =>
  bytes < 5e8
    ? tr("{size} MB", { size: Math.max(1, Math.round(bytes / 1e6)) })
    : tr("{size} GB", { size: (bytes / 1e9).toFixed(1) });
const voiceTrouble = {
  space: "There isn’t enough free space.",
  certificate:
    "TB couldn’t verify the server’s certificate. Check this computer’s clock, or ask whoever runs your network.",
  stopped:
    "The download stopped. What’s here is kept. Check your internet connection, then carry on.",
};
voiceTrouble.failed = voiceTrouble.changed = voiceTrouble.stopped;
const voiceAct = (action, id) =>
  quietly(async () => {
    voiceAsked = "";
    const voices = await sky.invoke("voiceModel", action, id);
    applyPrefs({ ...prefs, voices });
  });
const downloading = ({ state }) => state === "getting" || state === "checking";
// Action control shown beside one on-device model row.
function voiceRowAction(id, name, model) {
  if (downloading(model))
    return [btn("sec sm", tr("Cancel"), voiceAct("cancel", id))];
  if (model.here) {
    if (!model.removable) return [];
    return [
      h(
        "button.link",
        {
          onclick() {
            if (voiceAsked === id) return voiceAct("remove", id)();
            voiceAsked = id;
            applyPrefs(prefs);
          },
        },
        voiceAsked === id
          ? tr("Delete {size}?", { size: amount(model.done) })
          : tr("Delete"),
      ),
    ];
  }
  if (!model.room) return [];
  return [
    btn(
      "sec sm",
      tr(model.done ? "Resume ({size})" : "Download ({size})", {
        size: amount(model.total),
      }),
      voiceAct("download", id),
    ),
  ];
}
// Progress or warning shown directly beneath the model it belongs to.
function voiceRowNote(name, model) {
  if (downloading(model))
    return [
      h(
        ".prog",
        null,
        h("i", { style: `width: ${(100 * model.done) / model.total}%` }),
      ),
      tip(
        model.state === "checking"
          ? tr("Checking")
          : tr("{done} of {total}", {
              done: amount(model.done),
              total: amount(model.total),
            }),
      ),
    ];
  if (model.here) return [];
  const trouble = voiceTrouble[model.state];
  return [
    trouble && tip(tr(trouble), "warn"),
    !model.room &&
      tip(
        tr("Downloading {name} needs {size} GB free.", {
          name,
          size: model.needs,
        }),
        "warn",
      ),
  ];
}
// Models at a service need the person's own key. The field stays the same one
// while the page is drawn again, so nothing typed in it gets lost.
const onlineVoices = {
  groq: { name: "Groq", model: "Whisper Large" },
  openai: { name: "OpenAI", model: "GPT-Transcribe" },
};
let voiceKey = null;
function askForVoiceKey(id) {
  const { name } = onlineVoices[id];
  const field = h("input.field", {
    type: "password",
    "aria-label": tr("{service} API key", { service: name }),
    placeholder: tr("{service} API key", { service: name }),
    autocomplete: "off",
    spellcheck: "false",
  });
  const save = quietly(async () => {
    const voices = await sky.invoke("voiceModel", "key", id, field.value);
    field.value = "";
    voiceKey = null;
    applyPrefs({ ...(await sky.invoke("settings")), voices });
  });
  field.onkeydown = (event) => {
    if (event.key === "Enter") save();
  };
  voiceKey = { id, field, save };
}
function voiceKeyForm() {
  if (!voiceKey) return [];
  const { id, field, save } = voiceKey;
  const { name } = onlineVoices[id];
  return [
    field,
    two(
      btn("sec", tr("Cancel"), () => {
        voiceKey = null;
        applyPrefs(prefs);
      }),
      btn("sec", tr("Use {service}", { service: name }), save),
    ),
    h(
      ".links",
      null,
      h(
        "button.link",
        { onclick: quietly(() => sky.invoke("getKey", id)) },
        tr("No key yet? Get one from {service}", { service: name }),
      ),
    ),
  ];
}
const onlineVoice = () => onlineVoices[prefs.voices?.chosen]?.name;
function voiceRow({
  value,
  title,
  detail,
  selected,
  disabled,
  onclick,
  actions = [],
  notes = [],
}) {
  const radio = h(
    "button.md",
    { role: "radio", "aria-checked": String(selected), disabled, onclick },
    h("i"),
    h("span", null, title, detail && h("small", null, detail)),
  );
  return h(
    ".voice-row",
    null,
    h(
      ".voice-main",
      null,
      radio,
      actions.length ? h(".voice-act", null, ...actions) : null,
    ),
    ...notes.filter(Boolean),
  );
}
function voiceModels() {
  clearTimeout(voiceTimer);
  const { voices } = prefs;
  if (!voices || prefs.hears === "ai") return [];
  const { whisper, tinyasr, parakeet, small, cloud } = voices;
  const chosen = voices.chosen === "whisper" ? "" : voices.chosen;
  const problem = cloud[voices.chosen]?.problem;
  if ([whisper, tinyasr, parakeet, small].filter(Boolean).some(downloading))
    voiceTimer = setTimeout(async () => {
      const next = await sky.invoke("settings").catch(() => null);
      if (next && page === "voice") applyPrefs(next);
    }, 500);
  const localItem = (id, name, value, title, readyDetail, model) => {
    const busy = downloading(model);
    const canDownload = !model.here && !busy && model.room;
    return voiceRow({
      value,
      title,
      detail: tr(
        model.here
          ? readyDetail
          : busy
            ? model.state === "checking"
              ? "Checking download…"
              : "Downloading…"
            : canDownload
              ? "{detail} Click to download."
              : readyDetail,
        { detail: tr(readyDetail) },
      ),
      selected: chosen === value,
      disabled: !model.here && !canDownload,
      onclick: attempt(async () => {
        voiceKey = null;
        if (model.here) return set("voiceModel", value);
        if (canDownload) return voiceAct("download", id)();
      }),
      actions: voiceRowAction(id, name, model),
      notes: voiceRowNote(name, model),
    });
  };
  const openCloud = (id) =>
    attempt(async () => {
      voiceKey = null;
      if (cloud[id].ready) return set("voiceModel", id);
      askForVoiceKey(id);
      applyPrefs(prefs);
      voiceKey.field.focus();
    });
  const rows = [
    localItem("whisper", "Whisper", "", "Whisper", "Comes with TB", whisper),
    ...(tinyasr
      ? [
          localItem(
            "tinyasr",
            "TinyASR",
            "tinyasr",
            tr("TinyASR by Telegram"),
            "Tiny and fast (~36 MB). Runs on your CPU.",
            tinyasr,
          ),
        ]
      : []),
    localItem(
      "parakeet",
      "Parakeet",
      "parakeet",
      tr("Parakeet by NVIDIA"),
      "More accurate. The voice model of FreeVoice.",
      parakeet,
    ),
    localItem(
      "small",
      "Whisper Small",
      "small",
      "Whisper Small",
      "Almost as accurate, but slower",
      small,
    ),
    ...Object.entries(onlineVoices).map(([id, { name, model }]) =>
      voiceRow({
        value: id,
        title: tr("{service}, online", { service: name }),
        detail: tr(
          cloud[id].ready
            ? "{model}. Sends your voice to {service}."
            : "{model}. Sends your voice to {service}. Needs your API key.",
          { model, service: name },
        ),
        selected: chosen === id,
        onclick: openCloud(id),
        actions: prefs.credentials[id]?.saved
          ? [
              h(
                "button.link",
                { onclick: voiceAct("forget", id) },
                tr("Remove key"),
              ),
            ]
          : [btn("sec sm", tr("Add key"), openCloud(id))],
      }),
    ),
  ];
  const group = h(
    ".mds",
    { role: "radiogroup", "aria-label": tr("Voice model") },
    ...rows,
  );
  const radios = [...group.querySelectorAll('[role="radio"]')];
  group.onkeydown = (event) => {
    const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[
      event.key
    ];
    if (!step) return;
    const enabled = radios.filter((node) => !node.disabled);
    const at = enabled.indexOf(document.activeElement);
    if (at < 0) return;
    event.preventDefault();
    enabled[(at + step + enabled.length) % enabled.length].click();
  };
  return [
    h("p.lab", null, tr("Voice model")),
    group,
    ...voiceKeyForm(),
    problem &&
      tip(
        tr("{problem} A model on {computer} takes over for now.", {
          problem: tr(problem),
          computer: here(),
        }),
        "warn",
      ),
    parakeet.shared &&
      tip(
        tr(
          "Parakeet comes from your copy of FreeVoice. It takes no extra space.",
        ),
      ),
    h(
      ".links",
      null,
      h(
        "button.link",
        {
          onclick: quietly(() =>
            sky.invoke("openLink", "https://github.com/dkaraush/tinyasr"),
          ),
        },
        tr("About TinyASR"),
      ),
      h(
        "button.link",
        {
          onclick: quietly(() =>
            sky.invoke("openLink", "https://github.com/asifff113/freevoice"),
          ),
        },
        tr("About FreeVoice"),
      ),
    ),
  ];
}
// The service says itself which models and efforts there are. Asking can take a
// few seconds, so the page shows the usual ones until then. The answer belongs
// to one connection and, for a server, to one address.
const listsModels = () =>
  browsable.includes(prefs.provider) ||
  ["chatgpt", "antigravity", "custom", "ollama"].includes(prefs.provider);
let modelOffer = null;
function askForModels() {
  const from = prefs.provider + " " + prefs.customBaseUrl;
  if (modelOffer?.from === from) return modelOffer.asked;
  const offer = (modelOffer = { from, models: null });
  offer.asked = sky.invoke("models", true).then(
    (models) => (offer.models = models),
    (error) => {
      // Ask again next time.
      if (modelOffer === offer) modelOffer = null;
      throw error;
    },
  );
  return offer.asked;
}
function offeredModels() {
  if (!listsModels() || !prefs.configured) return null;
  const from = prefs.provider + " " + prefs.customBaseUrl;
  if (modelOffer?.from !== from)
    askForModels().then(
      () => page === "ai" && applyPrefs(prefs),
      () => {},
    );
  return modelOffer?.from === from ? modelOffer.models : null;
}
// The efforts of a model. The service's own list comes first.
const effortsFor = (id) =>
  modelOffer?.models?.find((m) => m.id === id)?.efforts ??
  knownEfforts(prefs.provider, id);
// Keep the effort when the model changes, if the new one has it too.
const keptEffort = (id) =>
  effortsFor(id).includes(prefs.effort) ? prefs.effort : "";
// The page lists everything if that's little enough to read at a glance.
const atAGlance = 10;
// Its list takes a few seconds. Until then, these are the suggested models and
// the one in use, with the efforts that all of its models have.
function antigravityChoices(ids) {
  const { models } = plans.antigravity;
  const now = effortOf(prefs.model);
  const suggested = models.map((m) => m.id);
  return modelFamilies(
    ids ?? [...new Set([...suggested, prefs.model])],
    suggested,
  ).map(({ base, name, efforts: listed }) => {
    const has =
      ids || !listed.length
        ? listed
        : inOrder(["low", "medium", "high", ...listed]);
    const effort = has.includes(now?.effort) ? now.effort : has[0];
    return {
      connection: "antigravity",
      id: effort ? base + "-" + effort : base,
      name,
      detail: models.find((m) => effortOf(m.id).base === base)?.detail ?? "",
      efforts: has,
    };
  });
}
function effortRow(has, current, change) {
  return [
    h(".lab", null, tr("Effort")),
    h(
      ".wide",
      null,
      segments(
        tr("Effort"),
        has.map((effort) => [effort, tr(efforts[effort])]),
        current,
        attempt(change),
      ),
    ),
    tip(
      tr(
        current
          ? "Higher thinks longer before each step, so it’s slower."
          : "The service decides until you choose one. Higher is slower.",
      ),
    ),
  ];
}
const connect = async (connection, model, effort) => {
  const saved = await sky.invoke("connect", { connection, model, effort });
  if (saved) applyPrefs(saved);
  return saved;
};

// Identify the destination even when a model or permission changes the rows.
const section = (name, title, detail, props) =>
  opens(title, detail, () => go(name), { ...props, "data-page": name });

let checkResults = [],
  checking = false,
  checkError = false,
  navigation = 0;
function checkButton(label) {
  const button = btn("sec", tr(checking ? "Testing…" : label), async () => {
    if (checking) return;
    const visit = navigation;
    let shown = false;
    checkError = false;
    checking = button.disabled = true;
    button.textContent = tr("Testing…");
    try {
      const result = await sky.invoke("testAccess");
      if (visit !== navigation) return;
      checkResults = result;
      checking = false;
      go("checks");
      shown = true;
    } catch {
      if (visit === navigation) checkError = true;
    } finally {
      checking = false;
      if (!shown && ["access", "checks"].includes(page)) applyPrefs(prefs);
    }
  });
  button.disabled = checking;
  return button;
}
const pages = {
  main() {
    const off = accessRows().some((r) => r.off);
    const places =
      prefs.platform === "darwin" ? ["Menu bar", "Dock"] : ["Tray", "Taskbar"];
    return [
      section("ai", tr("Your AI"), aiLine()),
      section(
        "voice",
        tr("Voice"),
        !prefs.voice
          ? tr("Off")
          : prefs.hears === "ai"
            ? tr("Heard by {service}", {
                service: tr(serviceName(prefs.provider)),
              })
            : tr("Turned into text on {computer}", { computer: here() }),
      ),
      section("ask", tr("Ask before"), tr(askNames[prefs.reviewMode])),
      section(
        "access",
        tr("Access"),
        tr(off ? "Something is off" : "Everything is on"),
        { warn: off },
      ),
      section(
        "shortcut",
        tr("Shortcut"),
        prefs.shortcutKeys.join(" ") || tr("Not set"),
        { warn: !prefs.shortcutKeys.length && !prefs.shortcutFixed },
      ),
      prefs.platform !== "linux" &&
        row(
          tr("Show TB in"),
          "",
          segments(
            tr("Show TB in"),
            [
              ["bar", tr(places[0])],
              ["dock", tr(places[1])],
              ["both", tr("Both")],
            ],
            prefs.show,
            attempt((value) => set("show", value)),
          ),
        ),
      prefs.startAtLoginAvailable &&
        toggles(
          tr("Open at login"),
          "",
          prefs.startAtLogin,
          attempt((on) => sky.invoke("startAtLogin", on).then(applyPrefs)),
        ),
      section("more", tr("More"), "", {
        value: tr("Version {version}", { version: prefs.version }),
      }),
    ];
  },
  ai() {
    const service = serviceFor(prefs.provider);
    const chat = prefs.provider === "chatgpt";
    const offered = offeredModels();
    const agy = prefs.provider === "antigravity";
    const usual = chat
      ? chatModels
      : plans[prefs.provider]?.models || service?.models || [];
    const list = agy
      ? antigravityChoices(
          offered?.length > 0 ? offered.map((m) => m.id) : null,
        )
      : usual
          .filter((m) => !m.live || m.id === prefs.model)
          .map((m) => ({ connection: prefs.provider, ...m }));
    const all =
      offered?.length > 0 &&
      offered.length <= atAGlance &&
      prefs.provider !== "custom";
    if (all && !agy) {
      // An account can lack a suggested model.
      const has = (m) => m.live || offered.some((o) => o.id === m.id);
      list.splice(0, list.length, ...list.filter(has));
      for (const m of offered)
        if (!list.some((l) => l.id === m.id))
          list.push({
            connection: prefs.provider,
            id: m.id,
            name: modelName(m.id),
            detail: "",
          });
    }
    const current = prefs.provider + " " + prefs.model;
    const key = (m) => m.connection + " " + m.id;
    if (prefs.model && !list.some((m) => key(m) === current))
      list.push({
        connection: prefs.provider,
        id: prefs.model,
        name: modelName(prefs.model),
        detail: tr("The one you chose"),
      });
    const found = list.find((m) => key(m) === current)?.efforts;
    const has = isLive(prefs.provider)
      ? []
      : (found ?? effortsFor(prefs.model));
    const effort = found
      ? effortOf(prefs.model).effort
      : prefs.effort ||
        usualEffort(prefs.provider, prefs.model) ||
        offered?.find((m) => m.id === prefs.model)?.effort;
    const pair = livePair(prefs.provider);
    const live = isLive(prefs.provider);
    const name = tr(serviceName(prefs.provider));
    return [
      section(
        "switch",
        name,
        prefs.configured ? aiStatus() : tr("Not set up yet"),
        { value: tr("Switch") },
      ),
      list.length > 0 && h(".lab", null, tr("Model")),
      list.length > 0 &&
        choices(
          tr("Model"),
          list.map((m, i) => ({
            value: key(m),
            title: m.name,
            detail: tr(m.detail),
            badge: !i && list.length > 1 && !live && tr("Suggested"),
          })),
          current,
          attempt((value) => {
            const at = value.indexOf(" ");
            const id = value.slice(at + 1);
            return connect(value.slice(0, at), id, keptEffort(id));
          }),
        ),
      ...(has.length > 1
        ? effortRow(has, effort, (next) =>
            found
              ? connect(prefs.provider, effortOf(prefs.model).base + "-" + next)
              : connect(prefs.provider, prefs.model, next),
          )
        : []),
      !(agy && offered?.length > 0) &&
        !all &&
        listsModels() &&
        section("models", tr("More models"), ""),
      chat &&
        row(
          tr("Speed"),
          tr("Fast uses more of your plan"),
          segments(
            tr("Speed"),
            [
              ["", tr("Normal")],
              ["priority", tr("Fast")],
            ],
            prefs.speed === "ultrafast" ? "priority" : prefs.speed,
            attempt((value) => set("speed", value)),
          ),
        ),
      pair &&
        toggles(
          tr("Live conversation"),
          live
            ? followsWindow()
              ? tr(
                  "Your voice and the screen with the active window go to {service} until you stop.",
                  { service: name },
                )
              : tr("Your voice and screen go to {service} while you talk", {
                  service: name,
                })
            : tr("Follows along as you talk. Costs more."),
          live,
          attempt((on) => {
            const next = on ? pair.live : pair.quiet;
            return connect(next.connection, next.id);
          }),
        ),
    ];
  },
  models() {
    const list = h("div", null, tip(tr("Looking…")));
    const find = h("input.find", {
      placeholder: tr("Search models"),
      "aria-label": tr("Search models"),
    });
    // Another server's models are tested first, because not all of them see.
    const asked =
      prefs.provider === "custom" ? sky.invoke("models") : askForModels();
    asked.then(
      (offered) => {
        // One row for each model. Its effort is chosen on the page before this.
        const models =
          prefs.provider === "antigravity"
            ? antigravityChoices(offered.map((m) => m.id))
            : offered.map(({ id }) => ({ id, name: modelName(id) }));
        find.oninput = () => {
          const query = find.value.trim().toLowerCase();
          const shown = models
            .filter((m) => (m.name + " " + m.id).toLowerCase().includes(query))
            .slice(0, 60);
          list.replaceChildren(
            shown.length
              ? choices(
                  tr("Model"),
                  shown.map((m) => ({
                    value: m.id,
                    title: m.name,
                    detail: m.efforts || m.name === m.id ? "" : m.id,
                  })),
                  prefs.model,
                  attempt(async (id) => {
                    if (await connect(prefs.provider, id, keptEffort(id)))
                      go("ai");
                  }),
                )
              : tip(
                  prefs.provider === "custom"
                    ? tr("Nothing found. Try another name.")
                    : tr("Nothing found. Only models that can see are listed."),
                ),
          );
        };
        find.oninput();
      },
      (error) => list.replaceChildren(tip(tr(reason(error)), "warn")),
    );
    return [find, list];
  },
  switch() {
    const setup = (step) => () => sky.invoke("openSetup", step).catch(fail);
    // Whatever was connected before comes first. Its key is still here.
    const back = prefs.earlier.map(
      ({ connection, model, variable, address }) => {
        const entry = opens(
          tr(serviceName(connection)),
          address
            ? address.replace(/^https?:\/\//, "")
            : variable
              ? tr("Key from {variable}", { variable })
              : tr("{model}. Key saved on {computer}", {
                  model: modelName(model),
                  computer: here(),
                }),
          quietly(async () => {
            entry.disabled = true;
            try {
              if ((await connect(connection, model)) && page === "switch")
                go("ai");
            } finally {
              entry.disabled = false;
            }
          }),
        );
        return entry;
      },
    );
    // Removing one takes two presses, because it has to be pasted again.
    const forget = prefs.earlier
      .filter(({ connection, address }) =>
        address ? true : prefs.credentials[connection].saved,
      )
      .map(({ connection, address }) => {
        const service = serviceName(connection);
        const remove = h(
          "button.link",
          {
            onclick: quietly(async () => {
              if (!remove.sure) {
                remove.sure = true;
                remove.textContent = address
                  ? tr("Remove your server? You’d have to enter it again.")
                  : tr(
                      "Remove it? You’d have to paste your {service} key again.",
                      {
                        service,
                      },
                    );
                return;
              }
              applyPrefs(await sky.invoke("forgetKey", connection));
            }),
          },
          address
            ? tr("Remove your server")
            : tr("Remove {service} key", { service }),
        );
        return remove;
      });
    return [
      ...back,
      opens("ChatGPT", tr("Uses the plan you already have"), setup("chatgpt")),
      ...Object.entries(plans).map(([id, { ai, name }]) =>
        opens(
          ai,
          tr("Uses your plan through {service}", { service: name }),
          setup(id),
        ),
      ),
      opens(
        tr("On {computer}", { computer: here() }),
        tr("Private and free. One 1.9 GB download."),
        setup("local"),
      ),
      opens(
        tr("API key"),
        tr("OpenAI, Google, OpenRouter, Vercel and more"),
        setup("key"),
      ),
      opens(
        tr("Your own server"),
        tr("On your network or online"),
        setup("server"),
      ),
      tip(tr("Your current AI stays connected until the new one works.")),
      forget.length > 0 && h(".links", null, ...forget),
    ];
  },
  voice() {
    return [
      toggles(
        tr("Voice"),
        tr(prefs.voice ? "Say it instead of typing" : "You can still type"),
        prefs.voice,
        attempt((on) => set("voice", on)),
      ),
      prefs.voice && h(".lab", null, tr("Listening mode")),
      prefs.voice &&
        choices(
          tr("Listening mode"),
          [
            {
              value: "one",
              title: tr("One command"),
              detail: tr("Listens once, then turns off."),
            },
            {
              value: "keep",
              title: tr("Keep listening until I stop"),
              detail: tr(
                "One mic session stays open while TB works and after replies.",
              ),
            },
          ],
          prefs.voiceMode || "one",
          attempt((value) => set("voiceMode", value)),
        ),
      prefs.voice &&
        !prefs.wakeVoice &&
        prefs.voiceMode !== "keep" &&
        toggles(
          tr("Start listening when TB opens"),
          (prefs.hears === "ai" &&
            (followsWindow()
              ? tr(
                  "Your voice and the screen with the active window go to {service} until you stop. This can cost money.",
                  { service: tr(serviceName(prefs.provider)) },
                )
              : tr(
                  "Your voice and screen go to {service} until you stop. This can cost money.",
                  { service: tr(serviceName(prefs.provider)) },
                ))) ||
            (onlineVoice() &&
              tr(
                "Everything TB hears goes to {service} until you stop. This can cost money.",
                { service: onlineVoice() },
              )),
          prefs.autoListen,
          attempt((on) => set("autoListen", on)),
        ),
      prefs.voice &&
        toggles(
          tr("Listen for “Hey TB”"),
          tr(
            "Checks for the phrase on this computer while the bar is open or working.",
          ),
          prefs.wakeVoice === true,
          attempt((on) => set("wakeVoice", on)),
        ),
      prefs.voice &&
        prefs.voiceMode === "keep" &&
        toggles(
          tr("Accept follow-ups without “Hey TB”"),
          tr(
            "Only clearly directed follow-ups. Side conversation stays local and is dropped.",
          ),
          prefs.wakeFree !== false,
          attempt((on) => set("wakeFree", on)),
        ),
      ...[hearing()].flat(),
      prefs.voice &&
        prefs.hears === "here" &&
        row(
          tr("When you pause"),
          tr("How long TB waits before it starts"),
          segments(
            tr("When you pause"),
            [
              ["short", tr("Short")],
              ["", tr("Normal")],
              ["long", tr("Long")],
            ],
            prefs.speechPause,
            attempt((value) => set("speechPause", value)),
          ),
        ),
      ...voiceModels(),
    ];
  },
  ask() {
    const never = prefs.reviewMode === "never";
    return [
      choices(
        tr("Ask before"),
        [
          {
            value: "matters",
            title: tr("Only when it matters"),
            detail: tr("Moving, sending, buying, deleting or recording."),
            badge: tr("Suggested"),
          },
          {
            value: "all",
            title: tr("Every click and keystroke"),
            detail: tr("Slower. You approve each step."),
          },
          {
            value: "never",
            title: tr("Never"),
            detail: tr("TB acts without checking with you."),
          },
        ],
        prefs.reviewMode,
        attempt((mode) => set("reviewMode", mode)),
      ),
      tip(
        tr(
          never
            ? "A wrong click could send, buy or delete something. Stop still works at any time."
            : "You can always say or press Stop.",
        ),
        never && "warn",
      ),
    ];
  },
  access() {
    return [
      ...accessRows().map((r) => r.node),
      tip(tr("The test stays on {computer}.", { computer: here() })),
      checkError && tip(tr("Stop the current task and check again.")),
      two(checkButton("Check my computer")),
    ];
  },
  checks() {
    return [
      ...checkResults.map(({ name, detail, ok, skipped }) =>
        row(
          tr(name),
          tr(detail),
          tr(skipped ? "Skipped" : ok ? "Ready" : "Check"),
          skipped ? "" : ok ? "ok" : "no",
        ),
      ),
      tip(
        tr("No typing, clicks or recording. Results stay on {computer}.", {
          computer: here(),
        }),
      ),
      checkError && tip(tr("Stop the current task and check again.")),
      two(checkButton("Check again")),
    ];
  },
  shortcut() {
    if (prefs.shortcutFixed)
      return [
        tip(
          tr(
            "Your desktop doesn’t let apps set this. Add a shortcut in its keyboard settings that opens TB.",
          ),
        ),
      ];
    return [
      caps(prefs.shortcutKeys),
      prefs.shortcutKeys.length
        ? tip(tr("Opens and hides TB from any app."))
        : tip(tr("Not set"), "warn"),
      two(btn("sec", tr("Change"), () => recordShortcut())),
    ];
  },
  more() {
    return [
      section(
        "commands",
        tr("What you can say"),
        tr("Quick commands that skip your AI"),
      ),
      section(
        "instructions",
        tr("Instructions"),
        tr("How TB should work with you"),
      ),
      prefs.screens?.length > 0 &&
        h(".lab", null, tr("Screen to share until you quit")),
      prefs.screens?.length > 0 &&
        choices(
          tr("Screen to share until you quit"),
          prefs.screens.map(({ id, main, label, width, height }, i) =>
            id === "auto"
              ? {
                  value: id,
                  title: tr("The screen I’m using"),
                  detail: tr("Follows the window you work in"),
                }
              : {
                  value: id,
                  // The first one in the list is the choice above.
                  title: main
                    ? tr("Main screen")
                    : tr("Screen {number}", { number: i }),
                  detail: [label, width + " × " + height]
                    .filter(Boolean)
                    .join(" · "),
                },
          ),
          prefs.screens.find((s) => s.selected)?.id,
          attempt((id) => set("workScreen", id)),
        ),
      // Linux shares the pointer, so movement there can pause a task.
      prefs.platform === "linux" &&
        row(
          tr("Pause when I move the mouse"),
          "",
          segments(
            tr("Pause when I move the mouse"),
            [
              ["sensitive", tr("Easily")],
              ["standard", tr("Normal")],
              ["controller", tr("Less")],
            ],
            prefs.pointerMode,
            attempt((mode) => set("pointerMode", mode)),
          ),
        ),
      (prefs.windowSupported || prefs.oneWindow) &&
        toggles(
          tr("One window only"),
          prefs.oneWindow
            ? tr(
                "Focus the window, open the bar with your shortcut and type “use this window”.",
              )
            : tr("Keep other windows out of view."),
          prefs.oneWindow,
          attempt((on) => set("oneWindow", on)),
        ),
      toggles(
        tr("Slower mouse"),
        tr("So you can follow along"),
        prefs.slow,
        attempt((on) => set("slow", on)),
      ),
      prefs.controlNames &&
        toggles(
          tr("Share button names"),
          tr("Helps your AI find things. Names can include private text."),
          prefs.shareControls,
          attempt((on) => set("shareControls", on)),
        ),
      section("updates", tr("Updates"), ""),
      opens(tr("Set up again"), "", () =>
        sky.invoke("openSetup", "welcome").catch(fail),
      ),
    ];
  },
  commands() {
    return [
      h(
        ".cmds",
        null,
        ...[
          ["“Scroll down”", "Any page"],
          ["“Open Calculator”", "Any app"],
          ["“Press Command A”", "Any keys"],
          ["“Type Hello”", "Where you’re typing"],
          ["“Show numbers”", "Then “Click 6”"],
          ["“Point to the Search button”", ""],
          ["“Take a screenshot”", "To the clipboard"],
          prefs.platform === "win32"
            ? ["“Start screen recording”", "The Windows recorder"]
            : ["“Record 10”", "Seconds of video"],
        ].map(([say, what]) =>
          h("div", null, h("bdi", null, say), h("span", null, tr(what))),
        ),
      ),
      tip(tr("These happen right away, without your AI.")),
    ];
  },
  instructions() {
    const area = h("textarea.area", {
      "aria-label": tr("Instructions"),
      placeholder: tr("For example: use metric units, and keep emails short."),
      maxlength: 3000,
      dir: "auto",
    });
    area.value = prefs.preferences;
    return [
      area,
      tip(
        tr("Sent to {service} with your requests. Don’t put passwords here.", {
          service: tr(serviceName(prefs.provider)),
        }),
      ),
      two(
        btn(
          "pri",
          tr("Save"),
          quietly(async () => {
            await set("preferences", area.value);
            go("more");
          }),
        ),
      ),
    ];
  },
  updates() {
    return [
      row("TB " + prefs.version, prefs.updateProgress, ""),
      prefs.packaged &&
        toggles(
          tr(prefs.updatesItself ? "Update automatically" : "Check every day"),
          "",
          prefs.automaticUpdates,
          attempt((on) => set("automaticUpdates", on)),
        ),
      two(
        btn(
          "sec",
          tr("Check now"),
          quietly(() => sky.invoke("checkUpdates")),
        ),
      ),
    ];
  },
};
const titles = {
  ai: ["Your AI", "main"],
  models: ["More models", "ai"],
  switch: ["Switch AI", "ai"],
  voice: ["Voice", "main"],
  ask: ["Ask before", "main"],
  access: ["Access", "main"],
  checks: ["Computer check", "access"],
  shortcut: ["Shortcut", "main"],
  more: ["More", "main"],
  commands: ["What you can say", "more"],
  instructions: ["Instructions", "more"],
  updates: ["Updates", "more"],
};

let recording;
function stopRecording(action = "cancel") {
  if (!recording) return;
  recording = null;
  window.removeEventListener("keydown", onShortcutKey, true);
  // Leaving the page resumes the old shortcut. A change registers its own.
  if (action === "cancel") sky.invoke("shortcut", "cancel").catch(fail);
}
// Electron's names for the keys. The physical key counts, so the shortcut
// stays the same on every keyboard layout.
function keyOf({ code }) {
  if (code === "Space") return "Space";
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  if (/^F\d{1,2}$/.test(code)) return code;
  return {
    ArrowUp: "Up",
    ArrowDown: "Down",
    ArrowLeft: "Left",
    ArrowRight: "Right",
    Enter: "Enter",
    Tab: "Tab",
  }[code];
}
function shortcutHint(retry = false) {
  if (prefs.platform !== "darwin")
    return tr("Use Ctrl or Alt with another key.");
  return retry
    ? tr("Hold Control, Option or Command and press another key with it.")
    : tr("Use Control, Option or Command with another key.");
}
async function onShortcutKey(event) {
  event.preventDefault();
  event.stopPropagation();
  if (event.code === "Escape") return go("shortcut");
  const key = keyOf(event);
  if (!key || event.repeat) return;
  const held = [
    event.metaKey && (prefs.platform === "darwin" ? "Command" : "Super"),
    event.ctrlKey && "Control",
    event.altKey && "Alt",
    event.shiftKey && "Shift",
  ].filter(Boolean);
  stopRecording("change");
  const result = await sky
    .invoke("shortcut", "change", [...held, key].join("+"))
    .catch(() => ({ error: "unsaved" }));
  if (!result?.error) return go("shortcut");
  const owner =
    result.owner === "input"
      ? tr("switching keyboards")
      : result.owner === "system" || !result.owner
        ? ""
        : result.owner;
  let warning;
  if (result.error === "unsuitable") warning = shortcutHint(true);
  else if (result.error === "unsaved") warning = tr("That didn’t work");
  else
    warning = owner
      ? tr("{app} already uses this one. Pick another.", { app: owner })
      : tr("Another app already uses this one. Pick another.");
  draw1(
    "Shortcut",
    "shortcut",
    caps(result.keys || []),
    tip(warning, "warn"),
    two(
      btn(
        "sec",
        prefs.shortcutKeys.length
          ? tr("Keep {keys}", { keys: prefs.shortcutKeys.join(" ") })
          : tr("Cancel"),
        () => go("shortcut"),
      ),
      btn("pri", tr("Try again"), () => recordShortcut()),
    ),
  );
}
async function recordShortcut() {
  if (recording) return;
  const request = (recording = sky.invoke("shortcut", "record"));
  try {
    await request;
  } catch (error) {
    if (recording !== request) return;
    recording = null;
    return fail(error);
  }
  // Back or Close may already have cancelled this particular recording.
  if (recording !== request) return;
  const box = caps([], "rec");
  box.append(tr("Press the keys you want"));
  draw1(
    "Shortcut",
    "shortcut",
    box,
    tip(shortcutHint()),
    two(btn("sec", tr("Cancel"), () => go("shortcut"))),
  );
  window.addEventListener("keydown", onShortcutKey, true);
}

// Draw a page under its title. The main page keeps the bar on top instead.
function draw1(title, back, ...nodes) {
  const main = !title;
  panel.classList.toggle("paged", !main);
  $("settings").replaceChildren(
    ...(main
      ? []
      : [
          h(
            ".head",
            null,
            round("", tr("Back"), "back", () => go(back)),
            h(
              "span",
              { role: "heading", "aria-level": "1", tabindex: "-1" },
              tr(title),
            ),
            round("", tr("Close"), "close", closeSettings),
          ),
        ]),
    ...nodes.flat().filter(Boolean),
  );
}
const positions = new Map();
function go(next) {
  navigation++;
  checkError = false;
  stopRecording();
  const settings = $("settings");
  const from = page;
  const [title, back] = titles[next] || [];
  if (back === from) positions.set(from, settings.scrollTop);
  page = next;
  draw1(title, back, pages[next]());
  // Fit the page with or without the command bar before scrollTop is clamped.
  refresh();
  const opener = settings.querySelector(`[data-page="${from}"]`);
  if (opener) {
    opener.focus({ preventScroll: true });
    // scrollIntoView can move the whole document while the native window
    // is growing. Only scroll Settings, keeping the row in the visible area.
    const view = settings.getBoundingClientRect();
    const row = opener.getBoundingClientRect();
    const first = Math.ceil(settings.scrollTop + row.bottom - view.bottom);
    const last = Math.floor(settings.scrollTop + row.top - view.top);
    const saved = positions.get(next) ?? 0;
    settings.scrollTop = Math.min(last, Math.max(first, saved));
    return;
  }
  settings.scrollTop = 0;
  // Start at the search field or the title, so Tab reaches the controls next.
  if (next !== "main")
    settings.querySelector("input.find, [role=heading]").focus();
}
function openSettings(next = "main") {
  if (prefs?.wayland) return;
  stopListening();
  closeSheet();
  positions.clear();
  page = "";
  $("settings").hidden = false;
  go(Object.hasOwn(pages, next) ? next : "main");
}
function closeSettings() {
  navigation++;
  checkResults = [];
  stopRecording();
  $("settings").hidden = true;
  $("settings").replaceChildren();
  panel.classList.remove("paged");
  page = "";
  refresh();
  input.focus();
  if (prefs?.wakeVoice && !persistent) {
    wakeEnabledHere = true;
    void beginWake();
  }
}
function settingsBack() {
  const back = titles[page]?.[1];
  if (back) go(back);
  else closeSettings();
}
// Draw the open page again when something changed, but keep the place, what
// is being typed and the focused control.
function applyPrefs(next) {
  prefs = next;
  // Another key can offer other models.
  if (!prefs.configured) modelOffer = null;
  refresh();
  if (!page || recording || ["instructions", "models"].includes(page)) return;
  const top = $("settings").scrollTop;
  const list = () => [...$("settings").querySelectorAll("button, input")];
  const at = list().indexOf(document.activeElement);
  const [title, back] = titles[page] || [];
  draw1(title, back, pages[page]());
  $("settings").scrollTop = top;
  list()[at]?.focus({ preventScroll: true });
}

$("gear").onclick = () =>
  $("settings").hidden ? openSettings() : closeSettings();
// Clicking anywhere else closes Settings, in the bar or in another app. Not
// while that would lose something: text that isn't saved, keys being recorded
// or a permission people are turning on in the system's own settings.
function leaveSettings(event) {
  // They may be on their way to copy their key.
  const key = page === "voice" && voiceKey;
  if (
    $("settings").hidden ||
    (key && (key.field.value || event?.type === "blur")) ||
    recording ||
    (checking && ["access", "checks"].includes(page))
  )
    return;
  const area = $("settings").querySelector("textarea");
  if (area && area.value !== prefs.preferences) return;
  if (page === "access" && accessRows().some((r) => r.off)) return;
  closeSettings();
}
window.addEventListener("blur", leaveSettings);
panel.addEventListener("pointerdown", ({ target }) => {
  if (!$("settings").contains(target) && !$("gear").contains(target))
    leaveSettings();
});
sky
  .invoke("settings")
  .then(async (saved) => {
    setPlatform(saved.platform);
    applyPrefs(saved);
    // A login launch stays quiet: no microphone, screen or ChatGPT process
    // until the bar is opened and the person asks.
    if (
      !saved.wayland &&
      !saved.startedAtLogin &&
      saved.onboarded &&
      !saved.autoListen &&
      saved.provider === "chatgpt"
    )
      sky.send("warm");
    settled = true;
    offer();
    await listenOnOpen();
  })
  .catch(fail);
