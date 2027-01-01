const test = require("node:test");
const assert = require("node:assert/strict");
const { createHash } = require("node:crypto");
const { EventEmitter } = require("node:events");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { PassThrough } = require("node:stream");
const { gzipSync } = require("node:zlib");
const { OnDevice } = require("../app/on-device");
const { setOption } = require("../app/options");
const { wave } = require("../app/speech");
const { TinyAsrModel, pcm16, programs, tinyasr } = require("../app/tinyasr");

test("pcm16 extracts raw mono 16 kHz samples and rejects bad headers", () => {
  const raw = Buffer.from(new Int16Array([0, 16384, -32768]).buffer);
  const wav = Buffer.from(wave(raw, 16000).split(",")[1], "base64");
  assert.deepEqual(pcm16(wav), raw);
  assert.throws(() => pcm16(Buffer.alloc(60)), /Unsupported audio/);
  const wrongRate = Buffer.from(wave(raw, 24000).split(",")[1], "base64");
  assert.throws(() => pcm16(wrongRate), /Unsupported audio/);
});

test("voiceModel accepts tinyasr", () => {
  assert.equal(setOption({}, "voiceModel", "tinyasr").voiceModel, "tinyasr");
});

test("TinyAsrModel speaks the worker protocol and cleans up on close", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "tb-tinyasr-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const binDir = path.join(root, "bin");
  const modelDir = path.join(root, "model");
  fs.mkdirSync(binDir);
  fs.mkdirSync(modelDir);
  fs.writeFileSync(path.join(binDir, programs()[0]), "stub");
  for (const { unpack, unpackedSize } of tinyasr.files) {
    fs.writeFileSync(path.join(modelDir, unpack), Buffer.alloc(0));
    fs.truncateSync(path.join(modelDir, unpack), unpackedSize);
  }
  const seen = [];
  const child = new EventEmitter();
  child.pid = 4242;
  child.stdin = new PassThrough();
  child.stdout = new PassThrough();
  child.kill = () => child.emit("exit", 0);
  let header = "";
  let need = 0;
  child.stdin.on("data", (chunk) => {
    let buf = chunk;
    while (buf.length) {
      if (need > 0) {
        const take = Math.min(need, buf.length);
        need -= take;
        buf = buf.subarray(take);
        if (need === 0) {
          child.stdout.write(
            JSON.stringify({ ok: true, text: "Open Chrome.", took_ms: 95.4 }) +
              "\n",
          );
        }
        continue;
      }
      const nl = buf.indexOf(10);
      if (nl < 0) {
        header += buf.toString("utf8");
        break;
      }
      header += buf.subarray(0, nl).toString("utf8");
      buf = buf.subarray(nl + 1);
      const line = header;
      header = "";
      seen.push(line);
      if (line.startsWith("LOAD\t")) {
        child.stdout.write(
          JSON.stringify({ ok: true, version: 10, warm_ms: 2.1 }) + "\n",
        );
      } else if (line.startsWith("READ\t")) {
        const count = Number(line.split("\t")[1]);
        need = count * 2;
      }
    }
  });
  const model = new TinyAsrModel({
    dir: binDir,
    folder: modelDir,
    spawn: () => child,
    prioritize: () => {},
    words: () => ["Blender", "Claude"],
  });
  assert(model.available());
  assert(model.ready());
  assert.equal(model.borrows(), false);
  await model.start();
  assert.equal(model.inferenceMs, 2.1);
  const raw = Buffer.from(new Int16Array(160).buffer);
  const wav = Buffer.from(wave(raw, 16000).split(",")[1], "base64");
  const text = await model.read(wav, new AbortController().signal);
  assert.equal(text, "Open Chrome.");
  assert.equal(model.inferenceMs, 95.4);
  assert.match(
    seen[0],
    /^LOAD\t\d+\ten-ru-uk\.tzf\tsilero_vad\.onnx\ttinypar\.tpar$/,
  );
  assert.match(seen[1], /^READ\t160\ten\t4\t.*Blender/);
  model.close();
});

test("OnDevice downloads, verifies, unpacks, and removes gzipped files", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "tb-gz-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const payload = Buffer.from("synthetic tinyasr weights ".repeat(20));
  const gz = gzipSync(payload);
  const set = {
    id: "tinyasr-test",
    source: "https://example.test/models/",
    needs: { memory: 1, storage: 0.1 },
    files: [
      {
        name: "model.tzf.gz",
        size: gz.length,
        digest: createHash("sha256").update(gz).digest("hex"),
        unpack: "model.tzf",
        unpackedSize: payload.length,
      },
    ],
  };
  const device = new OnDevice({
    folder: root,
    server: { available: () => true, stop() {}, close() {} },
    set,
    request: async () => new Response(gz),
  });
  await device.download();
  assert.equal(device.state().state, "ready");
  assert.equal(device.complete(), true);
  assert.equal(fs.existsSync(path.join(root, "model.tzf.gz")), false);
  assert.deepEqual(fs.readFileSync(path.join(root, "model.tzf")), payload);
  await device.remove();
  assert.equal(device.complete(), false);
  assert.deepEqual(fs.readdirSync(root), []);
});
