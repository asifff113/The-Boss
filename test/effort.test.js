const test = require("node:test");
const assert = require("node:assert/strict");
const { knownEfforts, usualEffort, modelName } = require("../app/ai");
const {
  codexModels,
  routerModels,
  saveConfig,
  chosenEffort,
} = require("../app/providers");
const { gatewayModels, Vercel, CustomGateway } = require("../app/vercel");
const { TrustedRouter, trustedRouterModels } = require("../app/trustedrouter");
const { OpenRouter, OpenRouterText } = require("../app/openrouter");
const { DeepSeek } = require("../app/deepseek");
const { OpenAI, Google, openaiModels, googleModels } = require("../app/openai");
const { flags } = require("../app/claude");
const { inspectServer } = require("../app/connections");

const usual = ["low", "medium", "high"];
const storage = {
  isEncryptionAvailable: () => true,
  encryptString: (text) => Buffer.from(text),
};
const save = (config, choice) =>
  saveConfig(config, { preferences: "", ...choice }, storage, {});

test("models without a list of efforts get the ones their maker documents", () => {
  const max = [...usual, "xhigh", "max"];
  for (const [connection, id, list] of [
    ["claude", "sonnet", max],
    ["openai", "gpt-6.1-terra", ["none", ...max]],
    ["openai", "gpt-6-sol", ["none", ...max]],
    // These two refuse a request that turns thinking off.
    ["openai", "gpt-6.2-sol", max],
    ["openai", "gpt-6.3-astra", max],
    ["openai", "gpt-5.4-mini", ["none", ...usual, "xhigh"]],
    ["openai", "something-else", usual],
    ["google", "gemini-4-neon", [...usual, "xhigh"]],
    ["google", "gemini-4-carbon", usual],
    ["deepseek", "deepseek-flash", ["none", "low", "high", "max"]],
    ["vercel", "openai/gpt-6.1-terra", []],
    ["here", "qwen3-vl-2b", []],
  ])
    assert.deepEqual(knownEfforts(connection, id), list, connection + id);
});

test("the services' own lists say which efforts a model has", async () => {
  const picture = { architecture: { input_modalities: ["image"] } };
  const base = { ...picture, supported_parameters: ["tools"] };
  const router = routerModels([
    {
      ...base,
      id: "a/always",
      reasoning: {
        mandatory: true,
        supported_efforts: ["high", "low", "new"],
        default_effort: "high",
      },
    },
    {
      ...base,
      id: "b/off",
      reasoning: {
        mandatory: false,
        supported_efforts: ["low", "none"],
        default_effort: "low",
      },
    },
    { ...base, id: "c/all", reasoning: { supported_efforts: null } },
    { ...base, id: "d/one", reasoning: { supported_efforts: ["high"] } },
    { ...base, id: "e/none" },
  ]);
  assert.deepEqual(
    router.map(({ id, efforts, effort }) => [id, efforts, effort]),
    [
      ["a/always", ["low", "high"], "high"],
      ["b/off", ["none", "low"], "none"],
      ["c/all", [...usual, "xhigh", "max"], undefined],
      ["d/one", undefined, undefined],
      ["e/none", undefined, undefined],
    ],
  );
  const [codex] = codexModels([
    {
      model: "gpt-6.2-sol",
      displayName: "GPT-6.2 Sol",
      inputModalities: ["image"],
      supportedReasoningEfforts: [
        { reasoningEffort: "medium" },
        { reasoningEffort: "low" },
      ],
    },
  ]);
  assert.deepEqual(codex.efforts, ["low", "medium"]);
  const json = (data) => async () => Response.json({ data });
  const [vercel] = await gatewayModels(
    json([
      {
        id: "a/b",
        type: "language",
        modalities: { input: ["image"], output: ["text"] },
        supported_parameters: ["tools"],
        reasoning_options: [
          { type: "toggle" },
          { type: "effort", values: ["none", "low"] },
        ],
      },
    ]),
  );
  assert.deepEqual(vercel, { id: "a/b", efforts: ["none", "low"] });
  const [trusted] = await trustedRouterModels(
    json([
      {
        id: "a/b",
        architecture: {
          input_modalities: ["image"],
          output_modalities: ["text"],
        },
        supported_parameters: ["tools"],
        reasoning: { mandatory: true, supported_efforts: ["low", "high"] },
      },
    ]),
  );
  assert.deepEqual(trusted, { id: "a/b", efforts: ["low", "high"] });
});

test("OpenAI and Google list the models that can see and act, newest first", async () => {
  const seen = [];
  const answer = (body) => async (url, init) => {
    seen.push([url, init.headers]);
    return Response.json(body);
  };
  const ids = [
    "gpt-5.2",
    "gpt-6.2-sol",
    "gpt-6.1-terra",
    "gpt-6.2-astra",
    "gpt-5.5-pro",
    "gpt-6-cyber",
    "gpt-5",
    "gpt-image-2.6-flare",
    "gpt-realtime-2.1",
    "text-embedding-3-large",
  ];
  const list = await openaiModels(
    "sk-key",
    answer({ data: ids.map((id) => ({ id })) }),
  );
  assert.deepEqual(
    list.map((m) => m.id),
    ["gpt-6.2-astra", "gpt-6.2-sol", "gpt-6.1-terra", "gpt-5.2"],
  );
  const google = (name, more) => ({
    name: "models/" + name,
    thinking: true,
    supportedGenerationMethods: ["generateContent"],
    ...more,
  });
  const gemini = await googleModels(
    "key",
    answer({
      models: [
        google("gemini-3.8-flash"),
        google("gemini-4-neon"),
        google("gemini-3-pro-image"),
        google("gemini-4-live"),
        google("gemma-4"),
        google("gemini-embedding-2"),
        google("gemini-old", { thinking: undefined }),
        google("gemini-4-odd", { supportedGenerationMethods: null }),
      ],
    }),
  );
  assert.deepEqual(
    gemini.map((m) => m.id),
    ["gemini-4-neon", "gemini-3.8-flash"],
  );
  // The key never goes into an address.
  assert(seen.every(([url]) => !url.includes("key")));
  assert.deepEqual(await openaiModels("", assert.fail), []);
  assert.deepEqual(await googleModels("", assert.fail), []);
  assert.equal(modelName("gpt-6.2-astra"), "GPT-6.2 Astra");
  assert.equal(modelName("gemini-3.8-flash"), "Gemini 3.8 Flash");
});

test("an effort is kept for its model only", () => {
  let config = save(
    {},
    { provider: "claude", model: "sonnet", effort: "high" },
  );
  assert.equal(chosenEffort(config, "claude"), "high");
  // Saving the same model again, as setup does, keeps it.
  config = save(config, { provider: "claude", model: "sonnet" });
  assert.equal(chosenEffort(config, "claude"), "high");
  config = save(config, {
    provider: "chatgpt",
    model: "gpt-6.1-terra",
    effort: "max",
  });
  assert.equal(chosenEffort(config, "claude"), "high");
  config = save(config, { provider: "claude", model: "opus" });
  assert.equal(chosenEffort(config, "claude"), "");
  assert.equal(chosenEffort(config, "chatgpt"), "max");
  assert.throws(
    () =>
      save(config, { provider: "claude", model: "opus", effort: "toString" }),
    /Choose an effort/,
  );
  // Somebody can edit the file.
  assert.equal(
    chosenEffort({ efforts: { claude: "constructor" } }, "claude"),
    "",
  );
  assert.equal(chosenEffort({ efforts: { claude: ["low"] } }, "claude"), "");
});

test("each service gets the effort in its own words, and the usual one without a choice", () => {
  const ask = (Client, model, effort) => {
    const client = new Client(
      "key",
      { model, effort, baseUrl: "http://127.0.0.1:1/v1", preferences: "" },
      assert.fail,
    );
    const { reasoning, reasoning_effort, thinking } = client.payload([
      { role: "system", content: "" },
    ]);
    return { reasoning, reasoning_effort, thinking };
  };
  const body = (more) => ({
    reasoning: undefined,
    reasoning_effort: undefined,
    thinking: undefined,
    ...more,
  });
  const nested = (effort) => body({ reasoning: { effort } });
  const flat = (reasoning_effort) => body({ reasoning_effort });
  for (const [Client, model, usual, high] of [
    [OpenAI, "gpt-6.1-terra", nested("low"), nested("high")],
    [Google, "gemini-4-neon", flat("low"), flat("high")],
    [OpenRouter, "openai/gpt-6.1-terra", nested("low"), nested("high")],
    [OpenRouterText, "a/b", body(), nested("high")],
    [Vercel, "a/b", body(), nested("high")],
    [TrustedRouter, "a/b", body(), nested("high")],
    [CustomGateway, "a/b", body(), flat("high")],
    [
      DeepSeek,
      "deepseek-flash",
      body({ thinking: { type: "disabled" } }),
      body({ thinking: { type: "enabled" }, reasoning_effort: "high" }),
    ],
  ]) {
    assert.deepEqual(ask(Client, model, ""), usual, Client.name);
    assert.deepEqual(ask(Client, model, "high"), high, Client.name);
  }
  assert.deepEqual(
    ask(DeepSeek, "deepseek-flash", "none"),
    body({ thinking: { type: "disabled" } }),
  );
  const effort = (options) => {
    const list = flags({ model: "opus", rulesFile: "r", ...options });
    return list[list.indexOf("--effort") + 1];
  };
  assert.equal(effort({}), "low");
  assert.equal(effort({ effort: "max" }), "max");
  assert.equal(usualEffort("openrouter", "anthropic/claude-haiku-5.5"), null);
});

test("reading a server's list for its efforts tests none of its models", async () => {
  const asked = [];
  const { models } = await inspectServer(
    "https://models.example/v1",
    "key",
    async (url) => {
      asked.push(String(url));
      return Response.json({
        data: [
          { id: "gpt-a", reasoning: { supported_efforts: ["low", "high"] } },
          { id: "gpt-b" },
        ],
      });
    },
    "",
    true,
  );
  assert.equal(asked.length, 1);
  assert.deepEqual(models, [
    { id: "gpt-a", sees: null, efforts: ["low", "high"] },
    { id: "gpt-b", sees: null },
  ]);
});
