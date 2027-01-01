// “Keep scrolling up” goes on until somebody says stop, uses the computer or
// the page ends. One “scroll up” is still one step.
const { setTimeout: delay } = require("node:timers/promises");

// Whole notches of a mouse wheel, because some apps ignore less than one.
const paces = {
  slow: { dy: 120, every: 600 },
  normal: { dy: 120, every: 180 },
  fast: { dy: 360, every: 180 },
};
const longest = 5 * 60000;
const lookEvery = 1000;

const way = "(?<way>up|down)(?:wards?)?";
const pace =
  "(?<pace>continuous|slowly|slow|slower|quickly|quick|fast|faster|continuously|constantly|nonstop|non-stop|non stop|forever|without stopping)";
const until =
  "(?:until|till|til) (?:i|we) (?:say|tell you|ask you)(?: to)?(?: stop| so)?|(?:until|till|til) (?:you|it|we) (?:reach|reaches|get to|gets to|hit|hits) the (?:end|top|bottom)|(?:until|till|til) the (?:end|top|bottom)";
const begin =
  "(?:keep(?: on)?|continue|carry on|go on|start|begin|continuous|continuously|non-?stop|constantly|slowly|quickly|auto|automatically)";
const place =
  "(?: (?:on )?(?:the|this) (?:page|screen|window|list|chat|document|website))?";
const again = "(?: more)?(?: again)?";
// The first form says itself that it goes on. The second needs an ending that
// does, or it's a single step.
const forms = [
  `${begin}(?:,? and)?(?: to| on)?(?: (?:slowly|continuously))?[ -]scroll(?:ing)?(?: ${way})?${place}${again}(?: ${pace})?(?: (?:${until}))?`,
  `scroll(?:ing)? ${way}${place}(?: ${pace}(?: (?:${until}))?| (?:${until})| and (?:don't|do not) stop)`,
  `scroll(?:ing)? ${pace}(?: ${way})?${place}(?: (?:${until}))?`,
  `scroll(?:ing)? (?:the|this) (?:page|screen|window|list|chat|document|website) ${way} (?:${pace}|${until})`,
  `scroll(?:ing)? ${way}${place}(?: and)? (?:keep(?: on)?(?: scrolling| going| doing (?:it|that|this))?|continue(?: scrolling)?|don't stop|do not stop)(?: ${way.replace("way", "way2")})?(?: (?:${until}))?`,
  `scroll(?:ing)? ${way}(?: and \\k<way>)+`,
].map((form) => new RegExp(`^${form}$`));
// What people say before it. The speech model writes it down as well.
const opening =
  /^(?:(?:ok(?:ay)?|all ?right|now|so|well|and|then|just|please|hey|no|yes|yeah|um|uh|i said|i (?:want|need) you to|i'd like you to|i told you to|(?:can|could|would|will) you|you (?:should|have to|need to)|tb|t\.? ?b\.?) )+/;
const always = /\b(?:continuous(?:ly)?|constantly|non-?stop|forever)\b/;
const goesOn =
  /^(?:keep going|keep on going|go on|continue|don't stop|do not stop)$/;
const faster =
  /^(?:a (?:bit|little) )?(?:go |scroll )?(?:faster|quicker|speed up)$/;
const slower =
  /^(?:a (?:bit|little) )?(?:go |scroll )?(?:slower|slow down|more slowly)$/;
const turns = /^(?:the )?other way$/;

// What to scroll, or undefined. `previous` is the last scroll, if that was a
// moment ago. `sure` says whether the words mean this on their own.
function keepsScrolling(words, previous) {
  const text = words
    .replaceAll("’", "'")
    .replace(/[,;]|\.(?=\s)/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(opening, "");
  for (const form of forms) {
    const found = form.exec(text)?.groups;
    if (!found) continue;
    const direction = found.way
      ? found.way === "up"
        ? -1
        : 1
      : (previous?.direction ?? 1);
    const speed = /\bslow/.test(text)
      ? "slow"
      : /\b(?:quick|fast)/.test(text)
        ? "fast"
        : "normal";
    return { direction, pace: speed, sure: !!found.way || always.test(text) };
  }
  if (!previous) return;
  const { direction, pace: before } = previous;
  if (goesOn.test(text)) return { direction, pace: before || "normal" };
  // These are about scrolling that went on, not about one step.
  if (!before) return;
  if (faster.test(text))
    return { direction, pace: before === "slow" ? "normal" : "fast" };
  if (slower.test(text))
    return { direction, pace: before === "fast" ? "normal" : "slow" };
  if (turns.test(text)) return { direction: -direction, pace: before };
}

// Somebody who says this while it scrolls means the scrolling.
const stopsScrolling = (words) =>
  /^(?:ok(?:ay)?,? )?(?:stop(?: (?:it|there|here|now|scrolling))?|that's (?:enough|good|fine)|enough|wait|hold on|pause)$/.test(
    words.replaceAll("’", "'"),
  );

// Whether two small pictures show the same around the pointer. A clock or an
// animation somewhere else doesn't count.
function same(a, b) {
  if (!a || !b || a.length !== b.length || !a.length) return false;
  let changed = 0;
  for (let i = 0; i < a.length; i += 4)
    if (
      Math.abs(a[i] - b[i]) +
        Math.abs(a[i + 1] - b[i + 1]) +
        Math.abs(a[i + 2] - b[i + 2]) >
      24
    )
      changed++;
  return changed <= a.length / 4 / 200;
}

// `scroll` sends one step, and `look` returns the pixels around the pointer, or
// null where that isn't possible. `ended` says whether somebody took over.
// Returns why it's over: "end", "taken" or "time".
async function keepScrolling(
  { direction, pace: speed },
  {
    scroll,
    look = async () => null,
    taken = () => false,
    signal,
    now = () => performance.now(),
    wait = (ms) => delay(ms, undefined, { signal }),
  },
) {
  const { dy, every } = paces[speed];
  const started = now();
  let picture = null,
    still = 0,
    looked = started;
  while (now() - started < longest) {
    signal?.throwIfAborted();
    if (taken()) return "taken";
    const at = now();
    await scroll(dy * direction);
    signal?.throwIfAborted();
    if (now() - looked >= lookEvery) {
      const next = await look().catch(() => null);
      signal?.throwIfAborted();
      // Pages that load more need a moment, so once isn't enough.
      still = same(picture, next) ? still + 1 : 0;
      if (still >= 2) return "end";
      picture = next;
      looked = now();
    }
    await wait(Math.max(20, every - (now() - at)));
  }
  return "time";
}

// For the AI, which would otherwise look and think after each part of a page.
// The caller sends each `scroll`, and may refuse it. Returns "end" if the page
// moved and then stayed the same, "same" if it never moved, "more" if there's
// still more, or "blind" where nobody can tell.
async function scrollToEnd({
  scroll,
  look,
  signal,
  now = () => performance.now(),
  wait = (ms) => delay(ms, undefined, { signal }),
}) {
  const started = now();
  const see = () => look().catch(() => null);
  let picture = await see(),
    moved = false,
    still = 0,
    blind = 0;
  while (now() - started < 30000) {
    signal?.throwIfAborted();
    await scroll();
    // A page that loads more needs a moment.
    await wait(still ? 500 : 120);
    const next = await see();
    signal?.throwIfAborted();
    if (!next || !picture) {
      if (++blind >= 5) return "blind";
    } else if (same(picture, next)) {
      if (++still >= 2) return moved ? "end" : "same";
    } else {
      moved = true;
      still = 0;
    }
    picture = next;
  }
  return "more";
}
module.exports = {
  keepScrolling,
  keepsScrolling,
  paces,
  same,
  scrollToEnd,
  stopsScrolling,
};
