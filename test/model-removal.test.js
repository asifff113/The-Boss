const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { OnDevice, model } = require("../app/on-device");

function setup(t, server = { available: () => true, stop() {} }) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "tb-model-"));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const states = [];
  const device = new OnDevice({
    folder,
    server,
    memory: 8 * 2 ** 30,
    changed: (state) => states.push(state),
  });
  const [first, second] = model.files;
  fs.writeFileSync(path.join(folder, first.name), "a");
  fs.writeFileSync(path.join(folder, second.name + ".part"), "bc");
  fs.writeFileSync(path.join(folder, "mine.gguf"), "keep");
  return { folder, device, states };
}

test("deleting the model leaves every other file alone", async (t) => {
  const { folder, device, states } = setup(t);
  assert(device.state().done > 0);
  await device.remove();
  assert.deepEqual(fs.readdirSync(folder), ["mine.gguf"]);
  assert.equal(states.at(-1).state, "idle");
  assert.equal(states.at(-1).done, 0);
  await assert.rejects(device.start(), /isn’t here yet/);
  // Nothing left to delete is no problem.
  await device.remove();
});

test("the model’s program ends before its files are deleted", async (t) => {
  const child = Object.assign(new EventEmitter(), {
    exitCode: null,
    signalCode: null,
  });
  const seen = [];
  const { folder, device } = setup(t, {
    available: () => true,
    child,
    stop() {
      setTimeout(() => {
        seen.push(fs.readdirSync(folder).length);
        child.emit("exit", 0);
      }, 20);
    },
  });
  await device.remove();
  assert.deepEqual(seen, [3]);
  assert.deepEqual(fs.readdirSync(folder), ["mine.gguf"]);
});
