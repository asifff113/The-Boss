// Diagnose this installation from state that somebody else already read.
//
// Read-only by construction:
//   - this file requires nothing at all, no Node module and no other app
//     module, so it cannot start a helper, open a socket or read a file;
//   - it never activates a microphone, a camera, a screen capture, a
//     permission prompt or a credential store, so a passive check cannot record
//     a sound or a picture;
//   - unknown fields are dropped and every word of the report comes from this
//     file or from a value that passed a strict pattern, so a report cannot
//     carry a token, an account identifier or a path that identifies a person;
//   - a microphone trial is only ever described, never started.
//
// The caller supplies the state: a mock, a fixture or a snapshot it already
// holds. There is no live collector in this module, and the command line tool
// refuses to pretend otherwise.

const semver = /^\d+\.\d+\.\d+(?:[-+][\w.+-]+)?$/;
const helperName = /^[a-z][a-z0-9-]{0,31}$/;
const modelName = /^[\w][\w.:/-]{0,63}$/;
const settingKey = /^[A-Za-z][A-Za-z0-9]{0,31}$/;

// Field names that would ask for an action instead of a report. They are
// counted and ignored, so a state object can never turn a diagnosis into a
// probe.
const refused = [
  "activate",
  "record",
  "probe",
  "captureAudio",
  "openMicrophone",
  "requestPermission",
  "startHelper",
  "credentials",
  "token",
  "apiKey",
  "secret",
  "password",
  "account",
  "accountId",
  "userId",
  "email",
  "home",
  "path",
  "paths",
  "log",
  "logs",
  "screen",
  "screenshot",
  "screenshots",
  "audio",
  "transcript",
  "keystrokes",
];

// The five rows that app/diagnostics.js can return. Only these names are
// accepted, and their text is never copied into the report.
const desktopNames = [
  "Screen capture",
  "Display",
  "Keyboard focus",
  "Pointer",
  "Voice",
];

const detail = {
  version: {
    ok: "The reported version is the expected version.",
    "version-mismatch": "The reported version is not the expected version.",
    unknown: "The version was not reported.",
  },
  settings: {
    ok: "Every selected setting is still there.",
    "settings-lost": "A selected setting is no longer there.",
    unknown: "The selected settings were not reported.",
  },
  device: {
    ok: "The selected input device is present.",
    "missing-device": "The selected input device is not present.",
    "not-selected": "No input device is selected.",
    unknown: "The input devices were not reported.",
  },
  permission: {
    ok: "Microphone access is available.",
    "permission-unavailable": "Microphone access is not available.",
    unknown: "Microphone access was not reported.",
  },
  capture: {
    ok: "Nothing is being captured by this check.",
    "helper-failure": "The capture helper reported an error.",
    unknown: "The capture state was not reported.",
  },
  recognizer: {
    ok: "The recognizer is ready.",
    "helper-failure": "The recognizer could not start.",
    "bad-model": "The recognizer rejected its model.",
    unknown: "The recognizer did not report a reason.",
  },
  helper: {
    ok: "The helper program is running.",
    "helper-failure": "The helper program is not usable.",
    unknown: "The helper program was not reported.",
  },
  model: {
    ok: "The model passed its last test.",
    "bad-model": "The model failed its last test.",
    untested: "The model has not been tested.",
    unknown: "The model test status was not reported.",
  },
  desktop: {
    ok: "The check passed.",
    skipped: "The check was skipped.",
    unknown: "The check did not pass.",
  },
};

// One fixed step list. A person starts the trial; this module never does.
const trialSteps = [
  "Open More, then Access.",
  "Choose the input device you want to try.",
  "Start the microphone trial yourself. A diagnosis never starts it.",
  "Stop the trial when you are done.",
];

const safeVersion = (value) =>
  typeof value === "string" && semver.test(value) ? value : null;

function check(id, title, kind, status, reason) {
  return {
    id,
    title,
    status,
    reason: reason ?? null,
    detail: detail[kind][reason ?? (status === "ok" ? "ok" : "unknown")],
  };
}

function versionCheck(install) {
  const reported = safeVersion(install?.version);
  const expected = safeVersion(install?.expectedVersion);
  if (!reported || !expected)
    return check(
      "install-version",
      "Install version",
      "version",
      "attention",
      "unknown",
    );
  return check(
    "install-version",
    "Install version",
    "version",
    reported === expected ? "ok" : "attention",
    reported === expected ? null : "version-mismatch",
  );
}

// Setting names are reported, never their values.
function settingsCheck(install) {
  const selected = install?.selected;
  const kept = install?.kept;
  if (
    !selected ||
    typeof selected !== "object" ||
    !kept ||
    typeof kept !== "object"
  )
    return check(
      "install-settings",
      "Selected settings",
      "settings",
      "attention",
      "unknown",
    );
  const keys = Object.keys(selected).filter((key) => settingKey.test(key));
  if (keys.length === 0)
    return check(
      "install-settings",
      "Selected settings",
      "settings",
      "attention",
      "unknown",
    );
  const lost = keys.filter(
    (key) => !Object.hasOwn(kept, key) || kept[key] !== selected[key],
  );
  return {
    ...check(
      "install-settings",
      "Selected settings",
      "settings",
      lost.length ? "attention" : "ok",
      lost.length ? "settings-lost" : null,
    ),
    kept: keys.length - lost.length,
    lost,
  };
}

// Devices are counted, never named: a device label can contain a person's
// name.
function deviceCheck(state) {
  const devices = Array.isArray(state.devices) ? state.devices : null;
  if (!devices)
    return check(
      "input-device",
      "Input device",
      "device",
      "attention",
      "unknown",
    );
  const id = state.selectedDeviceId;
  if (devices.length === 0)
    return {
      ...check(
        "input-device",
        "Input device",
        "device",
        "attention",
        "missing-device",
      ),
      devices: 0,
      selected: null,
    };
  if (id === undefined || id === null)
    return {
      ...check(
        "input-device",
        "Input device",
        "device",
        "attention",
        "not-selected",
      ),
      devices: devices.length,
      selected: null,
    };
  const index = devices.findIndex((device) => device?.id === id);
  return {
    ...check(
      "input-device",
      "Input device",
      "device",
      index < 0 ? "attention" : "ok",
      index < 0 ? "missing-device" : null,
    ),
    devices: devices.length,
    selected: index < 0 ? null : index + 1,
  };
}

// app/permissions.js calls these two states available.
function permissionCheck(permission) {
  if (permission === "ready" || permission === "test")
    return check("permission", "Microphone access", "permission", "ok", null);
  if (typeof permission === "string" && permission.length > 0)
    return check(
      "permission",
      "Microphone access",
      "permission",
      "attention",
      "permission-unavailable",
    );
  return check(
    "permission",
    "Microphone access",
    "permission",
    "attention",
    "unknown",
  );
}

function captureCheck(capture) {
  const state = capture?.state;
  if (state === "idle" || state === "stopped" || state === "active")
    return check("capture", "Capture state", "capture", "ok", null);
  if (state === "error")
    return check(
      "capture",
      "Capture state",
      "capture",
      "attention",
      "helper-failure",
    );
  return check("capture", "Capture state", "capture", "attention", "unknown");
}

function recognizerCheck(recognizer) {
  if (recognizer?.ready === true)
    return check("recognizer", "Recognizer", "recognizer", "ok", null);
  const reason =
    recognizer?.reason === "helper"
      ? "helper-failure"
      : recognizer?.reason === "model"
        ? "bad-model"
        : "unknown";
  return check("recognizer", "Recognizer", "recognizer", "attention", reason);
}

function helperChecks(helpers) {
  if (!Array.isArray(helpers)) return [];
  return helpers.map((helper, index) => {
    const name =
      typeof helper?.name === "string" && helperName.test(helper.name)
        ? helper.name
        : "unknown";
    const usable =
      helper?.present === true &&
      helper?.running === true &&
      helper?.failed !== true;
    return check(
      "helper-" + name + "-" + index,
      "Helper " + name,
      "helper",
      usable ? "ok" : "attention",
      usable ? null : "helper-failure",
    );
  });
}

function modelChecks(models) {
  if (!Array.isArray(models)) return [];
  return models.map((model, index) => {
    const name =
      typeof model?.name === "string" && modelName.test(model.name)
        ? model.name
        : "unknown";
    const broken = model?.digestOk === false || model?.sizeOk === false;
    const reason = broken
      ? "bad-model"
      : model?.status === "passed"
        ? null
        : model?.status === "failed"
          ? "bad-model"
          : model?.status === "untested"
            ? "untested"
            : "unknown";
    return {
      ...check(
        "model-" + name + "-" + index,
        "Model " + name,
        "model",
        reason ? "attention" : "ok",
        reason,
      ),
      tested: model?.status === "passed" || model?.status === "failed",
    };
  });
}

// Rows from app/diagnostics.js. Only the allow-listed name and the boolean
// result are used; the row text never reaches the report.
function desktopChecks(rows) {
  if (!Array.isArray(rows)) return [];
  return rows
    .filter((row) => desktopNames.includes(row?.name))
    .map((row, index) => {
      const slug = row.name.toLowerCase().replace(/[^a-z]+/g, "-");
      const reason = row.skipped ? "skipped" : row.ok ? null : "unknown";
      return check(
        "desktop-" + slug + "-" + index,
        row.name,
        "desktop",
        reason ? "attention" : "ok",
        reason,
      );
    });
}

function ignoredFields(state) {
  return refused.filter((name) => Object.hasOwn(state, name));
}

// Every word of a report is one of these fixed values.
function diagnose(state = {}) {
  const checks = [
    versionCheck(state.install),
    settingsCheck(state.install),
    deviceCheck(state),
    permissionCheck(state.permission),
    captureCheck(state.capture),
    recognizerCheck(state.recognizer),
    ...helperChecks(state.helpers),
    ...modelChecks(state.models),
    ...desktopChecks(state.desktopRows),
  ];
  const counts = { ok: 0, attention: 0 };
  for (const row of checks) counts[row.status]++;
  return {
    schema: 1,
    readOnly: true,
    appVersion: safeVersion(state.install?.version),
    previousVersion: safeVersion(state.install?.previousVersion),
    installKind:
      state.install?.kind === "fresh" || state.install?.kind === "upgrade"
        ? state.install.kind
        : null,
    checks,
    summary: {
      ok: counts.attention === 0,
      counts,
      reasons: [
        ...new Set(checks.map((row) => row.reason).filter(Boolean)),
      ].sort(),
    },
    microphoneTrial: {
      ran: false,
      reason: "not-started",
      needsConsent: true,
      steps: trialSteps,
    },
    ignored: ignoredFields(state),
  };
}

// The four categories the task has to tell apart, and what each one means.
const categories = {
  "missing-device": "The device itself is absent or no longer selected.",
  "permission-unavailable":
    "The device exists but the system will not allow it.",
  "helper-failure": "A helper program is missing, stopped or errored.",
  "bad-model": "The model file or its last test is wrong.",
};

module.exports = {
  diagnose,
  categories,
  refused,
  desktopNames,
  trialSteps,
};
