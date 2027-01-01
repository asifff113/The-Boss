// Fills values into the sentences the app shows. Every visible text goes through
// here, in the main process and in each window. TB speaks only English.
function translate(text, values = {}) {
  if (typeof text !== "string") return text;
  return text.replace(/\{([a-z]+)\}/g, (token, key) =>
    Object.hasOwn(values, key) ? String(values[key]) : token,
  );
}
const tr = translate;

if (typeof module !== "undefined") module.exports = { translate };
