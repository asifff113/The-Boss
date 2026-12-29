// Texts that the AI keeps by name, to paste them in several places, alone or
// together. Writing a long prompt again for each place would take minutes and
// could change it. They stay in memory, and the AI only hears how long they are.
const most = 30,
  // Far more than any prompt. A whole book on the clipboard is a mistake.
  longest = 200000;
const tidy = (name) =>
  String(name ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
// “shared + gemini” pastes both, one after the other.
const parts = (recipe) =>
  String(recipe ?? "")
    .split("+")
    .map(tidy);
const nameable = (name) =>
  typeof name === "string" && /^[^+\p{Cc}]{1,60}$/u.test(name) && !!tidy(name);

class Pieces {
  constructor() {
    this.kept = new Map();
  }
  clear() {
    this.kept.clear();
  }
  get names() {
    return [...this.kept.keys()];
  }
  keep(name, text) {
    if (!text?.trim())
      return "There is no text on the clipboard. Nothing was kept. Copy it again.";
    if (text.length > longest)
      return "That text is too long. Nothing was kept. Copy only the part you need.";
    const key = tidy(name);
    const twin = this.names.find(
      (other) => other !== key && this.kept.get(other) === text,
    );
    this.kept.delete(key);
    this.kept.set(key, text);
    if (this.kept.size > most) this.kept.delete(this.names[0]);
    return (
      `Kept “${key}”, ${text.length} characters.` +
      (twin
        ? ` It’s exactly the same text as “${twin}”, so check that you copied the right one.`
        : "") +
      ` ${this.list()}`
    );
  }
  list() {
    return this.kept.size
      ? `Kept texts: ${this.names.map((name) => `“${name}”`).join(", ")}.`
      : "";
  }
  missing(recipe) {
    return parts(recipe).filter((name) => !this.kept.has(name));
  }
  text(recipe) {
    return parts(recipe)
      .map((name) => this.kept.get(name).trim())
      .join("\n\n");
  }
  // The desktop only knows how to type. It pastes anything long by itself.
  fill(steps) {
    return steps.map((step) =>
      step.action === "paste"
        ? { ...step, action: "type", text: this.text(step.text) }
        : step,
    );
  }
}
module.exports = { Pieces, nameable, pieces: new Pieces() };
