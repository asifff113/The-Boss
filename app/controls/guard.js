const { startsRecording } = require("../recording");
const pauses = require("../pauses");
const { setTimeout: wait } = require("node:timers/promises");
const {
  controlMap,
  hints,
  hit,
  center,
  pressable,
  pointTarget,
  findLabel,
} = require("./map");
const {
  mutates,
  nextLook,
  referenceStep,
  usesReference,
} = require("../commands");
const { unsupported } = require("../window-only");
const { cost, named, needsHand } = require("./cost");
const { runsCommands, mayRepeat, sendsMore } = require("./runs");

const uncertain =
  "No visible change. Inspect the next image. Do not repeat this input or assume it worked.";
const uncertainClick =
  "No visible change near the click. Inspect the new image for effects elsewhere. Do not repeat the click or assume it worked.";
// Seeing its text gone and a button still there, an AI clicked that again. By
// then it stops the answer.
const wentOut =
  " This most likely sent it. Don’t send it again or click there, where a stop button can be now, unless the new image clearly shows the text still in the box.";
const nearby =
  "The window changed, but not near the click. Check in the new image whether the click did that before you decide what comes next.";
const elsewhere =
  "Something else may have the keyboard now. Inspect the new image before continuing.";
const changed =
  "The screen changed. Check the result in the new image before continuing.";
const safeKey =
  /^(?:tab|shift\+tab|escape|left|right|up|down|home|end|pageup|pagedown|primary\+[lfta=\-1-9]|ctrl\+(?:shift\+)?tab)$/i;

// A model cannot grant itself permission with a "confirmed" flag or a reply.
// Unknown targets get the same review as explicitly sensitive ones.
function centerButton(step, item) {
  return (
    step.action === "click" &&
    pressable(item) &&
    Math.abs(step.x - item.x) <= 1 &&
    Math.abs(step.y - item.y) <= 1
  );
}
// Only a plain click has a predictable effect on these controls. A selected
// radio button or tab stays selected. A toggle or submenu changes direction.
function expectedState(step, control) {
  if (step.action !== "click" || typeof control?.state !== "boolean")
    return null;
  if (["radio", "tab"].includes(control.role)) return true;
  if (["checkbox", "switch", "menuitem"].includes(control.role))
    return !control.state;
  return null;
}
function needsReview(step) {
  // A control's name comes from the active app and cannot establish intent.
  if (step.action.includes("click")) return true;
  if (step.action === "press") return !safeKey.test(step.text);
  return (
    ["record", "copy_region", "type"].includes(step.action) ||
    startsRecording(step)
  );
}
const notYet = (end) =>
  `Step ${end + 1} and later were not sent. A click needs a picture from after the last change. Inspect the new image and decide about the rest again.`;
function upToNextLook(steps) {
  const end = nextLook(steps);
  if (end === steps.length) return { steps };
  return { steps: steps.slice(0, end), note: notYet(end) };
}
// These leave everything else in a form where it is. A scroll, another key or an
// app that opens can put a lookalike in the same place.
const staysPut = ({ action, text, effect }) =>
  effect === "none" &&
  (["click", "type", "paste", "wait"].includes(action) ||
    (action === "press" &&
      /^(?:(?:shift\+)?tab|(?:primary|ctrl)\+a)$/i.test(String(text).trim())));
function signature({ action, x, y, dy, text }, item) {
  if (action.includes("click")) {
    if (!item) {
      return Number.isFinite(x) && Number.isFinite(y)
        ? { action, x, y }
        : JSON.stringify([action]);
    }
    return JSON.stringify([action, item.target.window, item.target.control.id]);
  }
  if (action === "scroll") return JSON.stringify([action, dy]);
  return JSON.stringify([action, text]);
}
function repeats(attempt, retry) {
  if (!retry || typeof retry !== "object" || typeof attempt !== "object")
    return attempt === retry;
  return (
    attempt.action === retry.action &&
    Math.abs(attempt.x - retry.x) < 5 &&
    Math.abs(attempt.y - retry.y) < 5
  );
}
const asClick = ({ x, y }) => ({ action: "click", x, y });
const stale = () => {
  throw Error("Paused · The target changed. Ask again.");
};
// The same window or control, but its picture changed before anything was sent.
// `area` is what had to look the same for keys, and `lively` means that the place
// never stands still. With `pressed`, only a key of theirs was in the way. See
// lookAgain.
const redrawn = (step, area = null, lively = false, pressed = false) => {
  const error = Error("Paused · The target changed. Ask again.");
  throw Object.assign(error, { redrawn: { step, area, lively, pressed } });
};
// The person tapped the screen or clicked. In the same window that's no reason
// to end the request, so the AI may look again. `partial` means that some of the
// text was typed already.
const tapped = (step, message, partial = false) =>
  Object.assign(Error(message), {
    redrawn: { step, area: null, lively: true, tapped: true, partial },
  });
const needsFocus =
  "Paused · Click the window on the shared screen, then carry on.";

// An answer this late may be about a control that wasn't chosen yet when the
// picture was taken.
const late = 400;
// How long a folder or an app that TB opened can take to come up.
const slowest = 15000;
const everything = { x: 0, y: 0, w: 1000, h: 1000 };
// Where a control or window is, in thousandths of the screen like a step.
const place = (box, bounds) =>
  box && {
    x: ((box.x - bounds.x) * 1000) / bounds.width,
    y: ((box.y - bounds.y) * 1000) / bounds.height,
    w: (box.width * 1000) / bounds.width,
    h: (box.height * 1000) / bounds.height,
  };
// Less than a thousandth is rounding.
const still = (a, b) =>
  !!a && !!b && ["x", "y", "w", "h"].every((k) => Math.abs(a[k] - b[k]) < 1);
// The part of `a` that can be seen inside `b`.
function overlap(a, b) {
  if (!a || !b) return null;
  const x = Math.max(a.x, b.x, 0),
    y = Math.max(a.y, b.y, 0);
  const w = Math.min(a.x + a.w, b.x + b.w, 1000) - x,
    h = Math.min(a.y + a.h, b.y + b.h, 1000) - y;
  return w > 0 && h > 0 ? { x, y, w, h } : null;
}
// An app on X11 can answer one time and not the next. X numbers its window.
const sameWindow = (a, b) =>
  ["window", "source"].some((k) => !!a[k] && a[k] === b[k]);
// An editor can name only the spot at its cursor instead of the whole box.
const tiny = (area) => !!area && (area.w < 10 || area.h < 6);
// What has to look the same before keys are sent: the control that gets them.
// Without one, its whole window. Null means the whole screen, which is also
// the answer when the system couldn't say. False means keys would now go
// somewhere else, so nothing may be sent.
function keyArea(seen, now, touched = false) {
  if (!seen || !now) return null;
  if (!sameWindow(seen, now)) return false;
  if (seen.field && now.field) {
    if (seen.field.id !== now.field.id || !still(seen.field, now.field))
      return false;
    const frame = seen.frame ?? everything;
    const area = overlap(seen.field, frame);
    // A browser can name the whole page for a moment, whichever box has the
    // keys. That says too little, so its window counts. So it does after the
    // person did something: the same box can now belong to another chat.
    // So does the spot at a cursor.
    if (
      !touched &&
      !tiny(area) &&
      (!area || area.w * area.h <= (frame.w * frame.h) / 2)
    )
      return { ...area, field: true };
  }
  if (!seen.frame || !now.frame) return null;
  return still(seen.frame, now.frame) && overlap(seen.frame, everything);
}
const contains = (box, { x, y }) =>
  x >= box.x && x < box.x + box.w && y >= box.y && y < box.y + box.h;
const within = (box) =>
  box.x >= 0 && box.y >= 0 && box.x + box.w <= 1000 && box.y + box.h <= 1000;
// Whether keys clearly go to another window or control than before.
const left = (from, to) =>
  !!from &&
  !!to &&
  (!sameWindow(from, to) ||
    (!!from.field && !!to.field && from.field.id !== to.field.id));
// A spreadsheet edits a cell in a box of its own, right on top of the cell.
const elsewhereNow = (from, to) =>
  left(from, to) && (!sameWindow(from, to) || !overlap(from.field, to.field));
// This many scrolls in a row can change what's there without a clear direction.
const mostUnclear = 5;
const keys = (step) => step.action === "type" || step.action === "press";
const kindOf = ({ action, text }) =>
  action === "press" ? "press " + String(text).trim().toLowerCase() : action;
// The AI on this computer can only send one step at a time.
const clickFirst = (step, oneStep) =>
  step.action === "press"
    ? "Which window has the keyboard is not known now, even if one looks active. Use a visible button instead of the keys, or click the box they are for first" +
      (oneStep ? ". Press them after that." : ", in the same call.")
    : "Which box has the keyboard is not known now, even if one looks selected. Click the box where the text belongs first" +
      (oneStep ? ". Type after that." : ", in the same call as the text.");

class Guard {
  constructor({
    access,
    scope,
    bounds,
    read,
    approve,
    patchMatches,
    leftText = (old, now, area) =>
      !patchMatches(old, now, { action: "type" }, area),
    smallChange = () => false,
    movement,
    scrollChanged,
    showLabel,
    // The words around a Run button, read on this computer, or null.
    readCommand = async () => null,
    delay = wait,
    reviewMode = () => "all",
    front = () => null,
    clicks = () => null,
    strokes = () => null,
    inFront = () => null,
    // The title of a window, read and compared on this computer only.
    titleOf = () => "",
    multiple = () => false,
    oneStep = () => false,
    area = bounds,
    windowFrame,
    windowAt,
    anyFrame,
    untouched = () => false,
    pressed = () => false,
    // Whether the empty desktop has the keyboard, where the system says so.
    onDesktop = () => false,
    // How late a picture of the screen can be, in milliseconds.
    lag = 0,
  }) {
    Object.assign(this, {
      access,
      scope,
      bounds,
      read,
      approve,
      patchMatches,
      leftText,
      smallChange,
      movement,
      scrollChanged,
      showLabel,
      readCommand,
      delay,
      reviewMode,
      front,
      clicks,
      strokes,
      inFront,
      titleOf,
      multiple,
      oneStep,
      area,
      windowFrame,
      windowAt,
      anyFrame,
      untouched,
      pressed,
      onDesktop,
      lag,
    });
    this.reset();
  }
  asks(step, item, kind, app) {
    // A numbered selection is chosen locally from a badge, so it always gets
    // the preview and one-time approval promised in SECURITY.md.
    if (item?.number != null) return true;
    const mode = this.reviewMode();
    // An AI may run a command that somebody asked for, but nobody can take
    // back what a wrong one does.
    if (mode === "never") return kind === "run" && runsCommands(app);
    // Ask when a mistake would pay, send, delete, move or record something.
    if (mode === "matters") return !!kind;
    return true;
  }
  reset(keepAccess = false, options) {
    this.controller?.abort();
    this.controller = new AbortController();
    this.capture = null;
    // A numbered selection spans two commands and needs the original AX references.
    if (!keepAccess) this.access.close(options);
    this.observation = this.retry = this.cached = this.attempt = null;
    this.retryPoint = this.found = null;
    // When TB last sent something in this request.
    this.sent = -Infinity;
    this.stalled = [];
    this.blocked = false;
    this.reason = null;
    this.hovered = this.aimed = this.newest = this.newestHands = null;
    this.sights = new Map();
    this.unverified = false;
    this.unverifiedClick = false;
    this.unverifiedLaunch = false;
    // How to tell from a later picture that the last step worked after all.
    this.awaited = null;
    // The app in which commands may run until this request is over.
    this.runs = null;
    // The browser window in which more may be sent until then.
    this.sends = null;
    this.lost = this.unseen = this.strayed = false;
    this.skipped = this.unplaced = this.answered = this.unfinished = false;
    this.looks = this.unclear = 0;
    // The way a page moved, and whether it then stopped there.
    this.moving = 0;
    this.atEnd = false;
    this.refused = 0;
    this.unmeasured = false;
    // Where TB's own click put the cursor, while nothing can have moved it.
    this.placed = null;
    // The text or key that still has to get through before that counts again.
    this.held = null;
    // Words typed for one request must never appear in a question about another.
    this.typed = null;
    this.typedBefore = false;
    this.backgroundWindow = this.backgroundAnchor = null;
    this.lastMap = null;
    this.concurrent = false;
  }
  get signal() {
    return this.controller.signal;
  }
  // Remember what TB typed and in which window, so “Send” can show the
  // exact words. A window that can't be identified leaves them out. So does
  // typing twice, because the last words may be only part of the message.
  wrote(text) {
    const app = this.front();
    const again = this.typedBefore;
    this.typedBefore = true;
    this.typed = null;
    if (!app || again) return;
    if (!this.observation?.map) this.map().catch(() => {});
    this.typed = {
      app: app.id,
      window: this.looked,
      text,
      at: performance.now(),
    };
  }
  // Whether a click goes to the window in front, and not to one beside it.
  async inside({ x, y }) {
    const frame = (await this.observation?.focus)?.frame;
    return (
      !!frame &&
      x >= frame.x &&
      y >= frame.y &&
      x < frame.x + frame.w &&
      y < frame.y + frame.h
    );
  }
  // Look again right before the question. The person may have moved to another
  // window of the same app since the last screen was read.
  async written(app, item) {
    const last = this.typed;
    if (!last || !app || last.app !== app.id) return "";
    if (performance.now() - last.at >= 3e5) return "";
    return (await this.inWindow(await last.window, item)) ? last.text : "";
  }
  async inWindow(window, item) {
    if (!window) return false;
    if (item) {
      if (item.target.window !== window) return false;
      const same = await this.access.run("matches", item.target);
      // The helper on Windows was too slow to say. It names windows the same
      // way when it tells where the keys go.
      if (same === "late") return (await this.focused())?.window === window;
      return same === true;
    }
    await this.map();
    return (await this.looked) === window;
  }
  // The work goes on, on another screen. What was seen on the old one says
  // nothing about it. A takeover, or a step that may not have worked, still counts.
  moved() {
    this.observation = this.cached = this.newest = this.capture = null;
    this.hovered = this.aimed = this.placed = null;
    this.backgroundWindow = this.backgroundAnchor = null;
    this.sights.clear();
    this.typed = this.looked = null;
  }
  // How often the person has clicked and pressed a key, and when that was
  // counted. Null if nobody counts.
  hands() {
    const at = performance.now();
    return {
      at,
      clicks: this.clicks() ?? null,
      strokes: this.strokes() ?? null,
    };
  }
  // A local name search must be able to rule out a second match. Only the
  // kind of search, never the requested words, goes to the desktop helper.
  map({
    at = this.backgroundAnchor,
    named = false,
    readOnly = false,
    signal: customSignal,
  } = {}) {
    const bounds = this.bounds();
    const { signal } = this;
    const aborted = () => signal.aborted || !!customSignal?.aborted;
    const snapshot = (async () => {
      if (!bounds) return null;
      if (!at && this.multiple()) {
        const away = await this.otherScreen();
        if (aborted() || away == null) return null;
        if (away)
          at = {
            x: Math.floor(bounds.x + bounds.width / 2),
            y: Math.floor(bounds.y + bounds.height / 2),
          };
      }
      if (this.scope?.active) {
        if (at) return null;
        await this.scope.verify();
        signal.throwIfAborted();
        customSignal?.throwIfAborted();
      }
      const found = await this.access.run("snapshot", { at, named });
      if (
        aborted() ||
        (this.scope?.active && !(await this.scope.snapshot(found)))
      )
        return null;
      if (aborted()) return null;
      if (at && found?.window && !readOnly) {
        this.backgroundWindow ??= found.window;
        if (this.backgroundWindow !== found.window) return null;
        this.backgroundAnchor = at;
      }
      return found;
    })();
    if (!readOnly)
      this.looked = snapshot.then(
        (s) => s?.window || "",
        () => "",
      );
    return snapshot.then((s) => {
      const truncated = !!(
        s &&
        (s.truncated ||
          (named && Array.isArray(s.controls) && s.controls.length > 512))
      );
      const items = bounds ? controlMap(s, bounds, named) : [];
      this.lastMap = {
        window: typeof s?.window === "string" ? s.window : "",
        truncated,
        available:
          !!s && typeof s.window === "string" && Array.isArray(s.controls),
      };
      if (at) for (const item of items) item.target.at = at;
      return items;
    });
  }
  // Whether the window with the keyboard is on another screen. True only if none
  // of it is on the shared one. Null if that isn't clear, and then nothing may
  // be sent. Windows and X11 can say at once where the window is. The place of
  // the box with the keys matters only for a window across two screens.
  async otherScreen() {
    const area = this.area();
    const known =
      this.windowFrame && area && place(await this.windowFrame(), area);
    if (known && (!overlap(known, everything) || within(known)))
      return !within(known);
    const { frame, field } = (await this.focused()) ?? {};
    const window =
      known ||
      frame ||
      (this.anyFrame && area && place(await this.anyFrame(), area));
    if (!window) return null;
    const shown = overlap(window, everything);
    if (!shown && !overlap(field, everything)) return true;
    if (field && !within(field)) return null;
    // As on a single screen, a little of a window can be out of view.
    return shown && 2 * shown.w * shown.h > window.w * window.h ? false : null;
  }
  // When the person types in another window, the only safe click is a native
  // press on a visible button outside that window. Never retarget a known
  // control. A second window can be visible beside the one with the keyboard.
  async backgroundButton(step, item, observation) {
    const { signal } = this;
    if (!observation || step.action !== "click" || step.x == null) stale();
    const { frame } = (await this.focused()) ?? {};
    signal.throwIfAborted();
    if (
      !frame ||
      (step.x >= frame.x &&
        step.x < frame.x + frame.w &&
        step.y >= frame.y &&
        step.y < frame.y + frame.h)
    )
      stale();
    if (!item && !this.backgroundWindow) {
      const bounds = this.bounds();
      if (!bounds) stale();
      const at = {
        x: Math.floor(bounds.x + (step.x * bounds.width) / 1000),
        y: Math.floor(bounds.y + (step.y * bounds.height) / 1000),
      };
      const controls = await this.map({ at });
      signal.throwIfAborted();
      item = hit(controls, step.x, step.y);
    }
    if (!centerButton(step, item)) throw Error(needsFocus);
    const { control, window } = item.target;
    this.backgroundWindow ??= window;
    if (this.backgroundWindow !== window) stale();
    item.target.at ??= {
      x: Math.floor(control.x + control.width / 2),
      y: Math.floor(control.y + control.height / 2),
    };
    this.backgroundAnchor = item.target.at;
    return item;
  }
  // Who would get a key now. Only an opaque ID and a place, never a name or text.
  async focused() {
    const bounds = this.access.focus && this.bounds();
    const hands = this.hands();
    const at =
      (bounds && (await this.access.focus())) ?? (await this.windowAt?.());
    // Hyprland measures a window on its own display. With a scale on X11, the
    // places of controls mean nothing, but a window is still known in pixels.
    const screen = at && (at.bounds ?? bounds ?? this.area());
    if (!screen) return null;
    const { window, source, field } = at;
    return {
      window,
      source,
      ...hands,
      frame: place(at.frame, screen),
      field: field && { id: field.id, ...place(field, screen) },
    };
  }
  // The same, for a picture that was just taken.
  async focusedIn(hands = this.hands()) {
    const { signal } = this;
    const asked = performance.now();
    const ask = () => this.focused().catch(() => null);
    let at = await ask();
    // Windows ends its reader on Stop, so a new one can still be starting.
    const starting = !at && this.access.warm?.(signal);
    if (starting && (await starting)) at = await ask();
    // A browser can name only its window the first time somebody asks. Another
    // window by then says nothing about this picture.
    for (let i = 0; i < 2 && at?.window && !at.field; i++) {
      await this.delay(80);
      if (signal.aborted) return null;
      const again = await ask();
      // What the person did since the first answer still counts.
      if (again?.window === at.window)
        at = { ...again, clicks: at.clicks, strokes: at.strokes };
    }
    if (signal.aborted) return null;
    if (!at || performance.now() - asked <= late) return at;
    // It still counts if the person did nothing meanwhile.
    const now = this.hands();
    if (
      ["clicks", "strokes"].some((k) => now[k] == null || now[k] !== hands[k])
    ) {
      // Nor does anyone know which window it was.
      if (starting) return null;
      at.field = null;
    }
    return at;
  }
  // Call this with each picture as soon as it's taken for a request. A model can
  // act on it seconds later, and by then somebody may have chosen another box.
  // Without an answer from that moment, the whole screen has to look the same.
  // `hands` is how often the person had clicked and pressed a key just before.
  saw(frame, hands) {
    const { sights } = this;
    if (frame) {
      this.newest = frame;
      this.newestHands = hands ?? null;
    }
    if (!frame || !this.access.focus || sights.has(frame)) return;
    const focus = this.focusedIn(hands).then((at) => {
      if (!at && sights.get(frame) === focus) sights.delete(frame);
      if (at) Object.assign(at, hands);
      return at;
    });
    sights.set(frame, focus);
    if (sights.size > 3) sights.delete(sights.keys().next().value);
  }
  // Bind the review to the exact control shown, even when several have
  // the same name. Never replace it with a new snapshot at this position.
  async select(item) {
    this.capture = null;
    const { signal } = this;
    if ((await this.access.run("matches", item.target)) !== true) stale();
    signal.throwIfAborted();
    const frame = await this.read();
    signal.throwIfAborted();
    if (!frame || hit([item], item.x, item.y) !== item) stale();
    this.observation = { frame, map: [item] };
  }
  async point(text) {
    const target = pointTarget(text);
    if (!target) return false;
    const { signal } = this;
    const item = findLabel(await this.map({ named: true }), target);
    if (
      !item ||
      signal.aborted ||
      (await this.access.run("matches", item.target)) !== true ||
      signal.aborted
    )
      return false;
    // The Windows hit test uses the center pixel, before rounding to the
    // public grid. A label needs only this location, never the control.
    const { x, y, width, height } = item.target.control;
    this.showLabel(
      {
        action: "label",
        text: target.label,
        x: item.x,
        y: item.y,
      },
      { x: Math.floor(x + width / 2), y: Math.floor(y + height / 2) },
    );
    return true;
  }
  // Start a read only for a command, never for idle live video. Without
  // permission to share labels, model inference starts without waiting for it.
  async observe(frame, share = false, { named = false } = {}) {
    this.capture = null;
    if (!frame) {
      this.observation = null;
      this.access.close();
      return "";
    }
    this.hovered = null;
    // The AI sees what became of its last steps, so it can tell how it went.
    if (frame === this.newest) {
      this.strayed = this.skipped = false;
      // It still has to hear about a step that changed nothing.
      if (this.lost) {
        this.lost = false;
        this.unverified = this.unseen;
        this.unverifiedClick &&= this.unseen;
      }
      this.notice(frame);
    }
    const current = (this.observation = {
      frame,
      map: this.map({ named }),
      focus: this.sights.get(frame) ?? null,
      hands: frame === this.newest ? this.newestHands : null,
      app: this.front()?.id,
      desktop: this.onDesktop(),
    });
    const capture = (this.capture = { observation: current, used: false });
    if (share !== true) {
      // An unshared map is speculative. Keep a rejection for its consumer
      // without letting a cancelled, unused lookup escape the session.
      current.map.catch(() => {});
      return "";
    }
    const controls = await current.map;
    if (
      this.observation !== current ||
      capture !== this.capture ||
      capture.used
    )
      return "";
    capture.refs = new Map();
    return hints(controls, capture.refs, { buttonsOnly: this.scope?.active });
  }
  // The connector keeps this closure locally alongside the pending model
  // response. Two identical images are still two separate observations.
  bind(frame, dispatch) {
    const { capture, signal } = this;
    if (!frame || capture?.observation.frame !== frame) stale();
    const check = () => {
      signal.throwIfAborted();
      if (this.capture !== capture) stale();
    };
    const target = (request, refs) => {
      const item = refs?.get(request.ref);
      if (!item) stale();
      const step = { action: "click", effect: request.effect, ...center(item) };
      return { item, step };
    };
    // Whether the call ended before anything in it was sent.
    const unsent = () => !!capture.unsent;
    const run = async (steps, region) => {
      check();
      if (capture.used || capture.observation !== this.observation) stale();
      capture.used = true;
      const { refs } = capture;
      capture.refs = null;
      const request = referenceStep(steps);
      if (request) {
        if (region) stale();
        const { item, step } = target(request, refs);
        if ((await this.access.run("matches", item.target)) !== true) stale();
        check();
        if (capture.observation !== this.observation) stale();
        // Use the regular click path for review, takeover and postconditions.
        // Carry the exact chosen control privately, outside the action data.
        capture.goal = { step, item };
        try {
          return await dispatch([step], check);
        } finally {
          capture.goal = null;
        }
      }
      const first = upToNextLook(steps);
      if (!first.note) return dispatch(first.steps, check, region);
      // What the AI saw when it planned all of this.
      const { frame, map, focus } = capture.observation;
      const said = [];
      let ran = 0;
      for (;;) {
        const part = upToNextLook(steps.slice(ran)).steps;
        capture.ran = steps.slice(0, ran);
        this.unfollowed = false;
        said.push(await dispatch(part, check, region));
        ran += part.length;
        check();
        // Steps that were skipped are for the AI to decide about again.
        if (capture.unsent || this.unfollowed) break;
        if (ran === steps.length) break;
        if (!(await this.follows(steps, ran, { frame, map, focus }))) {
          said.push(notYet(ran));
          break;
        }
        check();
      }
      return said.filter(Boolean).join(" ");
    };
    // The same click has a different ref on every image. Compare its point
    // locally for providers that suppress repeats, but dispatch the ref.
    run.forComparison = (steps) => {
      const request = referenceStep(steps);
      if (!request) return steps;
      check();
      if (capture.used || capture.observation !== this.observation) stale();
      return [target(request, capture.refs).step];
    };
    run.unsent = unsent;
    return run;
  }
  // Whether a later click of the same call can go ahead without another look by
  // the AI, such as the next box in a form. Everything has to be as the AI saw it:
  // the system confirms the very same control in the same window, and its place
  // looks the same. A click that could cost something always waits for a new
  // picture. `before` still makes every check that any other click gets.
  async follows(steps, ran, { frame, map, focus }) {
    const { signal } = this;
    const step = steps[ran];
    if (
      step.action !== "click" ||
      step.effect !== "none" ||
      step.x == null ||
      !steps.slice(0, ran).every(staysPut) ||
      this.scope?.active ||
      this.concurrent ||
      this.backgroundWindow ||
      this.strayed ||
      this.lost ||
      this.skipped ||
      this.unplaced ||
      this.unverified ||
      this.unverifiedClick
    )
      return false;
    const item = hit((await map) ?? [], step.x, step.y);
    signal.throwIfAborted();
    if (!item || cost(step, { item, app: this.front() }) !== null) return false;
    const from = await focus;
    const to = await this.focused();
    signal.throwIfAborted();
    if (
      !from?.frame ||
      !to?.frame ||
      !sameWindow(from, to) ||
      !still(from.frame, to.frame)
    )
      return false;
    if ((await this.access.run("matches", item.target)) !== true) return false;
    signal.throwIfAborted();
    const now = await this.read();
    signal.throwIfAborted();
    // The person can do something between two steps too. Where nobody counts
    // that, the AI looks again.
    const last = this.observation?.hands;
    const hands = this.hands();
    if (
      ["clicks", "strokes"].some(
        (k) => last?.[k] == null || last[k] !== hands[k],
      )
    )
      return false;
    return !!now && this.patchMatches(frame, now, step);
  }
  // An app can react after the time it was given. Its result still counts then.
  notice(frame) {
    const seen = !this.lost && this.awaited?.(frame);
    if (!seen || (seen === "elsewhere" && this.unverified)) return;
    this.awaited = this.reason = null;
    this.unverified = this.unverifiedClick = this.unseen = false;
    this.unmeasured = this.atEnd = false;
    // After a click or a key, something else can have changed meanwhile. Only
    // text or a scroll that is there for sure lets the AI do the same again.
    if (seen === "certain") {
      this.retry = null;
      this.stalled = [];
      this.unclear = 0;
    }
  }
  // Whether to ask the person if the last step worked. The AI saw what a scroll
  // changed before it finished, so its answer can stand.
  get doubtful() {
    const unclear = this.unmeasured && !this.lost;
    // A page that moved before and now doesn't is at its end.
    if (this.atEnd && !this.lost) return false;
    return (this.unverified && !unclear) || this.unverifiedClick;
  }
  // What to tell the AI about a step that wasn't sent, or null to pause.
  pastEnd(error) {
    if (!error?.past || this.signal.aborted) return null;
    this.refused++;
    this.blocked = false;
    if (error.past !== "scroll") {
      if (this.capture) this.capture.unsent = true;
      return "Not sent. The same click changed nothing the last time. Look at the new image. If a notice, a dialog or a menu is in the way, close it first. Otherwise try another way, such as the keyboard or the address bar.";
    }
    if (this.capture) this.capture.unsent = true;
    return "Not sent. The page didn’t move that way the last time, so it’s at its end, or the place to scroll is somewhere else. Go on with the next part of the request, such as a next page, or give x and y of another area.";
  }
  // Whether nothing shows yet for the last step.
  get uncertain() {
    return !!this.awaited && !this.lost;
  }
  // The AI can finish before an app reacts. Give it one more second before
  // saying that nobody can tell. This sends nothing.
  async late() {
    const { observation, signal } = this;
    const until = performance.now() + 1000;
    let last = null;
    while (this.uncertain) {
      const frame = await this.read();
      if (signal.aborted || observation !== this.observation) return;
      const seen = frame ? this.awaited(frame) : null;
      // The bar can still be fading out of one picture. A result stays.
      if (seen === "certain" || (seen && last)) this.notice(frame);
      last = seen;
      if (performance.now() >= until + (seen ? 200 : 0)) return;
      if (this.uncertain) await this.delay(seen ? 120 : 200);
    }
  }
  takeFrame() {
    const cached = this.cached;
    this.cached = null;
    if (!cached || performance.now() - cached.at >= 180) return null;
    return cached;
  }
  async before(
    step,
    check,
    { requireReview = false, background = false, onDispatch } = {},
  ) {
    const { signal, observation, capture } = this;
    this.cached = null;
    // What an earlier step knew about the person's clicks is out of date.
    this.aimed = null;
    signal.throwIfAborted();
    if (usesReference(step)) stale();
    if (
      (this.skipped || (this.unverified && !observation?.map)) &&
      mutates(step)
    )
      throw Error("Paused · Waiting for a new screen.");
    // The person clicked after TB's last input, and nobody has looked at
    // where the keys would go now.
    if (this.strayed && keys(step))
      throw tapped(step, "Paused · Waiting for a new screen.");
    this.answered = false;
    // The click that should have chosen where they go wasn't sent, or nobody
    // knows who has the keyboard and the screen changed.
    if (this.unplaced && keys(step) && needsReview(step)) redrawn(step);
    const click = step.action.includes("click");
    let item =
      click && step.x != null && observation
        ? hit(await (observation.map ??= this.map()), step.x, step.y)
        : null;
    // What Windows named at this point when the last try found something else.
    const { found } = this;
    this.found = null;
    if (found && Math.hypot(found.x - step.x, found.y - step.y) < 5)
      item = found.item;
    signal.throwIfAborted();
    const goal = capture?.goal;
    if (
      goal &&
      (capture !== this.capture || goal.step !== step || goal.item !== item)
    )
      stale();
    if (
      click &&
      this.scope?.active &&
      (!centerButton(step, item) || background)
    )
      throw Error(unsupported);
    if (background) {
      // No global pointer fallback, even if the helper times out. A person
      // may have switched apps since the picture, so bind that same button
      // to its original window and hit-test it again without raising it.
      item = await this.backgroundButton(step, item, observation);
      signal.throwIfAborted();
    } else if (item?.target.at) stale();
    if (mutates(step)) {
      this.attempt = signature(step, item);
      // A redraw can also replace the control at the same point.
      if (
        this.retryPoint &&
        (repeats(this.attempt, this.retry) ||
          repeats(signature(step), this.retryPoint))
      )
        stale();
      // Changing a scroll amount, alternating two buttons or asking for
      // a different reference must not replay an unconfirmed input.
      const stalled = this.stalled.some(
        ({ attempt, point, action, direction }) =>
          (action === "type" && step.action === "type") ||
          (action === "scroll" &&
            step.action === "scroll" &&
            direction === Math.sign(step.dy)) ||
          repeats(this.attempt, attempt) ||
          (point && repeats(signature(step), point)),
      );
      if (
        repeats(this.attempt, this.retry) ||
        stalled ||
        this.stalled.length >= 3
      ) {
        const error = Error("Paused · That action had no visible effect.");
        // Scrolling on at the end of a page is a common mistake, and a notice can
        // lie over a button. This isn't sent, so the AI can try something else.
        // See pastEnd.
        const mild =
          step.action === "scroll" || (click && step.effect === "none");
        if (mild && this.refused < 3) error.past = step.action;
        this.blocked = true;
        throw error;
      }
    }
    const review = needsReview(step, item);
    if (step.action === "move" && step.x != null && observation) {
      const now = await this.read();
      signal.throwIfAborted();
      return {
        hover: this.patchMatches(observation.frame, now, asClick(step)),
      };
    }
    const recheck = requireReview && observation?.recheckConditions;
    if (!click && !review) {
      pauses.note("step", { action: step.action, effect: step.effect });
      // Even a scroll can follow a condition that changed during resolution.
      if (recheck) await recheck();
      signal.throwIfAborted();
      return {};
    }
    await check();
    const frame =
      (click && this.hoverFrame(step)) ||
      (observation?.frame ?? (await this.read()));
    signal.throwIfAborted();
    if (!frame) stale();
    this.aimed = null;
    const seen = keys(step)
      ? await (observation ? observation.focus : this.focusedIn())
      : null;
    signal.throwIfAborted();
    if (!observation && !this.observation)
      this.observation = { frame, map: null, focus: seen };
    // A saved sequence can outlive the connection for which someone
    // reduced model prompts. Always review its sensitive steps.
    let app = review && !background ? this.front() : null;
    let kind = review ? cost(step, { item, app }) : null;
    // While the keyboard moves between two apps, Windows names none for a moment.
    // That's no reason to ask about a key.
    for (let i = 0; i < 4 && kind === "unknown" && !app && keys(step); i++) {
      await this.delay(40);
      signal.throwIfAborted();
      app = this.front();
      kind = cost(step, { item, app });
    }
    // Clicking Allow, or pressing its shortcut, is the person's doing too, but
    // it changes nothing else. A long text takes a few presses.
    let allowed;
    const plain = !requireReview && item?.number == null;
    const again = plain && kind === "run" && click && runsCommands(app);
    const window = plain && kind === "send" ? this.inFront() : null;
    const more =
      !!window &&
      (step.action === "press" ||
        (step.action === "click" && (await this.inside(step)))) &&
      sendsMore(app, item, this.titleOf(window));
    signal.throwIfAborted();
    let asking = review && (requireReview || this.asks(step, item, kind, app));
    if (asking && again && this.runs === app.id) {
      asking = !mayRepeat(
        await this.readCommand(step, signal).catch(() => null),
      );
      signal.throwIfAborted();
      if (this.front()?.id !== app.id) stale();
    }
    if (asking && more && this.sends === window) asking = false;
    if (asking) {
      const typed = this.typed;
      const words = await this.written(app, item);
      signal.throwIfAborted();
      const proposal = {
        step,
        item,
        frame,
        signal,
        kind,
        app,
        words,
        hand: needsHand(step, kind),
        ...((again || more) && { again: true }),
      };
      const answer = await this.approve(proposal);
      if (!answer) throw Error("Action cancelled");
      allowed = answer;
      if (again && answer.again) this.runs = app.id;
      if (more && answer.again) this.sends = window;
      this.answered = true;
      signal.throwIfAborted();
      await this.delay(85);
      signal.throwIfAborted();
      await check(true);
      // The question was about this app. Never answer it in another one.
      if (app && this.front()?.id !== app.id) stale();
      // It also quoted words from one window, so the key must go to that one.
      if (words && !(await this.inWindow(await typed.window, item))) stale();
      signal.throwIfAborted();
    }
    pauses.note("step", {
      action: step.action,
      effect: step.effect,
      role: item?.role ?? "unnamed",
      state: item?.target.control.state,
      kind,
      // What the button says by its name, never the name itself.
      says: named(item?.name),
      stops: /^stop\b/i.test(item?.name ?? ""),
      asked: !!allowed,
      app: app?.id,
    });
    const before = { frame, target: item?.target };
    if (kind && onDispatch) before.dispatch = () => onDispatch(kind);
    before.place = {
      check,
      box: item && { x: item.left, y: item.top, w: item.w, h: item.h },
      ordinary: kind === null,
      background,
      // A number or a workflow stands for one exact control.
      exact: requireReview || item?.number != null,
    };
    if (!allowed && !background && item && step.action === "click")
      before.watch = this.watchClick(check, step);
    // A target must still look as it did in the proposal after confirmation.
    // This also protects unlabelled controls and apps with no accessibility API.
    // The bar and the question can still be in the first picture after it closed,
    // so look again for a moment. A change that stays still stops the step.
    let quiet,
      late = 0;
    for (let looks = allowed ? 4 : 1; ;) {
      const now = await this.read();
      signal.throwIfAborted();
      let area = null;
      if (seen) {
        let at = await this.focused();
        // An app that is busy can fail to answer for a moment. Only reading.
        for (let i = 0; i < 2 && !at; i++) {
          await this.delay(50);
          signal.throwIfAborted();
          at = await this.focused();
        }
        signal.throwIfAborted();
        // Where nobody counts, such as on Linux, it may have happened.
        const did = (what) =>
          at?.[what] == null ||
          seen[what] == null ||
          at[what] - seen[what] > (allowed?.[what] ?? 0);
        const touched = did("clicks") || did("strokes");
        area = keyArea(seen, at, touched);
        if (area === false) {
          if (did("clicks") && !did("strokes"))
            throw tapped(step, "Paused · The target changed. Ask again.");
          stale();
        }
        // They can go on to another box that looks the same. If the app doesn't
        // name it, X11 can still tell that they pressed something after TB.
        const { placed } = this;
        const unnamed = !(seen.field && at?.field);
        if (placed && !allowed && unnamed && (await this.pressed(placed.at)))
          redrawn(step, area, true, true);
        signal.throwIfAborted();
        // X11 doesn't count, but it can tell that nobody did anything. Then the
        // box itself is enough, as it is where clicks are counted.
        if (
          area &&
          !area.field &&
          at.clicks == null &&
          seen.field &&
          !this.patchMatches(frame, now, step, area) &&
          // Once somebody did something, that stays so.
          quiet !== false
        ) {
          quiet = await this.quietSince(seen.at);
          if (quiet === null && late++ < 3) {
            await check();
            continue;
          }
          if (quiet) area = keyArea(seen, at);
        }
        this.aimed = at;
      }
      const same =
        this.patchMatches(frame, now, step, area) ||
        (await this.lively(before, step, now, area));
      if (same) break;
      if (same === null) looks = 1;
      if (!--looks) {
        if (await this.painted(before, step)) break;
        if (!(await this.watchPlace(before, step, area)))
          redrawn(step, area, !!before.place?.movement);
        // Everything above counts again after that. Something can pass right
        // over the place, such as snow, so look a few times.
        looks = 4;
        continue;
      }
      await this.delay(100);
      signal.throwIfAborted();
      await check();
    }
    if (recheck) {
      await recheck();
      signal.throwIfAborted();
    }
    // An activation can itself change focus. Watch the original window up to
    // the helper's last check before sending, not while waiting for the reply.
    const verify = () => (before.verify ?? check)();
    await verify();
    // A referenced control must still answer after review. Only controls
    // without a native press use a pointer, with one last identity check
    // after any cursor movement. Pixels alone are never enough here.
    if (goal) {
      const confirm = async () => {
        if ((await this.access.run("matches", item.target)) !== true) stale();
        await verify();
        signal.throwIfAborted();
      };
      if (centerButton(step, item)) await confirm();
      else
        before.confirm = async (place) => {
          const { x, y, width, height } = item.target.control;
          if (!(
            place?.x >= x &&
            place.x < x + width &&
            place.y >= y &&
            place.y < y + height
          ))
            stale();
          await verify();
          await confirm();
        };
    }
    if (!item) {
      // A matching patch is insufficient when a different window has
      // identical pixels. Keep the original window for the final hit check.
      const focus = click && (await observation?.focus);
      signal.throwIfAborted();
      return focus ? { ...before, focus } : before;
    }
    if (centerButton(step, item)) {
      // Native activation can await a slow app. Preserve takeover while it runs.
      let paused,
        polling = false,
        finished = false;
      const poll = setInterval(async () => {
        if (polling || finished) return;
        polling = true;
        try {
          await check();
        } catch (error) {
          if (!finished && !signal.aborted && !paused) {
            paused = error;
            this.access.close();
          }
        } finally {
          polling = false;
        }
      }, 35);
      let ok;
      const hands = this.hands();
      // The helper asks right before it presses, and only says that it failed.
      let refused;
      const last = async () => {
        try {
          return await verify();
        } catch (error) {
          refused = error;
          throw error;
        }
      };
      try {
        // A native helper can change the app before it acknowledges the press.
        before.dispatch?.();
        ok = await this.access.run("press", { ...item.target, check: last });
      } finally {
        finished = true;
        clearInterval(poll);
      }
      if (paused) throw paused;
      signal.throwIfAborted();
      if (refused) throw refused;
      // Only a foreground button can fall back to the real pointer, and
      // only if the helper confirms it didn't send anything.
      if (goal && (ok === "unsent" || ok === "pointer")) stale();
      if (background && (ok === "unsent" || ok === "pointer"))
        throw Error(needsFocus);
      // A Windows button without InvokePattern was positively identified.
      // Require the same control again at the final pointer check. A slow
      // helper and a matching picture alone cannot substitute for that answer.
      if (ok === "pointer") {
        const watch = before.watch ?? this.watchClick(check, step);
        if (!watch) stale();
        return { ...before, verify: watch };
      }
      if (ok === "unsent" && before.verify) redrawn(step);
      if (ok === "unsent") return { ...before, unanswered: true };
      // It confirmed that nothing was pressed, because the button or its window
      // changed. The AI decides again from a new picture, a few times at most.
      if (ok === "changed") {
        if (goal || background) stale();
        // If only its ID is new, the pointer can click it, with every check of
        // such a click still to come.
        const watch = before.watch ?? this.watchClick(check, step);
        if (
          watch &&
          ((await this.alike(before)) || (await this.beneath(before, step)))
        )
          return { ...before, verify: watch };
        redrawn(step);
      }
      // Never send a second click. If the app was asked but hasn't answered, the
      // screen tells whether it worked, as after a click with the pointer.
      if (ok !== true && ok !== "sent")
        throw Error(
          "Paused · Couldn’t confirm this button. No second click was sent.",
        );
      return { pressed: true, hands };
    }
    return before;
  }
  // Only Windows can identify the foreground window synchronously and count
  // both kinds of input. Movement of the person's own pointer is harmless.
  watchClick(check, step) {
    const window = this.inFront();
    if (!window) return;
    const { signal, observation } = this;
    const { clicks, strokes } = this.hands();
    if (clicks == null || strokes == null) return;
    return async () => {
      signal.throwIfAborted();
      await check();
      signal.throwIfAborted();
      if (this.observation !== observation) stale();
      // Nothing was clicked. lookAgain makes sure that they are still in this
      // window, and a click of theirs there only calls for a new picture.
      if (
        this.inFront() !== window ||
        this.clicks() !== clicks ||
        this.strokes() !== strokes
      )
        redrawn(step);
    };
  }
  // Whether this is still the control that the AI saw. Some web apps rebuild
  // their menus all the time, and then the same entry gets a new ID on every
  // look. The rest of it counts then: its window, name, kind and place. The
  // caller still compares its picture. Without the ID, nobody could tell later
  // whether a switch moved, so that stays strict, and so does a named reference.
  async known(before, step) {
    const { target } = before;
    const same = await this.access.run("matches", target);
    this.signal.throwIfAborted();
    if (same === true || same === "late") return same;
    return (await this.alike(before)) || this.beneath(before, step);
  }
  // A menu can open over a list, and the app can take a while to say so. Then the
  // map still names what lies below, which can never match. Ask what is there
  // now. The picture still has to be the one that the AI saw, as for a control
  // that the app doesn't name. If a mistake could cost something, nothing is
  // clicked: the AI looks again, and the next try goes by the right name.
  async beneath(before, step) {
    const { target, place } = before;
    const bounds = this.bounds();
    if (!this.replaceable(before) || !bounds || step.x == null) return false;
    // Someone allowed exactly what they saw.
    if (this.answered) return false;
    const seen = await this.access.run("at", {
      window: target.window,
      point: {
        x: Math.floor(bounds.x + (step.x * bounds.width) / 1000),
        y: Math.floor(bounds.y + (step.y * bounds.height) / 1000),
      },
    });
    this.signal.throwIfAborted();
    if (!seen) return false;
    const item = hit(controlMap(seen, bounds), step.x, step.y);
    // Something is there, but not where or what anybody could tell.
    if (!item && seen.controls.length) return false;
    const costs = cost(step, { item, app: this.front() }) !== null;
    if (
      !place.ordinary ||
      costs ||
      typeof item?.target.control.state === "boolean"
    ) {
      if (item) this.found = { x: step.x, y: step.y, item };
      return false;
    }
    before.target = item?.target;
    place.box = item && { x: item.left, y: item.top, w: item.w, h: item.h };
    this.attempt = signature(step, item);
    return true;
  }
  // Whether this click stands for a place in the picture, not for one exact
  // control.
  replaceable({ place, confirm }) {
    return (
      !!place &&
      !place.exact &&
      !place.background &&
      !confirm &&
      !this.capture?.goal
    );
  }
  async alike(before) {
    const { target } = before;
    if (!this.replaceable(before) || typeof target.control.state === "boolean")
      return false;
    const same = await this.access.run("matches", { ...target, alike: true });
    this.signal.throwIfAborted();
    return (before.anew = same === true);
  }
  // The same button can now belong to another row, whose name is far beside it.
  // If a mistake would cost something, the whole row has to look the same.
  sameRow({ anew, frame, place }, now, step) {
    if (!anew || (place.ordinary && !this.answered)) return true;
    const h = 60;
    const row = { x: 0, y: step.y - h / 2, w: 1000, h };
    return this.patchMatches(frame, now, step, row);
  }
  // An icon can briefly redraw while a typed or spoken request is pending.
  // Take at most one extra look across both pre-click checks. Never change the
  // reference picture or accept a late answer about the original control.
  async painted(before, step) {
    const { watch, frame } = before;
    if (!watch || before.verify) return false;
    before.verify = watch;
    await watch();
    await this.delay(100 + this.lag);
    await watch();
    if ((await this.known(before, step)) !== true) redrawn(step);
    await watch();
    const now = await this.read();
    await watch();
    return this.patchMatches(frame, now, step);
  }
  // A game, a video or a lively page never stands still, so its picture can't
  // stay the same. Watch the place for a moment to tell that from a change, such
  // as a notification. Only once for each step, and nothing is sent meanwhile.
  async watchPlace(before, step, area) {
    const { place } = before;
    if (!this.movement || !place || place.movement !== undefined) return false;
    place.movement = null;
    const { signal } = this;
    let compare;
    if (!keys(step)) compare = this.movement(step, null, place.box);
    else if (area?.field) compare = this.movement(step, area, area);
    else {
      // A whole window says too little about where the keys go. If TB just
      // clicked in it, they go there, as long as nobody did anything since.
      const at = this.placed;
      if (!area || !at || !contains(area, at)) return false;
      place.clicked = at;
      compare = this.movement(asClick(at), null, null);
    }
    let found;
    for (let i = 0; found === undefined; i++) {
      if (i) await this.delay(100);
      signal.throwIfAborted();
      await (before.verify ?? place.check)();
      const frame = await this.read();
      signal.throwIfAborted();
      found = compare(frame);
    }
    place.movement = found;
    return !!place.movement;
  }
  // Whether the step can go ahead on such a place. The control or the box has to
  // look the same, or what's right at the pointer if the app names neither. If a
  // mistake would cost something, so does all around it that stands still.
  // A button that glows never looks the same. Then the app has to confirm that
  // it's still this one, and only an ordinary click may follow. Null means that
  // looking again can't help.
  async lively(before, step, now, area) {
    const { frame, target, place } = before;
    const { movement, ordinary, background, clicked } = place ?? {};
    if (!movement || (keys(step) && !(clicked ? area : area?.field)))
      return false;
    if (!ordinary && !movement.rest(frame, now)) return false;
    const known = keys(step) ? !clicked : target && step.action === "click";
    if (
      !movement.spot(frame, now) &&
      !(movement.itself && ordinary && known && !background)
    )
      return false;
    if (clicked) {
      const quiet = await this.quietSince(clicked.at);
      return quiet === null ? false : quiet || null;
    }
    if (!target) return true;
    const same = await this.access.run("matches", target);
    this.signal.throwIfAborted();
    return same === true || null;
  }
  // Whether nobody did anything since then. X11 can need up to a second to tell,
  // and the last picture is old by then. Null means to look again and ask again.
  async quietSince(since) {
    const from = performance.now();
    const quiet = await this.untouched(since);
    this.signal.throwIfAborted();
    return !!quiet && (performance.now() - from < 50 || null);
  }
  // Something else was drawn while the AI was thinking, such as a notification
  // or the rest of a page. The step wasn't sent, so the AI can decide again from
  // a new picture, with every check from the start. That's not a second try of
  // an input. Wait until the place is calm, because a video never is. Null means
  // that the request pauses, as it does for any other reason. `ran` has the
  // steps of this call that came before.
  async lookAgain(error, ran = []) {
    const { signal, capture, observation } = this;
    // Earlier parts of the same call ran as well.
    if (capture?.ran) ran = [...capture.ran, ...ran];
    const { step, area, lively, pressed, partial } = error?.redrawn ?? {};
    let tap = !!error?.redrawn?.tapped;
    if (
      !step ||
      !observation ||
      this.looks >= 2 ||
      // Someone allowed exactly what they saw.
      this.answered ||
      capture?.goal ||
      this.scope?.active
    )
      return null;
    signal.throwIfAborted();
    const seen = await observation.focus;
    // After a key of theirs, the AI has to click the box again. That's fine as
    // long as they are still in that window and haven't moved the mouse either.
    const stayed = async () => {
      if (!pressed) {
        if (await this.stayed(step, seen, observation)) return true;
        if (this.arose(step, observation)) return true;
        // A tap in the same window. The AI has to click the box again first.
        if (!keys(step) || !(await this.onlyTapped(seen))) return false;
        return (tap = true);
      }
      const now = await this.focused();
      if (!seen || !now || !sameWindow(seen, now)) return false;
      return this.pressed(this.placed.at);
    };
    // A tap takes a moment to bring another window forward.
    if (tap) await this.delay(150);
    signal.throwIfAborted();
    // The first answer can take a while on X11. That's no time for the screen.
    const here = await stayed();
    pauses.note("stayed", { here, desktop: observation.desktop });
    if (!here) return null;
    signal.throwIfAborted();
    // A browser tab that slept can take a few seconds to draw its page. A text
    // compares a whole window, and one with a video in it never gets calm.
    const [patience, most] = keys(step) ? [1200, 10] : [4000, 40];
    const until = performance.now() + patience;
    // Nothing moved if only the click is missing, and a game never gets calm.
    let calm = lively || (this.unplaced && keys(step));
    let frame = !calm && (await this.read());
    for (let i = 0; !calm; i++) {
      if (i > most || performance.now() >= until) return null;
      await this.delay(100);
      signal.throwIfAborted();
      const last = frame;
      frame = await this.read();
      signal.throwIfAborted();
      if (!(await stayed())) return null;
      calm = this.patchMatches(last, frame, step, area);
    }
    // Once more, because they can do something at any time.
    if (!(await stayed())) return null;
    signal.throwIfAborted();
    this.looks++;
    if (keys(step)) this.held = kindOf(step);
    this.skipped = this.unfinished = this.unfollowed = true;
    this.unplaced ||=
      pressed || tap || step.action.includes("click") || (keys(step) && !area);
    // Then the AI has to click the box again, also if it was selected already and
    // that click showed nothing. A button that the app names is remembered by its
    // name, and stays refused.
    if (keys(step) && this.unplaced) {
      const unnamed = (attempt) => !!attempt && typeof attempt === "object";
      if (unnamed(this.retry)) this.retry = null;
      this.stalled = this.stalled.filter(({ attempt }) => !unnamed(attempt));
    }
    // Only a picture from after this counts.
    this.newest = this.cached = null;
    // The AI may answer with the same call. That's no repeat if nothing in it
    // ran, or only the click that it needs again.
    if (capture)
      capture.unsent =
        !partial &&
        ran.every(
          (s) => !mutates(s) || (this.unplaced && s.action.includes("click")),
        );
    const count = ran.length;
    return [
      count && `Only the first ${count > 1 ? count + " steps" : "step"} ran.`,
      partial
        ? "The person tapped or clicked while TB was typing, so the text may be there only in part. Remaining actions were skipped. That is no reason to stop. Inspect the new image, make sure it is still the right place, such as the same chat, and add only what is missing."
        : tap
          ? "The person tapped or clicked, so the next step was not sent. Remaining actions were skipped. That is no reason to stop. Inspect the new image, make sure it is still the right place, such as the same chat, and decide again."
          : "The screen changed before the next step, so it was not sent. Remaining actions were skipped. Inspect the new image and decide again.",
      this.unplaced && clickFirst(step, this.oneStep()),
      count &&
        `${this.unplaced ? "Apart from that click, do" : "Do"} not repeat a step that ran.`,
    ]
      .filter(Boolean)
      .join(" ");
  }
  // Whether the person is still where they were when that picture was taken, as
  // far as the system says. They may click elsewhere in the same window while
  // TB clicks, but text could follow them into another chat.
  async stayed(step, seen, { hands, app }) {
    // An app that is busy can fail to name its window for that picture.
    if (!seen)
      return this.front()?.id === app && this.idle(hands, this.hands());
    const now = await this.focused();
    // It can also be too busy later. For a click, it's enough that the same app
    // is in front and nobody did anything.
    if (!now && !keys(step) && hands?.clicks != null)
      return this.front()?.id === app && this.idle(hands, this.hands());
    if (!now) return this.untouched(hands?.at ?? -Infinity);
    if (!sameWindow(seen, now)) return false;
    if (!keys(step)) return true;
    if (keyArea(seen, now) === false) return false;
    return this.idle({ ...seen, at: hands?.at }, now);
  }
  // Whether another window came up without them, such as a folder that TB opened
  // and that took a while. It can also open over the desktop. Before a click,
  // that's no reason to end the request: nothing was sent, and the AI decides
  // from a picture of it. Only where the system counts what they do.
  arose(step, { hands, desktop }) {
    if (!step.action.includes("click") || hands?.clicks == null) return false;
    if (!desktop && performance.now() - this.sent > slowest) return false;
    const now = this.hands();
    return hands.clicks === now.clicks && hands.strokes === now.strokes;
  }
  // Whether they only clicked or tapped in the window that was in use, and typed
  // nothing. Where nobody counts, that isn't known.
  async onlyTapped(seen) {
    const now = await this.focused();
    return (
      !!seen &&
      !!now &&
      sameWindow(seen, now) &&
      [seen, now].every((at) => at.clicks != null && at.strokes != null) &&
      seen.strokes === now.strokes &&
      seen.clicks !== now.clicks
    );
  }
  // Whether nobody clicked or pressed a key from one count to the next. Where
  // nobody counts, the system may still tell.
  idle(from, to) {
    if ([from, to].some((at) => at?.clicks == null || at.strokes == null))
      return this.untouched(from?.at ?? -Infinity);
    return from.clicks === to.clicks && from.strokes === to.strokes;
  }
  // Typing takes a while, and by clicking the person can choose another box, or
  // another chat in the same one. Call this before each part of the text. A page
  // that moves on by itself, such as to the next box of a code, is fine.
  stays(step) {
    const seen = this.aimed?.clicks ?? this.clicks();
    return () => {
      if (seen != null && this.clicks() !== seen)
        throw tapped(step, "Paused · You took control", true);
    };
  }
  // TB just brought the window at this place forward. That can uncover more
  // of it, so an ordinary click compares only what's right at the pointer. If
  // that changed as well, the AI can look again: this window is in use now.
  async cameForward(before, step) {
    const focus = await this.focused();
    this.signal.throwIfAborted();
    if (this.observation) this.observation.focus = focus;
    let area = null;
    if (before.place?.ordinary && step.x != null) {
      const { width, height } = this.bounds();
      const w = (40 * 1000) / width,
        h = (24 * 1000) / height;
      area = { x: step.x - w / 2, y: step.y - h / 2, w, h };
    }
    await this.recheck({ ...before, focus: null }, step, area);
  }
  async recheck(before, step, area) {
    const { target, frame, unanswered } = before;
    const { signal } = this;
    if (before.verify) await before.verify();
    const same =
      target && (unanswered ? "late" : await this.known(before, step));
    signal.throwIfAborted();
    if (same === "late") {
      // Pixels alone can't confirm a control after a redraw or tell whether
      // a toggle changed while the person was considering the click.
      if (
        before.confirm ||
        before.verify ||
        typeof target.control.state === "boolean"
      )
        redrawn(step);
      // The helper on Windows was too slow to say, which happens on a slow
      // computer. Then the picture decides, as it does for a control without a
      // name, and the button's window must still be the one with the keyboard.
      const at = await this.focused();
      signal.throwIfAborted();
      if (at?.window !== target.window) redrawn(step);
      // Apps draw their menus anew all the time, and then the same entry is another
      // control. Nothing was clicked, so the AI may decide again. lookAgain makes
      // sure that they are still in this window.
    } else if (target && same !== true) redrawn(step);
    const now = await this.read();
    signal.throwIfAborted();
    if (!this.sameRow(before, now, step)) redrawn(step);
    if (
      !this.patchMatches(frame, now, step, area) &&
      !(await this.lively(before, step, now))
    ) {
      if (same === "late") stale();
      if (!(await this.painted(before, step))) {
        await this.watchPlace(before, step);
        let fine = false;
        for (let i = 0; i < 4 && before.place?.movement; i++) {
          if (i) await this.delay(100);
          signal.throwIfAborted();
          await (before.verify ?? before.place.check)();
          const again = await this.read();
          signal.throwIfAborted();
          fine = await this.lively(before, step, again);
          if (fine !== false) break;
        }
        if (!fine) redrawn(step, null, !!before.place?.movement);
      }
    }
    if (before.focus) {
      const current = await this.focused();
      signal.throwIfAborted();
      // A page that is loading can be too busy to say. lookAgain asks again.
      if (!current || !sameWindow(current, before.focus)) redrawn(step);
      if (
        (current.frame || before.focus.frame) &&
        !still(current.frame, before.focus.frame)
      )
        redrawn(step);
    }
    if (before.verify) await before.verify();
  }
  // A button can light up under the pointer that TB itself put there. The
  // spot looked the same right before, so its new look is what a click there
  // compares with. Everywhere else the earlier picture still counts.
  async hover(step, { hover } = {}) {
    if (!hover) return;
    const { signal } = this;
    let frame;
    for (let i = 0; i < 4; i++) {
      const last = frame;
      frame = await this.read();
      signal.throwIfAborted();
      if (last && this.patchMatches(last, frame, asClick(step))) break;
      await this.delay(100);
      signal.throwIfAborted();
    }
    this.hovered = { x: step.x, y: step.y, frame };
  }
  hoverFrame({ x, y }) {
    const at = this.hovered;
    return at && Math.abs(at.x - x) < 5 && Math.abs(at.y - y) < 5
      ? at.frame
      : null;
  }
  // `arrived` means the pointer was on the target when the click went out. Then
  // an unchanged picture doesn't stop what follows, such as typing into the box
  // that was clicked. The same click still can't be sent again, unless the rest
  // of its window shows an effect.
  // `handed` means the app itself was asked to press the button. That's as good
  // for the last step, but what follows needs to see a result.
  // `more` is the step that comes next, if there is one.
  // `hand` tells how often the person had clicked and pressed a key when TB
  // sent its input, how many of each that input added, whether keys follow,
  // which window was in front, if the system says so right away, and whether the
  // app was there.
  // `still` tells whether nobody touched the shared mouse or the keyboard since,
  // where nobody counts. False means that they moved the mouse, "used" that they
  // pressed something, and null that nobody can tell.
  async after(
    step,
    more,
    {
      arrived = false,
      handed = false,
      settle = false,
      hand,
      target,
      checkTakeover,
      still,
      verified,
    } = {},
  ) {
    if (!mutates(step)) return "";
    this.sent = performance.now();
    this.newest = null;
    this.unfinished = false;
    const done = hand?.at ?? performance.now();
    const { placed } = this;
    this.placed = null;
    // They choose where the next keys go.
    if (step.action.includes("click") || step.action === "open")
      this.unplaced = false;
    // Any other input can send the words or open another conversation.
    if (!["type", "scroll"].includes(step.action)) this.typed = null;
    const { signal, observation } = this;
    const earlier = this.hoverFrame(step) || observation?.frame;
    this.hovered = null;
    if (!observation) return "";
    let hands;
    const next = async () => {
      if (checkTakeover) await checkTakeover();
      signal.throwIfAborted();
      hands = this.hands();
      const frame = await this.read();
      signal.throwIfAborted();
      if (checkTakeover) {
        await checkTakeover();
        signal.throwIfAborted();
      }
      if (!frame) throw Error("No current screen. Paused.");
      return frame;
    };
    const local =
      step.action.includes("click") &&
      Number.isFinite(step.x) &&
      Number.isFinite(step.y);
    const scrolling =
      step.action === "scroll" && this.scrollChanged && hand?.scroll;
    let field = step.action === "type" && this.aimed?.field;
    if (field) {
      const frame = this.aimed.frame || everything;
      field = overlap(field, frame);
      // The text goes on from there, so look for it in the whole window.
      if (tiny(field)) field = overlap(frame, everything);
    }
    // Null if much changed where it scrolled, but nobody can tell how far.
    let scrolled = false;
    const unchanged = (frame) => {
      scrolled =
        !!scrolling &&
        // It saw the page move and come to rest at its end.
        (scrolling.ended ||
          (frame !== earlier &&
            this.scrollChanged(earlier, frame, {
              ...scrolling,
              mouse: scrolling.mouse?.(),
              dy: step.dy,
            })));
      return (
        frame === earlier ||
        (local && this.patchMatches(earlier, frame, step)) ||
        (scrolling && !scrolled) ||
        (field && !this.leftText(earlier, frame, field, step.text))
      );
    };
    let frame = await next();
    let same = unchanged(frame);
    // If pictures are late, the first one can still be from before.
    for (let looks = this.lag ? 2 : 1; same && looks--;) {
      await this.delay(120);
      frame = await next();
      same = unchanged(frame);
    }
    const atFirst = same;
    // A click can fade something in, such as the ring around a text box. An app
    // that opens draws itself bit by bit, and a text box completes a word. Let it
    // finish, or the next step takes it for a change made by someone else. The
    // wait is bounded, because a video never stops.
    const opening = step.action === "open";
    const following = more?.action ? more : null;
    // Only the control that gets the next keys matters to them.
    const narrow = following ? keys(following) : step.action === "type";
    // When an edit or scroll is still moving, let it settle before
    // deciding whether the content actually stayed changed.
    const compared = following
      ? needsReview(following)
      : step.action !== "scroll";
    // With nothing left to do, the AI looks next.
    const looking =
      !more && (step.action === "press" || step.action.includes("click"));
    // A selected tab can sit still above the previous document for several
    // frames. Use the full bounded wait before sharing the new document.
    const switchingTab =
      looking &&
      step.action === "click" &&
      target?.control?.role === "tab" &&
      target.control.state === false;
    const turned = () => !this.patchMatches(earlier, frame, { action: "wait" });
    // Keys can take a moment to show, such as the first shortcut after an app
    // starts. Giving up too early would drop the steps that come after them.
    // Where nobody counts the person's clicks, a late change could be theirs.
    const late =
      same &&
      !!following &&
      ["press", "type"].includes(step.action) &&
      !field &&
      hand?.clicks != null;
    let at = null,
      previous = null,
      waiting = false,
      quiet = 0;
    if (
      settle &&
      (looking ||
        scrolling ||
        field ||
        (local ? arrived || !same : opening || late || (!same && compared)))
    ) {
      const before = opening ? await observation.focus : null;
      // An app can take seconds to open the first time. What follows is for it,
      // so wait for the requested app even if an unrelated window appears first.
      const behind = () =>
        hand?.window
          ? [null, hand.window].includes(this.inFront() ?? null)
          : !!before && !!at && sameWindow(before, at);
      const patience = following && !hand?.there ? 3000 : 0;
      // Its window can be in front before anything is drawn in it. Only that
      // part of the screen tells. A clock elsewhere can change any time.
      const blank = () => {
        const area = overlap(at?.frame, everything);
        if (at?.frame && !area) return same;
        return this.patchMatches(earlier, frame, { action: "wait" }, area);
      };
      const [rounds, limit] = opening
        ? [patience ? 45 : 10, 2000]
        : local
          ? [6, 1200]
          : looking
            ? [5, 1000]
            : late
              ? [7, 900]
              : [4, 800];
      const until = performance.now() + limit;
      signal.throwIfAborted();
      at = await this.focused();
      let moved = looking && turned();
      for (let i = 0; i < rounds; i++) {
        // Until something shows, a slow computer gets more time in each round.
        // An answer that nothing happened makes an AI click again.
        const nothing = looking ? !moved : same || waiting;
        await this.delay(nothing ? 100 + this.lag : 100);
        signal.throwIfAborted();
        const last = (previous = frame),
          from = at;
        [frame, at] = await Promise.all([next(), this.focused()]);
        signal.throwIfAborted();
        // A pane can bounce back at the end of a document. A field can
        // reject a value after briefly displaying it. Check the final view.
        if (scrolling || field) {
          if (frame !== last) same = unchanged(frame);
        } else same &&= unchanged(frame);
        // A button that lit up under the pointer and went dark again isn't it.
        moved = looking && turned();
        waiting =
          opening && ((!hand?.there && behind()) || hand?.atApp?.() === false);
        const early = opening && patience > 0 && (waiting || blank());
        const area = keyArea(from, at);
        const calm =
          area !== false &&
          !from === !at &&
          (frame === last ||
            (this.patchMatches(
              last,
              frame,
              { action: "wait" },
              narrow ? area : null,
            ) &&
              (!local || this.patchMatches(last, frame, step))));
        quiet = calm ? quiet + 1 : 0;
        const done = looking
          ? moved || i > 2
          : !early && ((!same && !waiting) || i > (opening || late ? 4 : 1));
        // A button can light up long before what it does shows. If pictures are
        // late, that needs more time than a change anywhere else.
        const lit = () =>
          this.lag > 0 &&
          local &&
          moved &&
          quiet < 4 &&
          this.patchMatches(earlier, frame, { action: "wait" }, null, step);
        if (
          !switchingTab &&
          done &&
          quiet >= (opening || looking ? 2 : 1) &&
          !lit()
        )
          break;
        if (performance.now() >= until + (early ? patience : 0)) break;
      }
    }
    signal.throwIfAborted();
    if (opening && hand?.atApp?.() === false) same = true;
    const captured = performance.now();
    const expected = expectedState(step, target?.control);
    let unconfirmed = false;
    if (expected != null) {
      // Reuse the original window, control identity and hit test. Ask once,
      // after settling, without sending input or sharing the result.
      signal.throwIfAborted();
      const matches = await this.access.run("matches", {
        ...target,
        control: { ...target.control, state: expected },
      });
      signal.throwIfAborted();
      unconfirmed = matches !== true;
    }
    const landed = local && (arrived || (handed && !more)) && expected == null;
    let sent = same && landed;
    // Linux doesn't count the person's clicks. They may have chosen another chat
    // or window meanwhile, and the text must not follow them there. If they can
    // have used a key for that, the whole window has to look as it did. What
    // changed late can be theirs too, or only the mouse pointer on X11.
    let used = false,
      disturbed = false,
      alone = hand?.clicks != null;
    if (still && landed && (same || hand?.keys)) {
      const from = await observation.focus;
      const quiet = await still();
      signal.throwIfAborted();
      used = quiet === "used";
      alone ||= quiet === true;
      const window = keyArea(from, at, true);
      const theirs =
        (!!from && !!at && !sameWindow(from, at)) ||
        (quiet === null
          ? window === false ||
            !this.patchMatches(earlier, frame, { action: "wait" }, window)
          : quiet !== true);
      if (atFirst && theirs) {
        same = true;
        sent = false;
        disturbed = true;
      }
    }
    // The app took a press without the mouse. Where nobody counts, the time
    // since the last input can still tell that nobody did anything meanwhile.
    if (!alone && handed && sent && !more && step.effect === "none") {
      alone = (await this.untouched(done)) === true;
      signal.throwIfAborted();
    }
    // The next keys go where this click was, or where the last one was if this
    // only typed there. A shortcut, a scroll or another window can change that.
    const clicks = ["click", "double_click"].includes(step.action);
    const spot = clicks
      ? local && arrived && step
      : step.action === "type" && placed;
    const window = spot && at && (await observation.focus);
    signal.throwIfAborted();
    if (window && sameWindow(window, at))
      this.placed = { x: spot.x, y: spot.y, at: done };
    // What follows would go to the wrong place if the old window still has the
    // keys after opening an app, or another box after typing. Look again first.
    // So would they after the person clicked something meanwhile.
    // Keys can also come in another call that the AI made without looking. Only
    // a click says again where they go.
    const again = this.strayed && !step.action.includes("click");
    const did = (what) =>
      hand?.[what] != null && this[what]() - hand[what] > (hand.own[what] ?? 0);
    this.strayed = again || did("clicks") || did("strokes") || used;
    // A page that goes on to another box by itself took the text, as for each
    // digit of a code.
    const box = at?.field?.id;
    if (field && box && !this.strayed && sameWindow(this.aimed, at))
      same &&= frame === earlier || box === this.aimed.field.id;
    const clicked = this.strayed && !!hand?.keys;
    const lost =
      !!more &&
      (clicked ||
        waiting ||
        (step.action === "type" && elsewhereNow(this.aimed, at)));
    this.lost = lost;
    // The keys that were meant to follow are still missing.
    this.unfinished = lost && clicked;
    // They pressed a key right after the click, and stayed in that window.
    const from = this.unfinished && landed && (await observation.focus);
    signal.throwIfAborted();
    const pressed =
      step.action === "click" &&
      !did("clicks") &&
      !!from &&
      !!at &&
      sameWindow(from, at);
    if (pressed) this.unplaced = !at.field;
    // The AI can need that click again to get back into the box, so it's no
    // failed one. But a button can do something twice.
    const anew = pressed && !target && this.looks < 2;
    if (anew) {
      this.looks++;
      this.held = kindOf(hand.keys);
      // No other input can come before a click in the same call.
      if (this.capture) this.capture.unsent = true;
    }
    // The arrow of a calendar turns the page far below it. If nothing else can
    // be the reason, that's what the click did, so the AI can click it again.
    // A video never comes to rest, and a clock is mostly in another window.
    // One digit in a display is enough, unless something small keeps moving.
    const whole = overlap(at?.frame, everything);
    const spared = handed ? null : step;
    const shows = () =>
      !this.patchMatches(earlier, frame, { action: "wait" }, whole) ||
      (this.smallChange(earlier, frame, whole, spared) &&
        !this.smallChange(previous, frame, whole, spared));
    const beside =
      sent &&
      !more &&
      quiet > 1 &&
      step.effect === "none" &&
      alone &&
      !this.strayed &&
      !!whole &&
      sameWindow((await observation.focus) ?? {}, at) &&
      shows();
    signal.throwIfAborted();
    this.unseen = (same && !sent) || unconfirmed;
    this.unverified = this.unseen || lost;
    // Reaching a point lets typing follow. By itself it doesn't confirm
    // a final click when even the rest of the screen stayed the same.
    this.unverifiedClick =
      (this.unverified && local) ||
      (sent && !more && !beside && (frame === earlier || !turned()));
    // Unless what they did can be the reason for it.
    const now = this.hands();
    this.awaited =
      ((this.unseen && !unconfirmed) || this.unverifiedClick) &&
      !disturbed &&
      !this.strayed
        ? (later) => {
            if (opening && hand?.atApp?.() === false) return null;
            // Their own click or key since then can be the reason, even
            // for text in the same field or a page that moved.
            const { clicks, strokes } = this.hands();
            if (clicks !== now.clicks || strokes !== now.strokes) return null;
            if (scrolling || field) return unchanged(later) ? null : "certain";
            if (local && !unchanged(later)) return "here";
            if (this.patchMatches(earlier, later, { action: "wait" }))
              return null;
            return local ? "elsewhere" : "here";
          }
        : null;
    // A long scroll can leave nothing to compare. The AI sees where it went, so
    // it may go on, but not forever.
    const unmeasured = same && scrolled === null;
    this.unclear = unmeasured ? this.unclear + 1 : same ? this.unclear : 0;
    this.unmeasured = unmeasured && this.unclear <= mostUnclear;
    const way = Math.sign(step.dy || 0);
    this.atEnd =
      !!scrolling && same && scrolled === false && this.moving === way;
    if (scrolling) this.moving = same && !unmeasured ? this.moving : way;
    else if (mutates(step)) this.moving = 0;
    this.retry =
      (same && !anew && !beside && !this.unmeasured) || unconfirmed
        ? this.attempt
        : null;
    this.retryPoint = unconfirmed ? signature(step) : null;
    if (this.unverified || this.unverifiedClick) {
      this.reason = unconfirmed ? "state" : local ? "click" : step.action;
      if (
        this.attempt &&
        !anew &&
        !this.unmeasured &&
        this.stalled.length < 3
      ) {
        // Store no extra typed text. A failed typing action is enough to
        // require the person to check the field before any more typing.
        this.stalled.push({
          attempt: step.action === "type" ? null : this.attempt,
          point: local ? signature(step) : null,
          action: step.action,
          direction: Math.sign(step.dy || 0),
        });
      }
    } else {
      this.reason = null;
      this.stalled = [];
      this.refused = 0;
      // The click before a text that isn't sent works each time, and so can
      // another key. That must not let the AI try the same thing forever.
      if (!this.held || this.held === kindOf(step)) {
        this.looks = 0;
        this.held = null;
      }
    }
    this.cached = { frame, hands, at: captured };
    // Another complete call can arrive in this same model response.
    // Keep its baseline, but never reuse the previous control identities.
    const app = this.front()?.id;
    this.observation = { frame, map: null, focus: at, hands, app };
    // What was seen before this input no longer counts.
    this.sights.clear();
    if (at) this.sights.set(frame, Promise.resolve(at));
    if (lost && (clicked || !same))
      return (
        elsewhere +
        " Remaining actions were skipped." +
        (pressed && this.unplaced
          ? " " + clickFirst(hand.keys, this.oneStep())
          : "")
      );
    if (unconfirmed)
      return (
        "The app did not confirm the expected change. Do not repeat the click or assume it worked." +
        (more ? " Remaining actions were skipped." : "")
      );
    if (this.unverified && scrolling)
      return (
        (this.atEnd
          ? "Nothing moved, so this is the end of the page in that direction. Don’t scroll that way again. Go on with the next part of the request, if there is one."
          : this.unmeasured
            ? "The content there changed, but TB could not verify how far it scrolled. Look where it is now before you decide whether to scroll again."
            : "Could not verify scrolling in the requested direction. Check the pane or its boundary. Do not repeat this input.") +
        (more ? " Remaining actions were skipped." : "")
      );
    pauses.note("result", {
      changed: !same,
      sent,
      beside,
      unverified: this.unverified,
    });
    if (
      !this.unverified &&
      !this.unverifiedClick &&
      !this.strayed &&
      (!sent || beside)
    )
      verified?.();
    if (sent) return beside ? nearby : uncertainClick;
    return this.unverified
      ? (local ? uncertainClick : uncertain) +
          (more ? " Remaining actions were skipped." : "")
      : changed + (step.effect === "send" ? wentOut : "");
  }
}
module.exports = { Guard, needsReview, mutates, needsFocus, upToNextLook };
