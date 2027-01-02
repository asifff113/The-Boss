// Standalone, offline capability scorecard for TB-12.
//
// This module never contacts a provider, never reads a credential and never
// captures a screen. It only normalizes content-free probe rows, turns them
// into a per-check status (tested, unsupported or unknown) and caches the
// scorecard by provider, model and version so a model change forces a recheck.
//
// Probe rows carry a check name, an outcome and an optional short reason.
// Any other field (prompt, transcript, screenshot, provider payload) is
// rejected, so a scorecard can be stored and shown without leaking content.
//
// The setup UI and any provider access are deliberately left for review. The
// only seam for a real probe is createLiveProbe(), which is disabled by
// default and refuses to run unless a caller both opts in and injects its own
// transport. Nothing in this repository wires that seam to a network call.

const type = "tb-model-capability";
const checks = [
  "text",
  "structuredActions",
  "imageInput",
  "smallTargetSelection",
  "ambiguityConfidence",
];
const statuses = ["tested", "unsupported", "unknown"];
const outcomes = ["passed", "failed", "rejected", "skipped", "error"];
const allowedFields = new Set(["type", "check", "outcome", "reason"]);

// Small-target selection and ambiguity confidence are only meaningful once a
// model accepts image input at all.
const prerequisite = {
  smallTargetSelection: "imageInput",
  ambiguityConfidence: "imageInput",
};

function isName(value) {
  return typeof value === "string" && value.length > 0;
}

function validModel(model) {
  return (
    !!model &&
    typeof model === "object" &&
    !Array.isArray(model) &&
    isName(model.provider) &&
    isName(model.model) &&
    isName(model.version)
  );
}

function keyOf(model) {
  return model.provider + "\u0000" + model.model;
}

function cacheKey(model) {
  return model.provider + "\u0000" + model.model + "\u0000" + model.version;
}

function statusFor(outcome) {
  if (outcome === "passed") return "tested";
  if (outcome === "failed" || outcome === "rejected") return "unsupported";
  return "unknown";
}

// A screen check cannot pass when the model refuses image input.
function isBlocked(check, status) {
  const need = prerequisite[check];
  return !!need && status[need] === "unsupported";
}

function normalizeResult(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { error: "not-an-object" };
  }
  if (raw.type !== type) return { error: "wrong-type" };
  if (!checks.includes(raw.check)) return { error: "unknown-check" };
  if (!outcomes.includes(raw.outcome)) return { error: "unknown-outcome" };
  if (raw.reason !== undefined && !isName(raw.reason)) {
    return { error: "invalid-reason" };
  }
  for (const field of Object.keys(raw)) {
    if (!allowedFields.has(field)) return { error: "unexpected-field" };
  }
  const result = { type, check: raw.check, outcome: raw.outcome };
  if (raw.reason !== undefined) result.reason = raw.reason;
  return { result };
}

// Runs the requested checks in a fixed order against an injected probe. The
// probe is a plain function supplied by the caller; this module never builds
// a request itself.
function runChecks({ model, probe, only } = {}) {
  if (!validModel(model)) return { error: "invalid-model" };
  if (typeof probe !== "function") return { error: "invalid-probe" };
  const wanted = only === undefined ? checks : only;
  if (
    !Array.isArray(wanted) ||
    wanted.some((check) => !checks.includes(check)) ||
    new Set(wanted).size !== wanted.length
  ) {
    return { error: "invalid-check-list" };
  }

  const results = [];
  const status = {};
  for (const check of checks) {
    if (!wanted.includes(check)) continue;
    const need = prerequisite[check];
    if (need && status[need] === "unsupported") {
      results.push({
        type,
        check,
        outcome: "skipped",
        reason: "needs-image-input",
      });
      status[check] = statusFor("skipped");
      continue;
    }
    let raw;
    try {
      raw = probe(model, check);
    } catch {
      raw = { type, check, outcome: "error", reason: "probe-threw" };
    }
    const { result, error } = normalizeResult(raw);
    if (error) return { error, check };
    results.push(result);
    status[check] = statusFor(result.outcome);
  }
  return { results };
}

function gradeFor(status) {
  if (status.text !== "tested" || status.structuredActions !== "tested") {
    return "unknown";
  }
  if (status.imageInput === "unsupported") return "text-only";
  if (status.imageInput !== "tested") return "unknown";
  if (
    status.smallTargetSelection === "tested" &&
    status.ambiguityConfidence === "tested"
  ) {
    return "capable";
  }
  if (
    status.smallTargetSelection === "unsupported" ||
    status.ambiguityConfidence === "unsupported"
  ) {
    return "weak-vision";
  }
  return "unknown";
}

function buildScorecard({ model, results } = {}) {
  if (!validModel(model)) return { error: "invalid-model" };
  if (!Array.isArray(results)) return { error: "invalid-results" };

  const seen = new Set();
  const byCheck = {};
  for (const raw of results) {
    const { result, error } = normalizeResult(raw);
    if (error) return { error };
    if (seen.has(result.check)) return { error: "duplicate-check" };
    seen.add(result.check);
    byCheck[result.check] = result;
  }

  const status = {};
  const detail = {};
  const counts = { tested: 0, unsupported: 0, unknown: 0 };
  for (const check of checks) {
    const result = byCheck[check];
    if (!result) {
      if (isBlocked(check, status)) {
        status[check] = "unsupported";
        detail[check] = {
          status: "unsupported",
          reason: "needs-image-input",
        };
        counts.unsupported += 1;
      } else {
        status[check] = "unknown";
        detail[check] = { status: "unknown", reason: "not-probed" };
        counts.unknown += 1;
      }
      continue;
    }
    const value = statusFor(result.outcome);
    if (value === "unknown" && isBlocked(check, status)) {
      // A model that cannot accept an image cannot pass a screen check
      // either. That is a known limitation, not an unmeasured one.
      status[check] = "unsupported";
      detail[check] = {
        status: "unsupported",
        outcome: result.outcome,
        reason: "needs-image-input",
      };
      counts.unsupported += 1;
      continue;
    }
    status[check] = value;
    detail[check] = { status: value, outcome: result.outcome };
    if (result.reason !== undefined) detail[check].reason = result.reason;
    counts[value] += 1;
  }

  return {
    scorecard: {
      type: "tb-model-capability-scorecard",
      provider: model.provider,
      model: model.model,
      version: model.version,
      key: cacheKey(model),
      status,
      detail,
      counts,
      grade: gradeFor(status),
      complete: counts.unknown === 0,
    },
  };
}

// Cache by provider, model and version. A different model or a different
// version of the same model always asks for a recheck.
function createCache() {
  const entries = new Map();
  let last = null;
  return {
    get(model) {
      if (!validModel(model)) return undefined;
      const entry = entries.get(keyOf(model));
      return entry && entry.version === model.version
        ? entry.scorecard
        : undefined;
    },
    set(model, scorecard) {
      if (!validModel(model)) return { error: "invalid-model" };
      if (!scorecard || scorecard.key !== cacheKey(model)) {
        return { error: "mismatched-scorecard" };
      }
      entries.set(keyOf(model), { version: model.version, scorecard });
      last = { provider: model.provider, model: model.model };
      return { scorecard };
    },
    needsRecheck(model) {
      if (!validModel(model)) return "invalid-model";
      const entry = entries.get(keyOf(model));
      if (!entry) {
        return last &&
          (last.provider !== model.provider || last.model !== model.model)
          ? "model-changed"
          : "no-entry";
      }
      return entry.version === model.version ? undefined : "version-changed";
    },
    size() {
      return entries.size;
    },
  };
}

// Explicit seam for a future real probe. Disabled by default: the returned
// probe throws "live-probe-disabled" unless the caller passes enabled: true
// and injects its own transport. This repository ships no transport, so no
// provider call can happen from here.
function createLiveProbe({ enabled = false, send } = {}) {
  if (enabled !== true) {
    return {
      enabled: false,
      probe() {
        throw Error("live-probe-disabled");
      },
    };
  }
  if (typeof send !== "function") throw Error("live-probe-needs-send");
  return {
    enabled: true,
    probe(model, check) {
      return send(model, check);
    },
  };
}

module.exports = {
  type,
  checks,
  statuses,
  outcomes,
  prerequisite,
  cacheKey,
  validModel,
  statusFor,
  normalizeResult,
  runChecks,
  buildScorecard,
  createCache,
  createLiveProbe,
};
