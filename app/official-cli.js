// Use an AI plan through the maker's own program, which the person installed and
// signed in to. TB starts that program unchanged. It never reads, copies or
// asks for the sign-in. The program may only answer or propose steps, and
// TB checks and runs those like any other model's.
const { randomUUID } = require("node:crypto");
const { accessSync, constants, statSync } = require("node:fs");
const { homedir } = require("node:os");
const { delimiter, isAbsolute, join } = require("node:path");
const { Refused } = require("./connections");
const { proxyVariables } = require("./proxy");
const { WhisperGateway } = require("./vercel");

const windows = process.platform === "win32";
const missing = (service) =>
  new Refused("{service} isn’t on this computer. Install it, then try again.", {
    service,
  });
const signedOut = (service) =>
  new Refused("Sign in to {service} first, then try again.", { service });
const overLimit = (service) =>
  new Refused("{service} usage limit reached. Try again later.", { service });
const usedTool = (service) =>
  new Refused("{service} tried to use a tool of its own, so TB stopped it.", {
    service,
  });
const noAnswer = (service) =>
  new Refused("{service} stopped without an answer. Try again.", { service });
const failed = (service) =>
  new Refused("{service} couldn’t answer. Check the model in Settings.", {
    service,
  });

// Only whole paths. A relative entry in PATH could name a file in any folder.
function find(name, folders, env = process.env) {
  const file = windows && !name.includes(".") ? name + ".exe" : name;
  const search = (env.PATH ?? env.Path ?? "").split(delimiter);
  for (const folder of [...folders, ...search]) {
    if (!folder || !isAbsolute(folder)) continue;
    const program = join(folder, file);
    try {
      if (!statSync(program).isFile()) continue;
      accessSync(program, constants.X_OK);
      return program;
    } catch {
      // Try the next folder.
    }
  }
}
const homeFolders = (...paths) => paths.map((path) => join(homedir(), path));

// Pass on what a program needs to start and find its own sign-in. Everything
// else stays here, above all keys, which would bill another account.
const needed =
  /^(?:PATH|PATHEXT|HOME|HOMEDRIVE|HOMEPATH|USERPROFILE|APPDATA|LOCALAPPDATA|PROGRAMDATA|SYSTEMROOT|SYSTEMDRIVE|WINDIR|COMSPEC|TEMP|TMP|TMPDIR|USER|USERNAME|USERDOMAIN|LOGNAME|SHELL|LANG|LC_\w+|TZ|XDG_\w+|DBUS_SESSION_BUS_ADDRESS|SSL_CERT_FILE|SSL_CERT_DIR|NODE_EXTRA_CA_CERTS|CLAUDE_CONFIG_DIR|PUKU_CONFIG_DIR)$/i;
function environment(env = process.env) {
  return {
    ...Object.fromEntries(
      Object.entries(env).filter(([name]) => needed.test(name)),
    ),
    ...proxyVariables(env),
  };
}

const picture = /^data:(image\/(?:jpeg|png));base64,([a-zA-Z0-9+/]+={0,2})$/;
// These programs take one message, so write the earlier turns out in it.
function turns(messages) {
  const parts = [];
  const say = (text) => parts.push({ text });
  for (const { role, content, tool_calls: calls } of messages) {
    if (role === "system") continue;
    if (role === "tool") say("Result of those steps: " + content);
    else if (calls?.length)
      say("You returned these steps: " + calls[0].function.arguments);
    else if (role === "assistant") say("You replied: " + content);
    else if (typeof content === "string") say("The person said: " + content);
    else
      for (const part of content) {
        if (part.type === "text") say(part.text);
        if (part.type !== "image_url") continue;
        const [, type, data] = picture.exec(part.image_url.url) ?? [];
        if (!data) throw Error("Missing screen image.");
        parts.push({ image: { type, data } });
      }
  }
  return parts;
}
function rules(messages, tool) {
  const system = messages.find(({ role }) => role === "system")?.content ?? "";
  return tool
    ? system +
        "\n\nYou have no tools here. Where these rules mention calling desktop, return its steps instead. TB runs them and sends you the updated screen. When the request is finished, or to answer a question, return a reply and no steps. Never return both.\n\n" +
        tool.description
    : system + "\n\nYou have no tools here. Answer in plain text.";
}
const schema = ({ parameters }) => ({
  type: "object",
  properties: {
    steps: parameters.properties.steps,
    reply: { type: "string", description: "The final answer, in plain text." },
  },
  additionalProperties: false,
});

// The two things a program can say, in the form every other service uses. The
// ID is made here, so one from the program can't come back and run twice.
const answer = (content) => ({ role: "assistant", content });
const proposal = (args) => ({
  role: "assistant",
  content: null,
  tool_calls: [
    {
      id: randomUUID(),
      type: "function",
      function: { name: "desktop", arguments: args },
    },
  ],
});
function fromPlan(plan) {
  const { steps, reply } = plan ?? {};
  if (Array.isArray(steps) && steps.length)
    return proposal(JSON.stringify({ steps }));
  return answer(typeof reply === "string" ? reply : "");
}

// How long a check may be ahead of the request it's for, in milliseconds.
const recent = 10000;
function unlessAborted(work, signal) {
  const stopped = Promise.withResolvers();
  const abort = () => stopped.reject(signal.reason);
  signal.addEventListener("abort", abort, { once: true });
  return Promise.race([work, stopped.promise]).finally(() =>
    signal.removeEventListener("abort", abort),
  );
}

class OfficialClient extends WhisperGateway {
  static endpoint = "official-cli:";

  constructor(key, callbacks, fallback = fetch) {
    // Local speech recognition uses the same request function.
    super(null, callbacks, (url, init) =>
      url === OfficialClient.endpoint ? this.send(init) : fallback(url, init),
    );
  }
  // Both the sign-in check and the program take a moment to start. Call this as
  // soon as a request is likely. It sends nothing.
  begin() {
    if (this.closed) return;
    this.standBy?.();
    const now = performance.now();
    if (this.checking && now - this.checking.at < recent) return;
    this.stopping ??= new AbortController();
    const done = this.check(this.stopping.signal);
    const checking = { at: now, done };
    this.checking = checking;
    // Someone may sign in right after this. A failure counts only for a request
    // that was already waiting for it.
    done.catch(() => {
      if (this.checking === checking) this.checking = null;
    });
  }
  ask(...args) {
    this.begin();
    return super.ask(...args);
  }
  // Someone started to speak.
  interrupt() {
    super.interrupt();
    this.begin();
  }
  async voiceReady() {
    this.begin();
    return super.voiceReady();
  }
  close() {
    super.close();
    this.stopping?.abort(Error("Cancelled"));
  }
  async send({ body, signal }) {
    const { model, messages, tools } = JSON.parse(body);
    signal.throwIfAborted();
    // The account can change between two requests. Wait for the check before the
    // first picture of each one is sent. Each check counts for one request.
    if (messages.at(-1).role === "user" && !this.checked(messages)) {
      this.begin();
      const { done } = this.checking;
      this.checking = null;
      await unlessAborted(done, signal);
    }
    const message = await this.reply({
      model,
      messages,
      tool: tools?.[0].function,
      signal,
    });
    signal.throwIfAborted();
    return Response.json({
      choices: [
        { message, finish_reason: message.tool_calls ? "tool_calls" : "stop" },
      ],
    });
  }
  // Later rounds of one request carry the steps of the earlier ones.
  checked(messages) {
    return messages.some(({ tool_calls: calls }) => calls?.length);
  }
  // Only sentences written here are shown. A program's own could hold anything.
  failure(error) {
    if (error instanceof Refused)
      return this.tr?.(error.text, error.values) ?? error.message;
    if (error?.name === "TimeoutError") return super.failure(error);
    const { label: service } = this.constructor;
    return this.failure(failed(service));
  }
}

module.exports = {
  OfficialClient,
  answer,
  environment,
  failed,
  find,
  fromPlan,
  homeFolders,
  missing,
  noAnswer,
  overLimit,
  proposal,
  rules,
  schema,
  signedOut,
  turns,
  usedTool,
};
