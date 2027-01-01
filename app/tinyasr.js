// A tiny, fast voice model that runs on this computer: TinyASR by Telegram
// (~36 MB download, Apache 2.0). TB brings the tinyasr-worker program and
// downloads the English model pack once when someone chooses it.
const childProcess = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const readline = require("node:readline");
const { names } = require("./voice-model");

// Pinned to TelegramMessenger/TinyASR on Hugging Face.
const source =
  "https://huggingface.co/TelegramMessenger/TinyASR/resolve/a0af25f631486ab93cc7dcc692123e968d31830d/models/";
const tinyasr = {
  id: "tinyasr",
  source,
  needs: { memory: 1, storage: 0.2 },
  files: [
    {
      name: "en-ru-uk.tzf.gz",
      size: 33400935,
      digest:
        "5215d4e6c90b9c119f1267862d83833ba5b6ea9c28c5df4ebefe4265e26f2f53",
      unpack: "en-ru-uk.tzf",
      unpackedSize: 38257705,
    },
    {
      name: "silero_vad.onnx.gz",
      size: 1936861,
      digest:
        "4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13",
      unpack: "silero_vad.onnx",
      unpackedSize: 2204103,
    },
    {
      name: "tinypar.tpar.gz",
      size: 714826,
      digest:
        "cc84c450dd4e4fd84932e09f1e4154cced22ce2026a2e949d26ceeca072a4d50",
      unpack: "tinypar.tpar",
      unpackedSize: 809036,
    },
  ],
};

function programs(platform = process.platform, arch = process.arch) {
  if (platform !== "win32") return ["tinyasr-worker"];
  return arch === "arm64" ? ["tinyasr-worker.exe"] : ["tinyasr-worker.exe"];
}
const files = (platform = process.platform, arch = process.arch) => [
  ...programs(platform, arch),
  "LICENSE",
];

// Mono PCM16 16 kHz, as speech.js writes it. Returns the raw PCM16 slice.
function pcm16(audio) {
  const clip = Buffer.isBuffer(audio)
    ? audio
    : Buffer.from(audio.buffer, audio.byteOffset, audio.byteLength);
  if (
    clip.length < 44 ||
    clip.toString("latin1", 0, 4) !== "RIFF" ||
    clip.toString("latin1", 8, 12) !== "WAVE"
  )
    throw Error("Unsupported audio.");
  let pos = 12;
  let fmt = null;
  while (pos + 8 <= clip.length) {
    const id = clip.toString("latin1", pos, pos + 4);
    const size = clip.readUInt32LE(pos + 4);
    pos += 8;
    const end = Math.min(clip.length, pos + size);
    if (id === "fmt " && end - pos >= 16) {
      fmt = {
        format: clip.readUInt16LE(pos),
        channels: clip.readUInt16LE(pos + 2),
        sampleRate: clip.readUInt32LE(pos + 4),
        bits: clip.readUInt16LE(pos + 14),
      };
    } else if (id === "data") {
      if (
        !fmt ||
        fmt.format !== 1 ||
        fmt.channels !== 1 ||
        fmt.sampleRate !== 16000 ||
        fmt.bits !== 16 ||
        end <= pos
      )
        throw Error("Unsupported audio.");
      return clip.subarray(pos, end);
    }
    pos = end + (size & 1);
  }
  throw Error("Unsupported audio.");
}

const complete = (dir) =>
  !!dir &&
  tinyasr.files.every(({ unpack, unpackedSize }) => {
    try {
      return fs.statSync(path.join(dir, unpack)).size === unpackedSize;
    } catch {
      return false;
    }
  });

const threads = () => Math.min(4, Math.max(1, os.availableParallelism() - 1));
const idleTime = 10 * 60000;

class TinyAsrModel {
  constructor({
    dir,
    folder,
    platform = process.platform,
    arch = process.arch,
    spawn = childProcess.spawn,
    prioritize = os.setPriority,
    words = () => [],
    lang = "en",
    beam = 4,
    timeout = 60000,
  }) {
    Object.assign(this, {
      dir,
      folder,
      platform,
      arch,
      spawn,
      prioritize,
      words,
      lang,
      beam,
      timeout,
    });
    this.waiting = [];
    this.queue = Promise.resolve();
  }
  available() {
    return (
      !!this.dir &&
      programs(this.platform, this.arch).every((name) =>
        fs.existsSync(path.join(this.dir, name)),
      )
    );
  }
  ready() {
    return this.available() && complete(this.folder);
  }
  borrows() {
    return false;
  }
  start() {
    if (this.closed) return Promise.reject(Error("TB is closing."));
    if (this.child && this.started) return Promise.resolve();
    this.starting ??= this.open().finally(() => (this.starting = null));
    return this.starting;
  }
  async open() {
    if (!this.available() || !complete(this.folder))
      throw Error("The voice model isn’t here.");
    const program = path.join(this.dir, programs(this.platform, this.arch)[0]);
    const child = (this.child = this.spawn(program, [], {
      cwd: this.folder,
      windowsHide: true,
      stdio: ["pipe", "pipe", "ignore"],
    }));
    const rl = readline.createInterface({ input: child.stdout });
    this.rl = rl;
    rl.on("line", (line) => {
      const next = this.waiting.shift();
      if (!next) return;
      try {
        const message = JSON.parse(line);
        if (message?.ok === false)
          next.reject(Error(message.error || "TinyASR failed."));
        else next.resolve(message);
      } catch {
        next.reject(Error("Voice returned an unreadable answer."));
      }
    });
    child.stdin.on("error", () => {});
    child.once("exit", () => {
      if (this.child !== child) return;
      this.child = this.started = this.rl = null;
      this.fail(Error("Voice stopped unexpectedly. Try again."));
    });
    if (this.platform === "win32" && child.pid) {
      try {
        this.prioritize(child.pid, os.constants.priority.PRIORITY_ABOVE_NORMAL);
      } catch {
        // It’s only slower.
      }
    }
    let timer;
    try {
      const [tzf, vad, para] = tinyasr.files.map((f) => f.unpack);
      const reply = await Promise.race([
        this.ask(`LOAD\t${threads()}\t${tzf}\t${vad}\t${para}\n`),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(Error("Timeout")), this.timeout);
        }),
      ]);
      this.inferenceMs = reply.warm_ms ?? 0;
      this.started = true;
      this.rest();
    } catch (error) {
      if (this.child === child) this.stop();
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }
  ask(header, payload) {
    const { child } = this;
    if (!child || !child.stdin.writable)
      return Promise.reject(Error("Voice stopped unexpectedly. Try again."));
    return new Promise((resolve, reject) => {
      this.waiting.push({ resolve, reject });
      child.stdin.write(header);
      if (payload?.length) child.stdin.write(payload);
    });
  }
  fail(error) {
    while (this.waiting.length) this.waiting.shift().reject(error);
  }
  async read(audio, signal) {
    const before = this.queue;
    const done = Promise.withResolvers();
    this.queue = done.promise;
    const stopped = Promise.withResolvers();
    const stop = () => stopped.reject(signal.reason);
    stopped.promise.catch(() => {});
    if (signal.aborted) stop();
    signal.addEventListener("abort", stop, { once: true });
    let work;
    try {
      await Promise.race([before, stopped.promise]);
      clearTimeout(this.idle);
      const raw = pcm16(audio);
      const count = raw.length >> 1;
      const phrases = names(this.words()).join("|");
      work = this.ask(
        `READ\t${count}\t${this.lang}\t${this.beam}\t${phrases}\n`,
        raw.subarray(0, count * 2),
      );
      const { text, took_ms } = await Promise.race([work, stopped.promise]);
      this.inferenceMs = took_ms;
      return String(text ?? "").trim();
    } catch (error) {
      if (work && error?.name === "TimeoutError") this.stop();
      throw error;
    } finally {
      signal.removeEventListener("abort", stop);
      Promise.allSettled([before, work]).then(() => {
        done.resolve();
        this.rest();
      });
    }
  }
  rest() {
    clearTimeout(this.idle);
    this.idle = setTimeout(() => this.stop(), idleTime);
    this.idle.unref?.();
  }
  stop() {
    clearTimeout(this.idle);
    const { child, rl } = this;
    this.child = this.started = this.rl = null;
    rl?.close();
    child?.stdin?.end();
    child?.kill();
    this.fail(Error("Voice stopped unexpectedly. Try again."));
  }
  close() {
    this.closed = true;
    this.stop();
  }
}

module.exports = { TinyAsrModel, files, pcm16, programs, tinyasr };
