// “Go to the next page and continue this until I say stop” has no end of its
// own. The AI goes on with it for much longer than with other requests, and is
// asked to go on if it answers as if it were done.

// Someone may be asleep by then, and each round costs money.
const mostRounds = 200;
// Asking one AI something and taking its answer to another one takes about 30.
// Repeating the same steps ends long before that.
const usualRounds = 60;
const forms = [
  /\b(?:until|till|til|unless) (?:i|we) (?:(?:say|tell you|ask you)(?: to)?(?: (?:that|the word))? (?:stop|so|otherwise|enough|it's enough|that's enough)|stop (?:you|it|this)|interrupt)\b/,
  /\b(?:keep(?: on)?|continue) (?:doing|repeating) (?:this|that|it|these|the same)\b/,
  /\b(?:do|repeat|continue) (?:this|that|it|the same)(?: thing)? (?:over and over|again and again|forever|continuously|nonstop|non-stop)\b/,
];
const quoted = /“[^”]*”|"[^"]*"/g;
// Words to type are no orders.
const dictated = /^(?:please )?(?:type|write|dictate)\b/;
function untilStopped(text) {
  if (typeof text !== "string") return false;
  const words = text
    .toLowerCase()
    .replaceAll("’", "'")
    .replace(quoted, " ")
    .replace(/[,;:]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return !dictated.test(words) && forms.some((form) => form.test(words));
}
// Whoever has texts kept is taking them to several places. That's a long task,
// and it ends by itself.
const roundsFor = (text, kept = false) =>
  kept || untilStopped(text) ? mostRounds : usualRounds;

const hint =
  "The person wants this to go on until they say stop. Repeat it with new content each time, such as the next page, and don’t answer in text in between. Answer only if there is nothing left to go on with or something is in the way, and say what. To scroll through a page, use one scroll with to: end.";
const nudge = (answer) =>
  "You answered: " +
  answer +
  "\nThe person asked you to go on until they say stop, and they haven’t. Go on now with desktop. Answer in text only if there is really nothing left, such as no next page, or something is in the way, and say what.";

module.exports = {
  hint,
  mostRounds,
  nudge,
  roundsFor,
  untilStopped,
  usualRounds,
};
