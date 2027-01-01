const { WhisperGateway } = require("./vercel");
const { routerModels } = require("./providers");

const base = "https://api.trustedrouter.com/v1";

async function trustedRouterModels(request = fetch) {
  const response = await request(base + "/models", {
    signal: AbortSignal.timeout(8000),
    redirect: "error",
  });
  if (!response.ok) throw Error("TrustedRouter model list unavailable.");
  const data = (await response.json())?.data;
  if (!Array.isArray(data))
    throw Error("TrustedRouter model list unavailable.");
  const eligible = data.filter(
    (model) =>
      typeof model?.id === "string" &&
      /^[~a-zA-Z0-9._:/-]{1,160}$/.test(model.id) &&
      Array.isArray(model.architecture?.input_modalities) &&
      Array.isArray(model.architecture?.output_modalities) &&
      model.architecture.output_modalities.includes("text") &&
      Array.isArray(model.supported_parameters),
  );
  const models = new Map(
    routerModels(eligible).map(({ audio, ...m }) => [m.id, m]),
  );
  return [...models.values()].sort((a, b) => a.id.localeCompare(b.id));
}

class TrustedRouter extends WhisperGateway {
  static stream = true;
  static label = "TrustedRouter";
  static endpoint = base + "/chat/completions";
  options() {
    return this.effort ? { reasoning: { effort: this.effort } } : {};
  }
}

module.exports = { TrustedRouter, trustedRouterModels };
