// Voice models that run at a service, for people who choose one and enter their
// own key. TB sends the clip there and keeps nothing. If the service can't
// answer, a model on this computer reads the same clip.
const { hintNames } = require("./voice-model");
const { keepKey, readKey, slots } = require("./providers");

const services = {
  groq: {
    name: "Groq",
    root: "https://api.groq.com/openai/v1",
    prefix: /^gsk_/,
    fields: () => [
      ["model", "whisper-large-v3-turbo"],
      ["language", "en"],
      ["temperature", "0"],
      ["prompt", hintNames.join(", ") + "."],
    ],
  },
  openai: {
    name: "OpenAI",
    root: "https://api.openai.com/v1",
    prefix: /^sk-(?!or-|tr-|ant-)/,
    // This model takes these two as lists, and no single language.
    fields: () => [
      ["model", "gpt-transcribe"],
      ["languages[]", "en"],
      ...hintNames.map((name) => ["keywords[]", name]),
    ],
  },
};
// A clip that gets no answer goes to the model on this computer. Don't make
// people wait for the same problem again with every sentence.
const pause = 60000;
const limit = 10000;

class CloudVoice {
  constructor({
    id,
    key,
    request = fetch,
    now = Date.now,
    changed = () => {},
  }) {
    Object.assign(this, { id, key, request, now, changed });
    this.service = services[id];
    this.cloud = true;
    this.name = this.service.name;
    this.problem = "";
    this.restUntil = 0;
  }
  ready() {
    try {
      return !!this.key();
    } catch {
      return false;
    }
  }
  async start() {
    if (!this.ready()) throw Error(`Add your ${this.name} API key first.`);
  }
  resting() {
    return this.now() < this.restUntil;
  }
  // A new key gets a new try.
  fresh() {
    this.restUntil = 0;
    this.problem = "";
  }
  failed(problem) {
    this.restUntil = this.now() + pause;
    if (problem === this.problem) return;
    this.problem = problem;
    this.changed();
  }
  async send(path, key, options) {
    const { name, root } = this.service;
    let res;
    try {
      res = await this.request(root + path, {
        ...options,
        headers: { Authorization: "Bearer " + key },
        redirect: "error",
      });
    } catch (error) {
      if (error?.name === "AbortError" || error?.name === "TimeoutError")
        throw error;
      throw Error(`TB can’t reach ${name}. Check your internet connection.`);
    }
    if (res.ok) return res;
    await res.body?.cancel().catch(() => {});
    throw Error(
      res.status === 401
        ? `${name} doesn’t accept this API key.`
        : res.status === 402 || res.status === 429
          ? `Your ${name} account has reached a limit.`
          : `${name} couldn’t answer (${res.status}).`,
    );
  }
  // Only asks for the list of models. Some keys may not read it, but they work.
  async check(key) {
    const signal = AbortSignal.timeout(limit);
    try {
      const res = await this.send("/models", key, { signal });
      await res.body?.cancel().catch(() => {});
    } catch (error) {
      if (error.name === "TimeoutError")
        throw Error(`${this.name} didn’t answer. Try again.`);
      if (!/\((?:403|404)\)/.test(error.message)) throw error;
    }
  }
  async read(audio, signal) {
    // As much again for every half minute of speech.
    const time = AbortSignal.timeout(
      limit * Math.ceil(1 + audio.length / 960000),
    );
    const form = new FormData();
    form.append(
      "file",
      new Blob([audio], { type: "audio/wav" }),
      "command.wav",
    );
    for (const [name, value] of this.service.fields()) form.append(name, value);
    try {
      const res = await this.send("/audio/transcriptions", this.key(), {
        method: "POST",
        body: form,
        signal: AbortSignal.any([signal, time]),
      });
      const data = await res.json();
      if (typeof data?.text !== "string")
        throw Error(`${this.name} couldn’t answer.`);
      if (this.problem) {
        this.fresh();
        this.changed();
      }
      return data.text;
    } catch (error) {
      signal.throwIfAborted();
      const problem =
        time.aborted || error instanceof SyntaxError
          ? `${this.name} didn’t answer in time.`
          : error.message;
      this.failed(problem);
      throw Error(problem);
    }
  }
  stop() {}
  close() {}
}

// The settings with this key in them. It has to look like one of this service.
function withVoiceKey(config, id, text, storage, env) {
  const { name, prefix } = services[id];
  const key = typeof text === "string" ? text.trim() : "";
  if (!key) throw Error(`Enter your ${name} API key.`);
  if (key.length > 500 || /\s/.test(key) || !prefix.test(key))
    throw Error(`This isn’t an API key from ${name}.`);
  return keepKey(config, id, key, storage, env);
}
const voiceKey = (id, config, storage, env) =>
  readKey(id, config, storage, env) || "";
// The AI can use the same key. Then it stays.
const sharedKey = (id, provider) => slots[id] === slots[provider];
module.exports = { CloudVoice, services, sharedKey, voiceKey, withVoiceKey };
