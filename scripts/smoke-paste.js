const assert = require("node:assert/strict");
const { clipboard } = require("electron");
const { pieces } = require("../app/pieces");

// Long text through the real command handler, with a clipboard and a keyboard
// that are only pretended. Nothing reaches the person's own.
module.exports = async function testPaste({
  bar,
  driver,
  send,
  check,
  thinking,
}) {
  const original = {
    read: clipboard.read,
    write: clipboard.write,
    readText: clipboard.readText,
    clear: clipboard.clear,
  };
  const { active, focus, press, type, typing, copies } = driver;
  const { isFocused } = bar;
  const own = "what the person had copied";
  let held = [new Map([["text/plain", own]])],
    locked = false,
    count = 1,
    typed = "";
  const pressed = [];
  const words = async () => {
    const value = held[0]?.get("text/plain");
    return typeof value === "string" ? value : ((await value?.text()) ?? "");
  };
  try {
    clipboard.read = async () => {
      if (locked) throw Error("busy");
      return held.map((item) => ({
        types: [...item.keys()],
        getType: async (name) => new Blob([item.get(name)]),
      }));
    };
    clipboard.write = async (items) => {
      count++;
      held = [];
      for (const item of items) {
        const copy = new Map();
        for (const name of item.types) copy.set(name, await item.getType(name));
        held.push(copy);
      }
    };
    clipboard.readText = words;
    clipboard.clear = () => (held = []);
    const window = bar.getNativeWindowHandle().readBigUInt64LE();
    driver.active = () => window;
    driver.focus = () => {};
    driver.typing = () => false;
    driver.copies = () => count;
    driver.type = (letter) => (typed += letter);
    driver.press = async (keys) => pressed.push([keys, await words()]);
    bar.isFocused = () => false;

    const long = "A long prompt for deep research. ".repeat(8).trim();
    await send("type " + long);
    await check('!busy && mode !== "working"');
    assert.deepEqual(pressed, [["ctrl+v", long]]);
    assert.equal(typed, "");
    assert.equal(await words(), own, "The clipboard was not put back");
    // A short text needs no clipboard.
    await send("type hello");
    await check('!busy && mode !== "working"');
    assert.equal(typed, "hello");
    // Nor does any text if what's there can't be saved.
    typed = "";
    locked = true;
    await send("type " + long);
    await check('!busy && mode !== "working"');
    assert.equal(typed, long);
    assert.equal(pressed.length, 1);
    locked = false;

    // An AI can only keep what was copied after the request.
    await send("");
    for (const copied of [false, true]) {
      const turn = (thinking.turn = {
        looked: Promise.withResolvers(),
        answer: Promise.withResolvers(),
        acted: Promise.withResolvers(),
        visible: () => {},
        steps: [{ action: "keep", text: "shared", effect: "none" }],
      });
      await send("Take my prompt to the other chats");
      await turn.looked.promise;
      if (copied) {
        held = [new Map([["text/plain", long]])];
        count++;
      }
      turn.answer.resolve();
      await turn.acted.promise;
      assert.match(turn.said, copied ? /^Kept “shared”/ : /Nothing new/);
      assert(!turn.said.includes(own));
      assert.deepEqual(pieces.names, copied ? ["shared"] : []);
      await check("!busy");
    }
    assert.equal(pieces.text("shared"), long);
    console.log("Long text is pasted, and only new copies are kept");
  } finally {
    thinking.turn = null;
    pieces.clear();
    Object.assign(clipboard, original);
    Object.assign(driver, { active, focus, press, type, typing, copies });
    bar.isFocused = isFocused;
  }
};
