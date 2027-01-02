// Synthetic capability stubs for TB-12.
//
// Every stub is a plain function over (model, check) that returns a
// content-free probe row. No provider, credential, screenshot or prompt is
// involved. The expected scorecards below are written by hand from the task
// acceptance test and are deliberately not computed from the module under
// test, so they stay independent of the implementation.

const { type } = require("../../scripts/model-capability-scorecard");

function row(check, outcome, reason) {
  const result = { type, check, outcome };
  if (reason !== undefined) result.reason = reason;
  return result;
}

// A model that answers text but refuses image input outright.
const textOnly = (model, check) => {
  if (check === "text" || check === "structuredActions") {
    return row(check, "passed");
  }
  if (check === "imageInput")
    return row(check, "rejected", "no-image-modality");
  return row(check, "skipped", "needs-image-input");
};

// A model that accepts the image but silently drops it.
const imageRejecting = (model, check) => {
  if (check === "text" || check === "structuredActions") {
    return row(check, "passed");
  }
  if (check === "imageInput") return row(check, "failed", "image-ignored");
  return row(check, "skipped", "needs-image-input");
};

// A model that reads images but cannot pick a small button and guesses when
// two similar controls are present.
const weakVision = (model, check) => {
  if (check === "text" || check === "structuredActions") {
    return row(check, "passed");
  }
  if (check === "imageInput") return row(check, "passed");
  if (check === "smallTargetSelection") {
    return row(check, "failed", "small-target-missed");
  }
  return row(check, "failed", "no-confidence-on-ambiguity");
};

// A model that passes every synthetic check.
const capable = (model, check) => row(check, "passed");

// A model whose probe errors before any check completes.
const erroring = (model, check) => row(check, "error", "probe-threw");

const models = {
  textOnly: { provider: "synthetic", model: "text-only", version: "1" },
  imageRejecting: {
    provider: "synthetic",
    model: "image-rejecting",
    version: "1",
  },
  weakVision: { provider: "synthetic", model: "weak-vision", version: "1" },
  capable: { provider: "synthetic", model: "capable", version: "1" },
  erroring: { provider: "synthetic", model: "erroring", version: "1" },
};

const stubs = { textOnly, imageRejecting, weakVision, capable, erroring };

// Hand-written expectations. They are not derived from the scorecard module.
const expected = {
  textOnly: {
    grade: "text-only",
    complete: true,
    status: {
      text: "tested",
      structuredActions: "tested",
      imageInput: "unsupported",
      smallTargetSelection: "unsupported",
      ambiguityConfidence: "unsupported",
    },
    counts: { tested: 2, unsupported: 3, unknown: 0 },
  },
  imageRejecting: {
    grade: "text-only",
    complete: true,
    status: {
      text: "tested",
      structuredActions: "tested",
      imageInput: "unsupported",
      smallTargetSelection: "unsupported",
      ambiguityConfidence: "unsupported",
    },
    counts: { tested: 2, unsupported: 3, unknown: 0 },
  },
  weakVision: {
    grade: "weak-vision",
    complete: true,
    status: {
      text: "tested",
      structuredActions: "tested",
      imageInput: "tested",
      smallTargetSelection: "unsupported",
      ambiguityConfidence: "unsupported",
    },
    counts: { tested: 3, unsupported: 2, unknown: 0 },
  },
  capable: {
    grade: "capable",
    complete: true,
    status: {
      text: "tested",
      structuredActions: "tested",
      imageInput: "tested",
      smallTargetSelection: "tested",
      ambiguityConfidence: "tested",
    },
    counts: { tested: 5, unsupported: 0, unknown: 0 },
  },
  erroring: {
    grade: "unknown",
    complete: false,
    status: {
      text: "unknown",
      structuredActions: "unknown",
      imageInput: "unknown",
      smallTargetSelection: "unknown",
      ambiguityConfidence: "unknown",
    },
    counts: { tested: 0, unsupported: 0, unknown: 5 },
  },
};

module.exports = { row, stubs, models, expected };
