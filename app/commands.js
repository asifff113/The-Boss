const { quickCommand, withoutTrailingPunctuation } = require("./languages");
const { keepsScrolling } = require("./scrolling");
const recording = require("./recording");
const { whichTab, written: tabText } = require("./which-tab");
const { shortcut } = require("./shortcuts");
const { windowsApps } = require("./windows-apps");
const { findAppWindow, findStartApp, refresh } = require("./start-apps");
const { nameable, pieces } = require("./pieces");
const { shapes, shapeProblem, choiceOf } = require("./drawing");
const folders = ["desktop", "downloads", "documents", "pictures", "videos"];
const programs = {
  calendar: ["Calendar", "outlookcal:"],
  mail: ["Mail", "mailto:"],
  calculator: ["Calculator", "calc.exe"],
  notes: ["Notes", "notepad.exe"],
  files: ["Finder", "explorer.exe"],
  browser: ["Safari", "https://www.google.com"],
  settings: ["System Settings", "ms-settings:"],
  music: ["Music", "spotify:"],
  camera: ["Photo Booth", "microsoft.windows.camera:"],
  spotify: ["Spotify", "spotify:"],
  chrome: ["Google Chrome"],
  slack: ["Slack", "slack:"],
  discord: ["Discord", "discord:"],
  textedit: ["TextEdit", "notepad.exe"],
  notepad: ["TextEdit", "notepad.exe"],
};
const appNames = [...Object.keys(programs), ...folders];
// Parts of Windows itself. A hidden taskbar comes up with it. “All windows” is
// Task View, which shows every open window at once.
const oneByOne = "all windows, one by one";
const places = [
  "start menu",
  "taskbar",
  "all windows",
  oneByOne,
  "next window",
  "previous window",
];
// “All the windows that are open on my desktop at once”
const everyWindow =
  /^(?:all|every)(?: of)?(?: the| my)?(?: open)? windows?(?: (?:that|which) (?:is|are)(?: currently)? (?:open|opened|running))?(?: open)?(?: (?:on|in) (?:the|my|this) (?:desktop|screen|pc|computer|laptop))?(?: at (?:once|the same time)| together)?$/;
const inTurn =
  /^(?:(?:and|then) )*(?:move|go|switch|cycle|flip|step)(?: through| over| between)?(?: them| (?:all )?(?:the |my )?(?:open )?windows)? one by one$/;
// “Go to the taskbar and press the ChatGPT icon, but don't go to any window”
const iconForms = [
  /^(?:go to|open|show)(?: me)? the task ?bar,?(?: and| then)* (?:press|click|hover|tap)(?: on| over)? (?:the )?(.+?) icon$/,
  /^(?:press|click|hover|tap)(?: on| over)? (?:the )?(.+?) icon (?:on|in|from) the task ?bar$/,
  /^(?:press|click|hover|tap)(?: on| over)? (?:the )?(.+?) task ?bar icon$/,
];
const stayOut =
  /,? (?:but |and )?(?:don.?t|do not|without) (?:go|going|open|opening|enter|entering|switch|switching)(?: to| into| in)?(?: any| a| the)?(?: window| windows| app| of them)+$/;
function wholeView(text) {
  const [, first, , rest] =
    /^(?:show(?: me)?|open(?: up)?|bring up|see|display) (.+?)((?:,|,? and)?(?: then)? ((?:move|go|switch|cycle|flip|step)\b.* one by one))?$/.exec(
      text,
    ) ?? [];
  if (first && everyWindow.test(first))
    return !rest ? "all windows" : inTurn.test(rest) ? oneByOne : undefined;
  if (inTurn.test(text)) return oneByOne;
}
if (process.platform === "win32")
  for (const name of [...windowsApps, ...places, ...recording.names])
    if (!appNames.includes(name)) appNames.push(name);
// Names models often use for the same programs.
const aliases = {
  safari: "browser",
  "web browser": "browser",
  "default browser": "browser",
  "google chrome": "chrome",
  "brave browser": "brave",
  "mozilla firefox": "firefox",
  "microsoft edge": "edge",
  "microsoft word": "word",
  "microsoft excel": "excel",
  "microsoft teams": "teams",
  "visual studio code": "vscode",
  "vs code": "vscode",
  calc: "calculator",
  finder: "files",
  "file explorer": "files",
  "windows explorer": "files",
  "system settings": "settings",
  "system preferences": "settings",
  "photo booth": "camera",
  "apple music": "music",
  start: "start menu",
  "windows start menu": "start menu",
  "task bar": "taskbar",
  "windows taskbar": "taskbar",
  "task view": "all windows",
  "all open windows": "all windows",
  "every window": "all windows",
  "last window": "previous window",
};
// "Chrome", "Google Chrome.app" and "Safari" mean listed programs.
function appName(text) {
  const name = text
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/\.app$/, "");
  return Object.hasOwn(aliases, name) ? aliases[name] : name;
}
// Keep the initial instructions and first-call correction in sync.
const openHint =
  (process.platform === "win32"
    ? 'Use open only for listed app and folder names, or for any other installed app by its name in the Start menu, such as Telegram. To go to an app, always use open, also if it is running already. If it has several windows, say which: “ChatGPT, window 2” counts from the one opened first, “ChatGPT, other window” is the one not in front, and “ChatGPT, window "budget"” has that in its title. “ChatGPT, all windows” shows small pictures of all its windows above the taskbar and goes to none of them. “all windows” shows every open window at once. There, press right or left to move and enter to go to one. “next window” goes to the next one. To go to a tab that’s open in a browser, never click in the row of tabs, because their icons are easy to mix up. Open “Brave, tab "grok"” with a word or two from its title or website. “Brave, tab 2 "grok"” is the second one from the left with that word, and “Brave, tab 5” the fifth of all. “browser” stands for the browser used last. “Brave, all tabs” only tells you their titles, for when you don\'t know which one they mean. The taskbar can be hidden, so don\'t look for an icon there. To show it or the Start menu, open “taskbar” or “start menu”. If an app isn\'t found, say so. To record the screen, open “screen recording”, or “screen recording with microphone” or “screen recording without microphone” if they said so. “stop screen recording” ends and saves it. Never use another way to record. '
    : "Use open only for listed app and folder names. It cannot search. For an unlisted app, use a clearly identified icon on the current screen or explain the limitation. ") +
  "Never substitute a different app. For a website, open browser or the one they named, and look. If they said to use an open tab or not to open a new one, go to that tab and never press primary+t. If a tab for it is open, use that. If the tab in front is empty or a search page, press primary+l, type the address or the search and press enter. Only otherwise press primary+t first. Never open a second new tab for the same request.";
const shortcutHint =
  "Use press for one key or chord such as down, enter, primary+l or primary+c. Modifiers (primary for Cmd or Ctrl, ctrl, alt, shift, meta) cannot be pressed alone.";

// Every desktop driver accepts these chords.
const chordPattern =
  "(?:(?:primary|ctrl|alt|shift|meta)\\s*\\+\\s*){0,4}(?:[a-z0-9,./=[\\]-]|space|enter|tab|escape|backspace|delete|home|end|left|right|up|down|pageup|pagedown)";
const chordOnly = new RegExp("^" + chordPattern + "$", "i");
// Models and people spell the same keys many ways. Map every alias onto a
// canonical chord the drivers and chordPattern already accept.
const aliasKeys = {
  control: "ctrl",
  ctl: "ctrl",
  cmd: "primary",
  command: "primary",
  win: "meta",
  windows: "meta",
  super: "meta",
  os: "meta",
  gui: "meta",
  option: "alt",
  opt: "alt",
  return: "enter",
  cr: "enter",
  esc: "escape",
  del: "delete",
  bs: "backspace",
  spacebar: "space",
  "space bar": "space",
  arrowup: "up",
  arrow_up: "up",
  "arrow up": "up",
  arrowdown: "down",
  arrow_down: "down",
  "arrow down": "down",
  arrowleft: "left",
  arrow_left: "left",
  "arrow left": "left",
  arrowright: "right",
  arrow_right: "right",
  "arrow right": "right",
  pgup: "pageup",
  page_up: "pageup",
  "page up": "pageup",
  prior: "pageup",
  pgdn: "pagedown",
  page_down: "pagedown",
  "page down": "pagedown",
  next: "pagedown",
  equal: "=",
  equals: "=",
  minus: "-",
  dash: "-",
  hyphen: "-",
  comma: ",",
  period: ".",
  dot: ".",
  slash: "/",
  forwardslash: "/",
  bracketleft: "[",
  leftbracket: "[",
  bracketright: "]",
  rightbracket: "]",
};
// Empty components stay in the result so chordOnly and the drivers reject
// "+delete", "ctrl++a" and "ctrl+enter+" instead of dropping them. A literal
// plus stays unsupported: unshifted "=" types "=" on a US layout.
function normalizeShortcut(value) {
  return value
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\s*\+\s*/g, "+")
    .split("+")
    .map((part) => (Object.hasOwn(aliasKeys, part) ? aliasKeys[part] : part))
    .join("+");
}

// Workflows also accept these prefixes but their values are case-sensitive.
// Whisper can write the greeting as a sentence, such as “Hey TB. Scroll down.”
function withoutCommandPrefix(input) {
  return input
    .replace(/^(?:hey,?\s+)?t\.?\s*b\.?[,.!]?\s+/i, "")
    .replace(/^(?:please,?\s+)?(?:can|could)\s+you\s+/i, "")
    .replace(/^please,?\s+/i, "");
}
function spoken(input) {
  const text = withoutTrailingPunctuation(input.trim().toLowerCase())
    .trim()
    .replace(/\s+/g, " ");
  return withoutCommandPrefix(text).replace(/,? please$/, "");
}
function cleanTranscript(input) {
  const line = input.trim();
  // A literal period can be the key in an otherwise complete shortcut.
  if (/[+\s]\.$/.test(line)) {
    const step = local(line);
    if (step?.action === "press" && step.text.endsWith(".")) return line;
  }
  const cleaned = line.replace(/[.!?。]+$/u, "").trimEnd();
  // Dropping the entire input in "run workflow note with ..." would
  // turn the argument marker into part of a different name, "note-with".
  if (
    /\swith$/i.test(cleaned) &&
    /^run\s+workflow\s+/i.test(withoutCommandPrefix(cleaned))
  )
    return line;
  return cleaned;
}
function local(input, platform = process.platform) {
  const typed = /^type ([\s\S]+)$/i.exec(input.trimStart());
  if (typed && typed[1].trim()) return { action: "type", text: typed[1] };
  const label = /^label ([\s\S]+)$/i.exec(input.trim());
  if (label) return { action: "label", text: label[1], x: 500, y: 400 };
  const text = spoken(input);
  if (platform === "win32") {
    const recorder = recording.recordingCommand(text);
    if (recorder) return { action: "open", text: recorder };
    const view = wholeView(text);
    if (view) return { action: "open", text: view };
    const plain = text.replace(stayOut, "");
    const icon = iconForms.map((form) => form.exec(plain)?.[1]).find(Boolean);
    const previews =
      icon && findAppWindow(icon + ", all windows", { exact: true, appName });
    if (previews) return { action: "open", text: previews.text };
    // “The settings tab” alone could be one inside a page or another app.
    const tab = whichTab(
      /^(?:open(?: up)?|show(?: me)?|select|click(?: on)?|(?:go|switch|move)(?: back| over)? to|take me to) (.+)$/.exec(
        text,
      )?.[1],
    );
    if (
      (tab?.named || (tab?.at && tab.title)) &&
      !tab.all &&
      !(tab.title?.split(" ").length > 4)
    )
      return { action: "open", text: tabText(tab) };
    if (/^(?:next|previous|last) window$/.test(text))
      return { action: "open", text: appName(text) };
    const wanted =
      /^(?:open(?: up)?|show(?: me)?|bring up|(?:go|switch|move)(?: back| over)? to) (.+)$/.exec(
        text,
      )?.[1];
    const name =
      wanted &&
      appName(
        wanted.replace(/^(?:the |my )?(?:(?:hidden|minimi[sz]ed) )?/, ""),
      );
    if (places.includes(name)) return { action: "open", text: name };
    const window = wanted && findAppWindow(wanted, { exact: true, appName });
    if (window) return { action: "open", text: window.text };
  }
  // "Open up Safari", "launch Google Chrome", "switch to Chrome",
  // "open the calculator app" and "open my pictures folder".
  const open =
    /^(?:open|launch|start) (?:up )?(?:(?:my|the) )?([a-z ]+?)(?: (app|folder))?$/.exec(
      text,
    );
  if (open) {
    const name = appName(open[1]);
    const kind = open[2];
    if (
      (kind !== "app" && folders.includes(name)) ||
      (kind !== "folder" &&
        (Object.hasOwn(programs, name) ||
          (platform === "win32" && windowsApps.includes(name))))
    )
      return { action: "open", text: name };
  }
  // “switch to Chrome”, “go to the settings app”. Without “app”, “go to” (and
  // generic names like “settings”) can mean a page or section in the window in front.
  const inAppAmbiguous = new Set([
    "settings",
    "notes",
    "mail",
    "calendar",
    "files",
    "music",
  ]);
  const switchTo =
    /^(?:(switch)|go) (?:back |over )?to (?:(?:the|my) )?([a-z ]+?)( (?:desktop )?app)?$/.exec(
      text,
    );
  if (switchTo) {
    const isSwitch = Boolean(switchTo[1]);
    const hasAppWord = Boolean(switchTo[3]);
    const known = appName(switchTo[2]);
    if (
      (hasAppWord || (isSwitch && !inAppAmbiguous.has(known))) &&
      (Object.hasOwn(programs, known) ||
        (platform === "win32" && windowsApps.includes(known)))
    )
      return { action: "open", text: known };
  }
  // “Open Claude”, “go to the Claude desktop app”. Without “app”, “go to” can
  // mean something inside the window in front.
  const [, opened, visited] =
    /^(?:(?:open(?: up)?|launch) (.+)|(?:go|switch) (?:back |over )?to (.+ app))$/.exec(
      text,
    ) ?? [];
  if (platform === "win32" && (opened || visited)) {
    const app = findStartApp(opened ?? visited, { exact: true });
    if (app) return { action: "open", text: app.name };
  }
  const step = shortcut(text, platform);
  if (step) return step;
  // Keep punctuation keys (press primary+.) intact and accept key aliases.
  // Normalize and validate each candidate in order: the raw text, then
  // prefixes stripped with the literal period kept, then the spoken form.
  // An invalid candidate falls through, so negations and added actions that
  // merely contain "press ..." stay rejected.
  const key = /^press ([\s\S]+)$/i;
  const spaced = input.trim().replace(/\s+/g, " ");
  for (const candidate of [input.trim(), withoutCommandPrefix(spaced), text]) {
    const chord = key.exec(candidate);
    if (!chord) continue;
    // Speech often omits the plus signs. Only split leading modifiers,
    // leaving names like "page down" and the model's grammar intact.
    // A hyphen between words joins them, as in "Ctrl-C" or "Page-Down".
    let press = normalizeShortcut(
      chord[1].replace(/([a-z])-(?=[a-z0-9])/gi, "$1 "),
    );
    if (!press.includes("+") && press.includes(" ")) {
      const words = press.split(" ");
      const modifiers = [];
      while (modifiers.length < 4 && words.length > 1) {
        const key = normalizeShortcut(words[0]);
        if (!/^(primary|ctrl|alt|shift|meta)$/.test(key)) break;
        modifiers.push(key);
        words.shift();
      }
      press = [...modifiers, normalizeShortcut(words.join(" "))].join("+");
    }
    if (chordOnly.test(press)) return { action: "press", text: press };
  }
  if (text === "click") return { action: "click" };
  const record = /^record (\d+)(?: seconds?)?$/.exec(text);
  if (record) return { action: "record", seconds: +record[1] };
  return quickCommand(input);
}

// Exact navigation commands can run locally after a short pause.
function navigation(step) {
  return (
    step?.action === "scroll" ||
    step?.action === "open" ||
    (step?.action === "press" &&
      /^(?:primary\+[0-9tfl=-]|ctrl\+(?:shift\+)?tab|pageup|pagedown|left|right|up|down)$/.test(
        step.text,
      ))
  );
}

// Resolve a short follow-up only after a successful local scroll. Never infer
// clicks, target coordinates, or a direction from a model's previous actions.
class LocalCommands {
  constructor(now = () => performance.now()) {
    this.now = now;
  }
  reset() {
    this.previous = null;
  }
  match(input, platform) {
    const step = this.peek(input, platform);
    this.reset();
    return step;
  }
  // The same answer, without using up the follow-up.
  peek(input, platform) {
    const { previous } = this;
    if (
      previous &&
      this.now() - previous.at < 15000 &&
      /^(?:a little more|a bit more|scroll a little more)$/.test(spoken(input))
    )
      return { action: "scroll", dy: previous.direction * 200 };
    // A person who says "Press Next" means a button. These names for Page Down
    // and Page Up are only for a model's shortcuts and saved workflow steps.
    if (/^press (?:next|prior)$/.test(spoken(input))) return;
    return local(input, platform);
  }
  // “Keep scrolling up”, or “keep going” and “faster” soon after a scroll.
  keeps(input) {
    const { previous } = this;
    const recent = previous && this.now() - previous.at < 15000;
    return keepsScrolling(spoken(input), recent ? previous : null);
  }
  // `pace` is set for scrolling that went on.
  completed(step, pace) {
    if (step.action === "scroll" && step.dy)
      this.previous = {
        at: this.now(),
        direction: Math.sign(step.dy),
        ...(pace && { pace }),
      };
  }
}
// Windows has a recorder of its own.
const ownRecorder = process.platform !== "win32";
const actions = [
  "open",
  "move",
  "click",
  "double_click",
  "right_click",
  "scroll",
  "press",
  "type",
  "label",
  "box",
  "line",
  ...shapes,
  "choose",
  "copy_region",
  "record",
  "keep",
  "paste",
  "wait",
];
// Only Windows tells whether something new was copied.
const keepsTexts = process.platform === "win32";
// Only there can TB tell that the page moved away under a drawing.
const draws = process.platform === "win32";
const offered = (name) =>
  (ownRecorder || name !== "record") &&
  (keepsTexts || !["keep", "paste"].includes(name)) &&
  (draws || ![...shapes, "choose"].includes(name));
const { effects } = require("./controls/cost");
const number = { type: "number", minimum: 0, maximum: 1000 };
const maxSteps = 8;
// An answer from another AI takes a while. More than this needs a new look.
const longestWait = 15;
// An AI that never finishes would click and cost money forever. Each request
// gets this many rounds. Then the person decides if it should go on.
const maxRounds = 20;
const longPause =
  "Paused · This is taking a while. Check the screen, then carry on if it’s going well.";
const tool = {
  type: "function",
  name: "desktop",
  description: `Perform 1–${maxSteps} ordered actions per call, including waits. All positions and dimensions use 0 to 1000 on each axis. For copy_region give x, y, w and h of the requested image. To copy text, use the app's Copy command. Inspect the new screen before the next batch.`,
  parameters: {
    type: "object",
    required: ["steps"],
    properties: {
      steps: {
        type: "array",
        minItems: 1,
        maxItems: maxSteps,
        items: {
          type: "object",
          required: ["action", "effect"],
          properties: {
            action: {
              type: "string",
              enum: actions.filter(offered),
            },
            x: number,
            y: number,
            w: number,
            h: number,
            text: {
              type: "string",
              description:
                "Literal typing, label, shortcut or app name: " +
                appNames.join(", ") +
                (keepsTexts
                  ? ". For keep, a short name for the copied text. For paste, one kept name, or several joined by +"
                  : "") +
                (draws
                  ? ". For circle, arrow and sketch, an optional short caption. For choose, a short question and two or three short answers, separated by |"
                  : ""),
            },
            ...(draws && {
              path: {
                type: "string",
                description:
                  "Only for arrow and sketch. x,y points from 0 to 1000 with spaces between them. An arrow is one line from its start to its tip. A sketch can have several lines, separated by |, such as “100,200 300,200 | 200,100 200,300”.",
              },
            }),
            dy: {
              type: "integer",
              minimum: -3000,
              maximum: 3000,
              description:
                "Scroll by an integer from -3000 to 3000. Positive scrolls down. In a small list, use less than its height so nothing is skipped.",
            },
            to: {
              type: "string",
              enum: ["end"],
              description:
                "Only for scroll. Goes on to the end of the page or list in one step, down or, with a negative dy, up. Use it instead of many scrolls when the person wants to go through a whole page.",
            },
            seconds: {
              type: "number",
              description:
                "Only for wait" +
                (ownRecorder ? " and record" : "") +
                ". 1–15 seconds. Without it, wait takes less than one.",
            },
            effect: {
              type: "string",
              enum: effects,
              // Small models picked “pay” for a pause button and “agree” for a
              // tab until none came first, with examples of its own. Larger ones
              // then missed a “Yes, continue” until they were told to go by the
              // request. ChatGPT took a cookie notice for terms. Measure both
              // before changing this.
              description:
                "What this step itself causes. Go by what the user asked for and what the screen says, not only by the name of the button. none: nothing from this list, such as opening, playing, choosing or typing. pay: spends money, such as buying, booking, ordering or subscribing. delete: removes anything. Logging out is none, not delete. send: sends, posts, publishes or shares. move: moves or renames files. run: runs a command or a script. agree: accepts terms, installs something or gives access. Accepting cookies is none, not agree. TB asks the person first, except for none.",
            },
          },
        },
      },
    },
  },
};
// Only these errors may request a new plan before dispatch: a plan that can't
// run, or a reply that isn't a whole call or answer. The hint tells the model what
// to change. A reference to a control, a view boundary or a driver failure must
// never request another click.
class InvalidPlan extends Error {
  constructor(message, hint) {
    super(message);
    this.hint = hint;
  }
}
class InvalidPosition extends InvalidPlan {
  constructor(message) {
    super(
      message,
      "Give x and y from 0 to 1000 on the latest image. For copy_region give x, y, w and h of the requested image. To copy text, use the app's Copy command. If the target is unclear, ask the user.",
    );
  }
}
class InvalidStepCount extends InvalidPlan {}
class InvalidEffect extends InvalidPlan {
  constructor(message) {
    super(
      message,
      "Give every step an effect from the list, also a label or a box. Use none if it causes nothing.",
    );
  }
}
class UnsupportedCommand extends InvalidPlan {}
// A close-up only reads the screen, so asking again is safe.
class InvalidCloseup extends InvalidPlan {
  constructor(hint) {
    super("Invalid region", hint);
  }
}

// The answer to a call that can't run, for an AI in a live conversation.
const planAgain = ({ message, hint }) =>
  [
    `Nothing ran. ${message.replace(/\.$/, "")}.`,
    hint,
    "Do not repeat earlier actions. Send a corrected plan in a new desktop call, or answer if no action is needed.",
  ]
    .filter(Boolean)
    .join(" ");
// Each call needs its own picture. If several come at once, the first one runs,
// and the AI hears this about the others.
const oneAtATime =
  "Not sent. Send one call at a time and inspect the new screen before the next one.";

// The same actions in nearly the same places.
const repeats = (before, now) =>
  before.length === now.length &&
  now.every((step, i) => {
    const old = before[i];
    return (
      step.action === old.action &&
      step.ref === old.ref &&
      step.text === old.text &&
      step.dy === old.dy &&
      step.path === old.path &&
      Math.abs((step.x ?? 0) - (old.x ?? 0)) <= 25 &&
      Math.abs((step.y ?? 0) - (old.y ?? 0)) <= 25
    );
  });

// Only a client with the person's permission and a one-use observation can
// resolve a reference. Raw references must never reach the input executor.
const supportsReferences = (client) =>
  client?.controlRefs === true &&
  typeof client.observe === "function" &&
  typeof client.bind === "function";
const usesReference = (s) =>
  s?.action === "click_control" || (s != null && Object.hasOwn(s, "ref"));
function referenceStep(steps) {
  // A misplaced reference isn't an ordinary batch-size mistake. It must
  // never trigger the provider's automatic correction of malformed lists.
  if (usesReference(steps)) throw Error("Unsupported action");
  if (!Array.isArray(steps) || !steps.some(usesReference)) return null;
  const [step] = steps;
  if (
    steps.length !== 1 ||
    step?.action !== "click_control" ||
    typeof step.ref !== "string" ||
    !/^c[0-9a-f]{12}-[1-9][0-9]?$/.test(step.ref) ||
    !effects.includes(step.effect) ||
    Object.keys(step).some((k) => !["action", "ref", "effect"].includes(k))
  )
    throw Error("Unsupported action");
  return step;
}
function modelSteps(steps, client, binding) {
  if (!referenceStep(steps)) return validateModel(steps);
  if (!supportsReferences(client) || typeof binding !== "function")
    throw Error("Unsupported action");
  return steps;
}
function modelTool(client, zoomInstructions = "") {
  const refs = supportsReferences(client);
  if (!refs && !zoomInstructions) return tool;
  const { steps } = tool.parameters.properties;
  const { action } = steps.items.properties;
  const properties = {
    ...steps.items.properties,
    action: { ...action, enum: [...action.enum] },
  };
  if (zoomInstructions) properties.action.enum.push("zoom");
  if (refs) {
    properties.action.enum.push("click_control");
    properties.ref = {
      type: "string",
      description:
        "Only for click_control. Copy the exact ref from the latest full view. Use that step alone with effect and no coordinates.",
    };
  }
  return {
    ...tool,
    description: tool.description + zoomInstructions,
    parameters: {
      ...tool.parameters,
      properties: {
        steps: { ...steps, items: { ...steps.items, properties } },
      },
    },
  };
}
function validate(steps) {
  if (!Array.isArray(steps) || !steps.length || steps.length > maxSteps)
    throw new InvalidStepCount(`Expected 1–${maxSteps} actions`);
  for (const [i, s] of steps.entries()) {
    if (usesReference(s)) throw Error("Unsupported action");
    if (!s || !actions.includes(s.action) || !offered(s.action))
      throw new InvalidPlan(
        "Unsupported action",
        "Use only the actions that the tool lists.",
      );
    const { action: a, x, y, w, h } = s;
    if (
      ["open", "type", "press", "label"].includes(a) &&
      (typeof s.text !== "string" || !s.text || s.text.length > 5000)
    )
      throw new InvalidPlan(
        "Invalid text",
        "open, type, press and label need text, up to 5000 characters.",
      );
    if (a === "keep" && (!nameable(s.text) || i < steps.length - 1))
      throw new InvalidPlan(
        "Invalid keep",
        "keep needs a short name in text, without +, and comes last in a call, right after the step that copies.",
      );
    if (a === "paste") {
      const missing = nameable(s.text?.replaceAll?.("+", " "))
        ? pieces.missing(s.text)
        : [""];
      if (missing.length)
        throw new InvalidPlan(
          "Nothing is kept under that name",
          "paste needs the names of kept texts, joined by +. " +
            (pieces.list() || "Nothing is kept yet. Copy a text and keep it.") +
            " To paste what’s on the clipboard, press primary+v.",
        );
    }
    const wrong = shapes.includes(a) && shapeProblem(s);
    if (wrong) throw new InvalidPlan("Invalid drawing", wrong);
    if (a === "choose" && (steps.length > 1 || !choiceOf(s.text)))
      throw new InvalidPlan(
        "Invalid question",
        "choose comes alone, with text as one short question and two or three answers of up to 24 characters, separated by |.",
      );
    if (a === "open") {
      const tab = process.platform === "win32" && whichTab(s.text);
      if (tab) {
        s.text = tabText(tab);
        continue;
      }
      const name = appName(s.text);
      const known = appNames.includes(name);
      const window =
        !known &&
        process.platform === "win32" &&
        findAppWindow(s.text, { appName });
      const installed = !known && !window && findStartApp(s.text);
      if (!known && !installed && !window) {
        refresh();
        throw new UnsupportedCommand("Unsupported app", openHint);
      }
      s.text = window ? window.text : installed ? installed.name : name;
    }
    if (a === "press") {
      s.text = normalizeShortcut(s.text);
      if (!chordOnly.test(s.text))
        throw new UnsupportedCommand("Unsupported shortcut", shortcutHint);
    }
    if (a === "scroll" && s.to === "end") s.dy = s.dy < 0 ? -3000 : 3000;
    if (a === "scroll" && (!Number.isInteger(s.dy) || Math.abs(s.dy) > 3000))
      throw new InvalidPlan(
        "Invalid scroll amount",
        "Give dy as a whole number from -3000 to 3000.",
      );
    if (a === "record" && !ownRecorder)
      throw new InvalidPlan(
        "Unsupported action",
        "Use open with “screen recording” to record the screen.",
      );
    if (a === "wait" && s.seconds != null) {
      if (!Number.isFinite(s.seconds) || s.seconds < 0)
        throw new InvalidPlan(
          "Wait 1–15 seconds",
          "Give seconds as a number, or leave it out.",
        );
      s.seconds = Math.min(s.seconds, longestWait);
    }
    if (
      a === "record" &&
      (!Number.isInteger(s.seconds) || s.seconds < 1 || s.seconds > 15)
    )
      throw new InvalidPlan(
        "Record 1–15 seconds",
        "Give seconds as a whole number.",
      );
    if (
      ["move", "label", "line", "box", "copy_region"].includes(a) ||
      x != null ||
      y != null
    ) {
      if (![x, y].every((n) => Number.isFinite(n) && n >= 0 && n <= 1000))
        throw new InvalidPosition("Invalid position");
    }
    if (
      ["box", "line", "copy_region"].includes(a) &&
      (![w, h].every((n) => Number.isFinite(n) && n > 0) ||
        x + w > 1000 ||
        y + h > 1000)
    ) {
      if (a === "copy_region" && (w == null || h == null))
        throw new InvalidPosition("Invalid region");
      throw new InvalidPlan(
        "Invalid region",
        "Give x, y, w and h from 0 to 1000, with w and h above 0 and the whole region inside the image.",
      );
    }
  }
  return steps;
}
const mutates = (s) =>
  s.action.includes("click") ||
  ["type", "paste", "press", "scroll", "open"].includes(s.action);
// The result of a click, scroll or app change cannot be the picture used to
// choose a subsequent point. So a plan runs up to that click, and the AI looks
// again before it decides about the rest, unless the guard can show that the
// next control is still the one it chose. See follows in controls/guard.js.
function nextLook(steps) {
  let changes = false;
  const end = steps.findIndex((step) => {
    if (changes && step.action.includes("click")) return true;
    changes ||= mutates(step);
    return false;
  });
  return end < 0 ? steps.length : end;
}
// These cause nothing by themselves.
const harmless = [
  "open",
  "move",
  "scroll",
  "wait",
  "keep",
  ...shapes,
  "choose",
];
// Only model tool calls must declare an effect. TB's own commands
// are checked locally without a model supplying their consequences.
function validateModel(steps) {
  validate(steps);
  // Many models forget it for a step like “open”. A click or a key without one
  // still goes back to the AI.
  for (const step of steps)
    if (harmless.includes(step.action)) step.effect ??= "none";
  if (steps.some((step) => !effects.includes(step.effect)))
    throw new InvalidEffect("The model sent an invalid response.");
  // A click without a place lands wherever the person's mouse is. If it names
  // a target, that isn't what the AI meant, unless it moved there itself.
  // Later clicks may not have a place yet. Those aren't sent.
  let moved = false;
  for (const { action, x, text } of steps.slice(0, nextLook(steps))) {
    const named = typeof text === "string" && text.trim();
    if (action.includes("click") && x == null && named && !moved)
      throw new InvalidPosition("Invalid position");
    moved ||= action === "move";
  }
  return steps;
}
module.exports = {
  places,
  cleanTranscript,
  spoken,
  withoutCommandPrefix,
  local,
  navigation,
  normalizeShortcut,
  LocalCommands,
  programs,
  folders,
  InvalidPlan,
  InvalidPosition,
  InvalidStepCount,
  InvalidEffect,
  UnsupportedCommand,
  InvalidCloseup,
  oneAtATime,
  openHint,
  shortcutHint,
  supportsReferences,
  usesReference,
  repeats,
  referenceStep,
  modelSteps,
  planAgain,
  modelTool,
  validate,
  validateModel,
  mutates,
  nextLook,
  tool,
  maxSteps,
  maxRounds,
  longPause,
};
