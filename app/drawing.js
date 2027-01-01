// Circles, arrows and sketches that stay on the screen until someone clears
// them. They have a window of their own, so TB's pointer, numbers and short-lived
// marks come and go without touching them. It never takes a click, and no
// picture for an AI has it.
const shapes = ["circle", "arrow", "sketch"];
const mostPoints = 400,
  mostLines = 40;
// “100,200 300,250 | 400,400 500,420” is two lines. The AI writes the points as
// text, because every service accepts that.
function linesOf(path) {
  if (typeof path !== "string" || path.length > 6000) return null;
  const lines = [];
  let points = 0;
  for (const part of path.split("|")) {
    if (!part.trim()) continue;
    const line = part
      .trim()
      .replace(/\s*,\s*/g, ",")
      .split(/[\s;]+/)
      .filter(Boolean)
      .map((point) =>
        /^\d+(?:\.\d+)?,\d+(?:\.\d+)?$/.test(point)
          ? point.split(",").map(Number)
          : [NaN, NaN],
      );
    points += line.length;
    if (
      line.length < 2 ||
      points > mostPoints ||
      line.some(([x, y]) => !(x >= 0 && x <= 1000 && y >= 0 && y <= 1000))
    )
      return null;
    lines.push(line);
  }
  return lines.length && lines.length <= mostLines ? lines : null;
}
// What's wrong with a shape, in words that help the AI to correct it.
function shapeProblem({ action, x, y, w, h, path, text }) {
  if (text != null && (typeof text !== "string" || text.length > 80))
    return "Keep the text of a drawing below 80 characters, or leave it out.";
  if (action === "circle")
    return [x, y, w, h].every((n) => Number.isFinite(n)) &&
      x >= 0 &&
      y >= 0 &&
      w > 0 &&
      h > 0 &&
      x + w <= 1000 &&
      y + h <= 1000
      ? ""
      : "circle needs x, y, w and h of what to circle, from 0 to 1000 and inside the image.";
  const lines = linesOf(path);
  const format =
    "with path as x,y points from 0 to 1000 with spaces between them, such as “200,300 260,280 400,310”.";
  if (action === "arrow")
    return lines?.length === 1 ? "" : "arrow needs one line " + format;
  return lines
    ? ""
    : `sketch needs up to ${mostLines} lines ${format} Put | between two lines.`;
}
// A question with two or three answers to press, as “Which one? | This | That”.
function choiceOf(text) {
  if (typeof text !== "string") return null;
  const [question, ...options] = text.split("|").map((part) => part.trim());
  const short = (value, most) => value.length > 0 && value.length <= most;
  return short(question, 80) &&
    [2, 3].includes(options.length) &&
    options.every((option) => short(option, 24)) &&
    new Set(options).size === options.length
    ? { question, options }
    : null;
}

const noun =
  "(?:drawings?|circles?|arrows?|sketch(?:es)?|lines?|marks?|screen)";
const clearing = RegExp(
  `^(?:clear|erase|wipe)(?: (?:it|that|this|everything|all))?$|^(?:clear|erase|wipe|remove|delete|hide)(?: all)?(?: (?:the|this|that|these|those|my|your))? ${noun}$`,
);
// “Also circle …” adds to what's there. Anything else starts a new drawing.
const adds = (text) =>
  /^(?:and|also|plus|add)\b|\b(?:too|as well|also|another|add)\b/i.test(
    (text ?? "").trim(),
  );

// The part of the screen that a shape is about, from 0 to 1000. A sketch goes
// in an empty place, so it's about none.
const near = 12;
function placesOf({ action, x, y, w, h, path }) {
  if (action === "circle") return [{ x, y, w, h }];
  if (action !== "arrow") return [];
  const [line] = linesOf(path);
  return [line[0], line.at(-1)].map(([x, y]) => ({
    x: x - 2 * near,
    y: y - 2 * near,
    w: 4 * near,
    h: 4 * near,
  }));
}
const inside = ({ x, y, w, h }, at, room = near) =>
  !!at &&
  at.x >= x - room &&
  at.y >= y - room &&
  at.x <= x + w + room &&
  at.y <= y + h + room;

// Whether something else is there now. Both are small pictures of that place,
// four bytes for each pixel. Words that moved leave their old place and cover
// another, so most of what stood out has changed. A blinking cursor is little.
const apart = (a, b, i, j = i) =>
  Math.abs(a[i] - b[j]) +
  Math.abs(a[i + 1] - b[j + 1]) +
  Math.abs(a[i + 2] - b[j + 2]);
const visible = 60;
function moved(before, now) {
  if (!before?.length || before.length !== now?.length) return false;
  const colors = new Map();
  let plain = 0,
    most = 0;
  for (let i = 0; i < before.length; i += 4) {
    const color = (before[i] << 16) | (before[i + 1] << 8) | before[i + 2];
    const count = (colors.get(color) ?? 0) + 1;
    colors.set(color, count);
    if (count > most) [most, plain] = [count, i];
  }
  let content = 0,
    changed = 0;
  for (let i = 0; i < before.length; i += 4) {
    if (apart(before, before, i, plain) > visible) content++;
    if (apart(before, now, i) > visible) changed++;
  }
  return changed >= 8 && changed >= content * 0.5;
}

// `open` makes the window, `front` tells which window is in use and where it
// is, `look` gives small pictures of places, and `used` tells whether someone
// has touched the mouse or keyboard in the last moments.
class Drawing {
  constructor({ open, front, frameOf, look, used, pointer, changed, gone }) {
    Object.assign(this, { open, front, frameOf, look, used, pointer });
    Object.assign(this, { changed, gone });
    this.version = 0;
    this.shapes = [];
  }
  get active() {
    return this.shapes.length > 0;
  }
  clears(text) {
    return this.active && clearing.test(text);
  }
  // `by` is the request. What an earlier one drew goes, unless this one adds.
  async add(step, { by, text, display }) {
    if (
      this.active &&
      ((this.by !== by && !adds(text)) || this.display.id !== display.id)
    )
      this.clear();
    const { version } = this;
    this.by = by;
    this.text = text;
    this.display = display;
    this.shapes.push(step);
    this.opening ??= this.open(display);
    let win;
    try {
      win = await this.opening;
    } catch (error) {
      if (version === this.version) this.clear();
      throw error;
    }
    if (version !== this.version) return false;
    this.win = win;
    if (win.isDestroyed()) return false;
    win.showInactive();
    win.webContents.send("mark", step);
    this.changed(true);
    this.watch();
    return true;
  }
  clear() {
    if (!this.active) return;
    this.version++;
    clearTimeout(this.timer);
    this.shapes = [];
    this.by = undefined;
    const { opening } = this;
    this.opening = this.win = null;
    opening?.then(
      (win) => win.isDestroyed() || win.destroy(),
      () => {},
    );
    this.changed(false);
  }
  // Start again from how the page looks now.
  watch() {
    clearTimeout(this.timer);
    const { version } = this;
    const window = this.front();
    const origin = { window, frame: window && this.frameOf(window) };
    const places = this.shapes.flatMap(placesOf);
    let before,
      looked = false,
      doubt = 0;
    const same = (a, b) =>
      !!a &&
      !!b &&
      ["x", "y", "width", "height"].every((k) => Math.abs(a[k] - b[k]) <= 2);
    const wrong = async () => {
      if (
        origin.window &&
        origin.frame &&
        !same(origin.frame, this.frameOf(origin.window))
      )
        return true;
      if (!places.length) {
        const now = this.front();
        return !!origin.window && !!now && now !== origin.window;
      }
      // Nothing scrolls by itself, so there's no need to look all the time.
      if (looked && !doubt && !this.used()) return false;
      looked = true;
      const now = await this.look(places, this.display).catch(() => null);
      if (!now) return false;
      if (!before) {
        before = now;
        return false;
      }
      // A place that was covered at first counts from when it can be seen.
      before = before.map((picture, i) => picture ?? now[i]);
      // A button lights up under the mouse, and goes back afterwards.
      const at = this.pointer(this.display);
      return places.some(
        (place, i) => !inside(place, at) && moved(before[i], now[i]),
      );
    };
    const check = async () => {
      const bad = await wrong();
      if (version !== this.version) return;
      // A menu can open there for a moment.
      doubt = bad ? doubt + 1 : 0;
      if (doubt > 1) {
        const { text } = this;
        this.clear();
        return this.gone(text);
      }
      this.timer = setTimeout(check, 500);
      this.timer.unref?.();
    };
    this.timer = setTimeout(check, 100);
    this.timer.unref?.();
  }
}

module.exports = { shapes, linesOf, shapeProblem, choiceOf, moved, Drawing };
