const test = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { compileFunction } = require("node:vm");
const read = (name) => readFileSync(join(__dirname, "..", "app", name), "utf8");

// A window can only ask for what its bridge lets through. A name missing there
// makes a button do nothing, and the answer is undefined.
test("everything the bar and Settings ask for gets through the bridge", () => {
  let sky;
  const asked = [];
  const ipcRenderer = {
    on() {},
    send() {},
    invoke: (name) => asked.push(name),
  };
  const contextBridge = { exposeInMainWorld: (_, value) => (sky = value) };
  compileFunction(read("preload.js"), ["require"])(() => ({
    contextBridge,
    ipcRenderer,
  }));
  const main = read("main.js");
  const names = new Set(
    ["bar.js", "settings.js"].flatMap((file) =>
      [...read(file).matchAll(/sky\s*\.invoke\(\s*"(\w+)"/g)].map((m) => m[1]),
    ),
  );
  assert(names.size > 8 && names.has("forgetKey"));
  for (const name of names) {
    sky.invoke(name);
    assert.equal(asked.pop(), name, name + " is missing in app/preload.js");
    assert.match(
      main,
      new RegExp(`(?:handle|setupHandler)\\(\\s*"${name}"`),
      name + " has no handler",
    );
  }
  sky.invoke("anything else");
  assert.equal(asked.length, 0);
});
