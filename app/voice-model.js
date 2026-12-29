// A better voice model that people can choose: Parakeet TDT 0.6B v2 by NVIDIA,
// the one that FreeVoice uses. TB brings the program, sherpa-onnx, and downloads
// the model once. If FreeVoice is installed, TB reads its copy instead.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

// The version that FreeVoice installs.
const source =
  "https://huggingface.co/csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-int8/resolve/84b478d541cdbf0c296a7ab5f1e20a6f8f998114/";
const parakeet = {
  id: "parakeet",
  source,
  needs: { memory: 4, storage: 1.2 },
  files: [
    {
      name: "encoder.int8.onnx",
      size: 652282309,
      digest:
        "92a10bd9c23936ea0566c29f963bc57c2a5df4261b6a8921c39abea66557ca8b",
    },
    {
      name: "decoder.int8.onnx",
      size: 7257753,
      digest:
        "4d097bae3bac5c96018d5293ba39f1b657296102b142affda40378f38b020f41",
    },
    {
      name: "joiner.int8.onnx",
      size: 1739080,
      digest:
        "77a29f3e5ac7d37074e0af465391b80f314015d5b97f0f90c6c7767f1d56f428",
    },
    {
      name: "tokens.txt",
      size: 9384,
      digest:
        "ec182b70dd42113aff6c5372c75cac58c952443eb22322f57bbd7f53977d497d",
    },
  ],
};
const freeVoice = (env = process.env) =>
  env.LOCALAPPDATA &&
  path.join(
    env.LOCALAPPDATA,
    "FreeVoice",
    "models",
    "parakeet-tdt-0.6b-v2-int8",
  );
const complete = (dir) =>
  !!dir &&
  parakeet.files.every(({ name, size }) => {
    try {
      return fs.statSync(path.join(dir, name)).size === size;
    } catch {
      return false;
    }
  });

// The names it should know how to spell. Everyday words stay out, or it would
// hear “paint” and “word” as apps.
const known = [
  ...["Claude", "Claude Code", "ChatGPT", "Codex", "Gemini", "Antigravity"],
  ...["Puku", "Telegram", "WhatsApp", "Gmail", "YouTube", "Spotify", "GitHub"],
];
const everyday =
  /^(?:the |my |microsoft |windows )?(?:access|calculator|calendar|camera|clock|contacts|copilot|feedback|files?|game bar|games?|help|home|mail|maps|media player|movies|music|news|notes?|paint|people|phone link|photos|print|project|record(?:er)?|run|search|settings|setup|start|sticky notes|store|sync|teams|tips|to do|tools?|update|videos?|voice|weather|word|xbox)\b/i;
function names(apps) {
  const usable = apps.filter(
    (name) =>
      /^[A-Za-z][A-Za-z0-9 .+-]{3,24}$/.test(name) && !everyday.test(name),
  );
  return [...new Set([...known, ...usable])].slice(0, 80);
}

const idleTime = 10 * 60000;
// The same work as Whisper's server, in a process of its own: a problem in the
// model can't end TB, and its memory is free again when it isn't needed.
class VoiceModel {
  constructor({
    folder,
    fork,
    engine = () => {
      try {
        return require.resolve("sherpa-onnx-win-x64");
      } catch {}
    },
    supported = process.platform === "win32" && process.arch === "x64",
    shared = freeVoice(),
    words = () => [],
    timeout = 60000,
    prioritize = os.setPriority,
  }) {
    Object.assign(this, { folder, fork, supported, shared, words, timeout });
    Object.assign(this, { prioritize });
    this.engine = supported ? engine() : undefined;
    this.waiting = new Map();
    this.queue = Promise.resolve();
    this.last = 0;
  }
  available() {
    return !!this.engine;
  }
  // Its own copy wins, so TB keeps working if somebody removes FreeVoice.
  place() {
    if (complete(this.folder)) return this.folder;
    if (complete(this.shared)) return this.shared;
  }
  // Whether FreeVoice's copy would still be there without TB's own.
  borrows() {
    return complete(this.shared);
  }
  ready() {
    return this.available() && !!this.place();
  }
  // Resolves when the model has read a silent clip.
  start() {
    if (this.closed) return Promise.reject(Error("TB is closing."));
    if (this.child && this.started) return Promise.resolve();
    this.starting ??= this.open().finally(() => (this.starting = null));
    return this.starting;
  }
  async open() {
    const model = this.place();
    if (!this.engine || !model) throw Error("The voice model isn’t here.");
    fs.mkdirSync(this.folder, { recursive: true });
    const child = (this.child = this.fork(this.folder));
    child.on("message", (message) => {
      const waiting = this.waiting.get(message?.id);
      this.waiting.delete(message?.id);
      if (message?.error) waiting?.reject(Error(message.error));
      else waiting?.resolve(message);
    });
    child.once("exit", () => {
      if (this.child !== child) return;
      this.child = this.started = null;
      this.fail(Error("Voice stopped unexpectedly. Try again."));
    });
    child.once("spawn", () => {
      // Someone waits for their words. See whisper.js.
      try {
        if (child.pid)
          this.prioritize(
            child.pid,
            os.constants.priority.PRIORITY_ABOVE_NORMAL,
          );
      } catch {
        // It’s only slower.
      }
    });
    let timer;
    try {
      const { took } = await Promise.race([
        this.ask({ load: { engine: this.engine, model } }),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(Error("Timeout")), this.timeout);
        }),
      ]);
      this.inferenceMs = took;
      this.started = true;
      this.rest();
    } catch (error) {
      if (this.child === child) this.stop();
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }
  ask(message) {
    const { child } = this;
    if (!child)
      return Promise.reject(Error("Voice stopped unexpectedly. Try again."));
    const id = ++this.last;
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject });
      child.postMessage({ id, ...message });
    });
  }
  fail(error) {
    for (const { reject } of this.waiting.values()) reject(error);
    this.waiting.clear();
  }
  // One clip at a time. A clip nobody waits for any more is never read.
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
      work = this.ask({ audio, words: names(this.words()) });
      const { text, took } = await Promise.race([work, stopped.promise]);
      this.inferenceMs = took;
      return text;
    } catch (error) {
      // A model that takes this long won't answer the next one either.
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
  // It needs about 0.8 GB of memory, so it ends when nobody has talked a while.
  rest() {
    clearTimeout(this.idle);
    this.idle = setTimeout(() => this.stop(), idleTime);
    this.idle.unref?.();
  }
  stop() {
    clearTimeout(this.idle);
    const { child } = this;
    this.child = this.started = null;
    child?.kill();
    this.fail(Error("Voice stopped unexpectedly. Try again."));
  }
  close() {
    this.closed = true;
    this.stop();
  }
}
module.exports = { VoiceModel, freeVoice, hintNames: known, names, parakeet };
