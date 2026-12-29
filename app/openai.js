const { WhisperGateway } = require("./vercel");
const { events, cutOffReply } = require("./chat-stream");
const { desktopTool } = require("./zoom");

// OpenAI's current models only call tools through the Responses API. The rest
// of a request is the same as for the other services, so translate both ways.
function input(messages) {
  return messages.flatMap((message) => {
    const { role, content } = message;
    if (role === "system") return [];
    if (role === "tool")
      return {
        type: "function_call_output",
        call_id: message.tool_call_id,
        output: content,
      };
    // Replay every item, including encrypted reasoning, in its original order.
    if (message.output) return message.output;
    if (role === "assistant") return { role, content };
    return {
      role,
      content:
        typeof content === "string"
          ? content
          : content.map((part) =>
              part.type === "image_url"
                ? { type: "input_image", image_url: part.image_url.url }
                : { type: "input_text", text: part.text },
            ),
    };
  });
}

async function readResponse(response, signal, onText) {
  let text = "";
  for await (const event of events(response.body, signal)) {
    if (event?.type === "response.output_text.delta") {
      if (typeof event.delta !== "string") break;
      text += event.delta;
      onText?.(text);
    }
    if (
      event?.type === "response.incomplete" &&
      event.response?.incomplete_details?.reason === "max_output_tokens"
    )
      throw cutOffReply();
    if (
      ["response.failed", "response.incomplete", "error"].includes(event?.type)
    )
      throw Error("The model stream failed.");
    if (event?.type !== "response.completed") continue;
    const output = event.response?.output;
    if (event.response?.status !== "completed" || !Array.isArray(output)) break;
    const calls = output.filter((item) => item?.type === "function_call");
    if (calls.some((call) => call.status && call.status !== "completed")) break;
    const parts = output
      .filter((item) => item?.type === "message")
      .flatMap((item) => (Array.isArray(item.content) ? item.content : []));
    const content = parts
      .filter((part) => part?.type === "output_text")
      .map((part) => part.text)
      .join("");
    const refusal = parts.find((part) => part?.type === "refusal")?.refusal;
    return {
      role: "assistant",
      content: content || refusal || null,
      output,
      ...(calls.length
        ? {
            tool_calls: calls.map((call) => ({
              id: call.call_id,
              type: "function",
              function: { name: call.name, arguments: call.arguments },
            })),
          }
        : {}),
    };
  }
  // The stream ended early. Never act on part of a reply.
  throw Error("The model sent an invalid response.");
}

async function catalogue(url, headers, service, request) {
  const response = await request(url, {
    headers,
    signal: AbortSignal.timeout(8000),
    redirect: "error",
  });
  if (!response.ok) throw Error(service + " model list unavailable.");
  return response.json();
}
const version = (id) => Number(/\d+(?:\.\d+)?/.exec(id)?.[0] ?? 0);
const newestFirst = (a, b) =>
  version(b.id) - version(a.id) || a.id.localeCompare(b.id);
// OpenAI lists every model a key can use, with nothing about what it does. The
// general ones since GPT-5.2 see pictures and work with this API. Pro models
// take minutes for each step.
async function openaiModels(key, request = fetch) {
  if (!key) return [];
  const { data } = await catalogue(
    "https://api.openai.com/v1/models",
    { Authorization: "Bearer " + key },
    "OpenAI",
    request,
  );
  return (Array.isArray(data) ? data : [])
    .filter(
      (m) =>
        /^gpt-\d+(?:\.\d+)?(?:-(?:astra|sol|terra|luna|mini))?$/.test(m?.id) &&
        version(m.id) >= 5.2,
    )
    .map(({ id }) => ({ id }))
    .sort(newestFirst);
}
// Google also lists models for pictures, speech and robots under these names.
async function googleModels(key, request = fetch) {
  if (!key) return [];
  const { models } = await catalogue(
    "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000",
    { "x-goog-api-key": key },
    "Google",
    request,
  );
  return (Array.isArray(models) ? models : [])
    .filter(
      (m) =>
        typeof m?.name === "string" &&
        m.thinking === true &&
        m.supportedGenerationMethods?.includes?.("generateContent"),
    )
    .map((m) => ({ id: m.name.replace(/^models\//, "") }))
    .filter(
      ({ id }) =>
        /^gemini-[a-z0-9.-]{1,80}$/.test(id) &&
        !/image|tts|live|audio|embed|robotics|computer|transcribe|omni|banana|decision|latest|-\d{2}-\d{4}$/.test(
          id,
        ),
    )
    .sort(newestFirst);
}

class OpenAI extends WhisperGateway {
  static label = "OpenAI";
  static endpoint = "https://api.openai.com/v1/responses";
  payload(messages, dialogue) {
    const { name, description, parameters } = desktopTool(this);
    return {
      model: this.model,
      stream: true,
      // Ask OpenAI not to keep the screenshots and replies.
      store: false,
      reasoning: { effort: this.effort || "low" },
      parallel_tool_calls: false,
      instructions: messages.find(({ role }) => role === "system")?.content,
      input: input(messages),
      tools: dialogue
        ? undefined
        : [{ type: "function", name, description, parameters, strict: false }],
    };
  }
  read(response, signal, onText) {
    return readResponse(response, signal, onText);
  }
}

// Google's quick models, without sending them your voice.
class Google extends WhisperGateway {
  static stream = true;
  static label = "Google";
  static endpoint =
    "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";
  options() {
    return { reasoning_effort: this.effort || "low" };
  }
}
module.exports = {
  OpenAI,
  Google,
  openaiModels,
  googleModels,
  input,
  readResponse,
};
