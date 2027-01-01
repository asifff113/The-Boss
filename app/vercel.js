const ChatCompletions = require("./chat-completions");
const { complete } = require("./complete");
const { ready, transcribe } = require("./local-services");
const { normalizeBaseUrl, chatCompletionsPath } = require("./gateway-url");
const { validModel, hasCapability, withEfforts } = require("./providers");

const base = "https://ai-gateway.vercel.sh/v1";
async function gatewayModels(request = fetch) {
  const response = await request(base + "/models", {
    signal: AbortSignal.timeout(8000),
    redirect: "error",
  });
  if (!response.ok) throw Error("Vercel AI Gateway model list unavailable.");
  const { data } = await response.json();
  return data
    .filter(
      (m) =>
        validModel("vercel", m?.id) &&
        m.type === "language" &&
        hasCapability(m.modalities?.input, "image") &&
        hasCapability(m.modalities?.output, "text") &&
        (m.supported_parameters == null
          ? hasCapability(m.tags, "tool-use")
          : hasCapability(m.supported_parameters, "tools")) &&
        !/(?:-|:|\/)batch$/.test(m.id),
    )
    .map((m) => ({ id: m.id, ...withEfforts(m) }))
    .sort((a, b) => a.id.localeCompare(b.id));
}

class WhisperGateway extends ChatCompletions {
  static rate = 16000;

  constructor(...args) {
    super(...args);
    this.speech.useLocalTranscription(
      (audio, signal, options) =>
        transcribe(audio, this.request, signal, this.tr, options),
      this.partial && ((text) => this.partial(text)),
      (text) => complete(text, this.shortcuts),
      { pause: this.pause, joins: this.joins, alone: this.alone },
    );
  }
  voiceReady() {
    return ready("whisper", this.request);
  }
}
class Vercel extends WhisperGateway {
  static stream = true;
  static label = "Vercel AI Gateway";
  static endpoint = base + "/chat/completions";
  options() {
    return this.effort ? { reasoning: { effort: this.effort } } : {};
  }
}

class CustomGateway extends WhisperGateway {
  static label = "Custom gateway";

  constructor(key, options, request) {
    super(key, options, request);
    const root = normalizeBaseUrl(options.baseUrl);
    this.endpoint = root + chatCompletionsPath(root);
  }
  // Only if the server's own list offers it, so others never see the field.
  options() {
    return this.effort ? { reasoning_effort: this.effort } : {};
  }
}

module.exports = { Vercel, CustomGateway, WhisperGateway, gatewayModels };
