// Only request/response vision connections can return a close-up as their
// next (and only) image. The executor never accepts a zoom action.
const {
  validate,
  modelTool,
  modelSteps,
  InvalidCloseup,
} = require("./commands");

const { linesOf } = require("./drawing");
const pauses = require("./pauses");

const zoomInstructions =
  ' If a small target is unclear, inspect it first. Use zoom alone in steps, for example [{"action":"zoom","x":400,"y":300,"w":200,"h":150,"effect":"none"}]. Give the top left and size as whole numbers on the 0–1000 full screen. Keep w and h between 10 and 500 and the rectangle inside the screen. This only reads the screen. At most three close-ups per request.';
const detailPrompt = (platform = process.platform) =>
  "Close-up only. Use 0 to 1000 across this image, starting at its top left. Ignore earlier coordinates. Answer, give ONE action at a point in this image, or wait to return to the full screen." +
  (platform === "win32"
    ? " If you click a Copy button here, end the same call with keep and a short name."
    : "") +
  " For a key, a scroll or anything else, wait first. Never guess.";
const fullPrompt = "Full screen again. Use full-screen coordinates.";
const outdatedPrompt =
  "That part of the screen changed in the meantime, so there is no close-up. This is the full screen now. Decide again from it without the same close-up. Use full-screen coordinates.";
const wrongCloseup = {
  shape:
    "A zoom comes alone in steps, with effect none and whole numbers for x, y, w and h. Keep w and h between 10 and 500, and x + w and y + h at most 1000. To enlarge something in the app itself, use the app's own button or shortcut.",
  nested:
    "This already is a close-up. Act at one point in it, or wait to return to the full screen.",
  first: (platform = process.platform) =>
    "This is a close-up, so nothing but one action at a point in it can run" +
    (platform === "win32"
      ? ", or a click on a Copy button and then keep"
      : "") +
    ". Use wait alone to return to the full screen, and do the rest from there.",
  used: "There are no close-ups left for this request. Decide from the full screen.",
};
const desktopTool = (client, canZoom = typeof client.zoom === "function") =>
  modelTool(client, canZoom ? zoomInstructions : "");

function validRegion(region) {
  const { x, y, w, h } = region ?? {};
  return (
    [x, y, w, h].every(Number.isInteger) &&
    x >= 0 &&
    y >= 0 &&
    w >= 10 &&
    h >= 10 &&
    w <= 500 &&
    h <= 500 &&
    x + w <= 1000 &&
    y + h <= 1000
  );
}

const inline = (image) =>
  typeof image === "string" &&
  (image.length - image.indexOf(",") - 1) % 4 === 0 &&
  /^data:image\/(?:jpeg|png);base64,[a-zA-Z0-9+/]+={0,2}$/.test(image);

// Both crop edges round inwards, each by less than one pixel. Test them
// separately, since their combined rounding error can approach two pixels.
const epsilon = 1e-8;
function matchesCrop(box, region, bounds) {
  if (!region) return false;
  return [
    ["x", "w", bounds?.width],
    ["y", "h", bounds?.height],
  ].every(([start, size, length]) => {
    if (bounds && (!Number.isSafeInteger(length) || length <= 0)) return false;
    const edge = region[start];
    const span = region[size];
    if (!Number.isFinite(edge) || !Number.isFinite(span) || span <= 0)
      return false;
    const tolerance = length === undefined ? 2 : 1000 / length;
    const leading = edge - box[start];
    const trailing = box[start] + box[size] - (edge + span);
    return [leading, trailing].every(
      (delta) => delta >= -epsilon && delta < tolerance + epsilon,
    );
  });
}

// Fractional coordinates are intentional. Round once, in the desktop driver.
// A crop's right and bottom edges are exclusive. Never let a point fall just
// outside the area that was sent, including on a scaled display.
function inside(value, start, size, length) {
  // The input driver rounds to a logical pixel. Check that pixel too,
  // especially on a high-DPI monitor where the crop can be subpixel.
  if (length === undefined) return value < start + size;
  if (!Number.isSafeInteger(length) || length <= 0) return false;
  const pixel = Math.round((value * length) / 1000);
  return (
    pixel >= (start * length) / 1000 - epsilon &&
    pixel < ((start + size) * length) / 1000 - epsilon
  );
}
function translate(step, crop, bounds) {
  if (["wait", "choose"].includes(step.action)) return step;
  const { x, y, w, h } = crop;
  const drawn = ["arrow", "sketch"].includes(step.action);
  if (drawn)
    return {
      ...step,
      path: linesOf(step.path)
        .map((line) =>
          line
            .map(([a, b]) =>
              [x + (a * w) / 1000, y + (b * h) / 1000]
                .map((n) => Math.round(n * 10) / 10)
                .join(","),
            )
            .join(" "),
        )
        .join(" | "),
    };
  const mark = ["box", "line", "circle"].includes(step.action);
  if (!mark && !pointed.includes(step.action))
    throw Error("Unsupported action");
  if (![step.x, step.y].every(Number.isFinite)) throw Error("Invalid position");
  const point = {
    ...step,
    x: x + (step.x * w) / 1000,
    y: y + (step.y * h) / 1000,
  };
  if (mark) {
    point.w = Math.min((step.w * w) / 1000, 1000 - point.x);
    point.h = Math.min((step.h * h) / 1000, 1000 - point.y);
  } else if (
    !inside(point.x, x, w, bounds?.width) ||
    !inside(point.y, y, h, bounds?.height)
  ) {
    throw Error("Invalid position");
  }
  return point;
}

const pointed = ["move", "click", "double_click", "right_click", "label"];
const placed = [
  ...pointed,
  ...["box", "line", "circle", "arrow", "sketch", "wait", "choose"],
];
// What a close-up can answer: one action at a point in it. Keeping what a Copy
// button copied belongs to that click and needs no place.
const fits = ([step, next, ...rest], platform = process.platform) =>
  placed.includes(step.action) &&
  (!next ||
    (platform === "win32" &&
      step.action === "click" &&
      next.action === "keep" &&
      !rest.length));

class View {
  #client;
  #platform;
  #source;
  #run;
  #bounds;
  #last;

  constructor(client) {
    this.#client = client;
    this.#platform = client?.platform ?? process.platform;
    this.count = 0;
  }

  get canZoom() {
    return !!this.#source && this.count < 3;
  }

  async read(current, box) {
    const client = this.#client;
    // Drop the previous one-use binding before requesting any new image.
    const bound = this.#run;
    this.#run = null;
    this.#bounds = null;
    const source = this.#source;
    this.#source = null;
    if (!current()) return;
    let frame, image, region, shot, outdated;
    if (box) {
      if (!inline(source)) throw Error("Missing screen image.");
      try {
        shot = await client.zoom(box, source, bound);
      } catch (error) {
        // Nothing was sent. A page that moves on while the AI thinks is no
        // reason to end the request, but it never gets an outdated close-up.
        if (!error?.outdated) throw error;
        outdated = true;
        box = undefined;
      }
      if (!current()) return;
    }
    if (box) {
      if (
        !inline(shot?.image) ||
        !inline(shot.frame) ||
        shot.image === shot.frame ||
        shot.image === source
      )
        throw Error("Missing screen image.");
      ({ frame, image, region } = shot);
      this.#bounds = shot.bounds;
      if (!matchesCrop(box, region, this.#bounds))
        throw Error("Invalid region");
    } else {
      image = frame = await client.frame();
      if (!current()) return;
      if ((client.bind && !frame) || (client.zoom && !inline(frame)))
        throw Error("Missing screen image.");
    }
    pauses.note("look", { closeup: !!box });
    const hint = client.observe && (await client.observe(frame, !box));
    if (!current()) return;
    this.#run = client.bind ? client.bind(frame) : (steps) => client.act(steps);
    if (typeof this.#run !== "function")
      throw Error("Paused · The target changed. Ask again.");
    if (!box && client.zoom) this.#source = frame;
    const prompt = box
      ? detailPrompt(this.#platform)
      : outdated
        ? outdatedPrompt
        : this.region
          ? fullPrompt
          : "";
    this.region = region;
    // Full-screen control hints belong only with full-screen pictures.
    return { image, prompt, hint: box ? "" : hint };
  }

  resolve(batch) {
    if (Array.isArray(batch) && batch.some((s) => s?.action === "zoom")) {
      const step = batch[0];
      if (this.region) throw new InvalidCloseup(wrongCloseup.nested);
      if (this.count >= 3) throw new InvalidCloseup(wrongCloseup.used);
      if (
        batch.length !== 1 ||
        !this.#source ||
        step.effect !== "none" ||
        Object.keys(step).some(
          (k) => !["action", "x", "y", "w", "h", "effect"].includes(k),
        ) ||
        !validRegion(step)
      )
        throw new InvalidCloseup(wrongCloseup.shape);
      this.count++;
      const { x, y, w, h } = step;
      return { box: { x, y, w, h } };
    }
    const checked = modelSteps(
      batch,
      this.#client,
      this.region ? null : this.#run,
      this.#platform,
    );
    if (!this.region) return { steps: checked };
    if (!fits(checked, this.#platform))
      throw new InvalidCloseup(wrongCloseup.first(this.#platform));
    const [step, ...keep] = checked;
    return {
      steps: validate(
        [translate(step, this.region, this.#bounds), ...keep],
        this.#platform,
      ),
    };
  }

  forComparison(steps) {
    return this.#run?.forComparison?.(steps) ?? steps;
  }

  // Whether those steps may come again, because they weren't sent. See lookAgain
  // in guard.js.
  get unsent() {
    return !!this.#last?.unsent?.();
  }

  act(steps) {
    const run = this.#run;
    this.#run = this.#source = null;
    if (typeof run !== "function")
      throw Error("Paused · The target changed. Ask again.");
    this.#last = run;
    return run(steps);
  }
}

module.exports = { View, desktopTool, validRegion, zoomInstructions };
