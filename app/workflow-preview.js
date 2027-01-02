const { cleanName, hit, matchLabel } = require("./controls/map");
const { needsReview } = require("./controls/guard");
const { cost, needsHand } = require("./controls/cost");
const { keyNames } = require("./controls/question");

// Parameter names that commonly carry secrets or personal information.
const sensitiveField =
  /(?:pass|secret|token|key|otp|pin|code|auth|ssn|card|cvv|email|phone|account|cred)/i;

// Actions that can alter the window, focus, or visible controls.
function mutatesScreen(step) {
  return [
    "click",
    "double_click",
    "right_click",
    "type",
    "press",
    "scroll",
    "open",
    "record",
  ].includes(step.action);
}

// Actions that depend on a positively identified target window.
function needsTargetWindow(step) {
  return [
    "click",
    "double_click",
    "right_click",
    "type",
    "press",
    "scroll",
    "expect",
    "wait for",
    "copy_region",
  ].includes(step.action);
}

function normalizedApp(info) {
  return cleanName(info?.app || info?.file || "").toLowerCase();
}

function hasPositiveTargetIdentity(info, snapshotWindow = "") {
  if (!info || typeof info !== "object") return false;
  const winId = String(info.windowId || info.id || "").trim();
  if (info.pinned) return winId.length > 0;
  const snapWin = String(snapshotWindow || info.snapshotWindow || "").trim();
  // An app name alone cannot distinguish two windows of the same app.
  // Require a positive window ID or a matching control snapshot window.
  return winId.length > 0 || snapWin.length > 0;
}

// Strict identity check used before confirmation and again immediately before
// dispatch. Refuses missing/empty identities for target-dependent actions and
// refuses reused window handles whose known application changed or vanished.
function previewTargetMatches(target, current) {
  if (!target || !current) return false;
  const requiresTarget = target.requiresTarget !== false;
  if (
    requiresTarget &&
    (!hasPositiveTargetIdentity(target) || !hasPositiveTargetIdentity(current))
  ) {
    return false;
  }
  if (Boolean(target.pinned) !== Boolean(current.pinned)) return false;
  const targetId = String(target.windowId || target.id || "").trim();
  const currentId = String(current.id || current.windowId || "").trim();
  if (target.pinned && (!targetId || !currentId || currentId !== targetId))
    return false;
  if (Boolean(targetId) !== Boolean(currentId)) return false;
  if (targetId && currentId !== targetId) return false;
  const targetApp = normalizedApp(target);
  const currentApp = normalizedApp(current);
  if (Boolean(targetApp) !== Boolean(currentApp)) return false;
  if (targetApp && currentApp && targetApp !== currentApp) return false;
  if (
    target.snapshotWindow &&
    current.snapshotWindow !== undefined &&
    current.snapshotWindow !== target.snapshotWindow
  ) {
    return false;
  }
  return true;
}

function satisfied(item, condition) {
  return (
    condition.roles.includes(item.role) &&
    item.target.control.state === condition.value
  );
}

// Keep typed values, secrets, emails, URLs, tokens, and long digit sequences
// out of preview text, exports, and logs.
function safeLabel(value, field) {
  if (field && sensitiveField.test(field))
    return { text: "{{" + field + "}}", redacted: true };
  const cleaned = cleanName(value);
  if (!cleaned)
    return {
      text: field ? "{{" + field + "}}" : "[redacted]",
      redacted: true,
    };
  return { text: cleaned, redacted: false };
}

function sanitizeWindow(info, tr) {
  const pinned = !!info?.pinned;
  const app = cleanName(info?.app || info?.file || "");
  const title = cleanName(info?.title || "");
  const parts = [];
  if (app) parts.push(app);
  if (title && title.toLowerCase() !== app.toLowerCase()) parts.push(title);
  const label =
    parts.join(" · ") || (pinned ? tr("Pinned window") : tr("Active window"));
  return { label, app: app || "", pinned };
}

function describeStep(step, { platform, tr }) {
  const field = step.field || "";
  if (step.action === "type") {
    return {
      description: field
        ? tr("Type value for “{field}” (hidden)", { field })
        : tr("Type text (hidden)"),
      redacted: true,
    };
  }
  if (["click", "expect", "wait for"].includes(step.action) && step.text) {
    const shown = safeLabel(step.text, field);
    if (step.action === "click") {
      return {
        description: tr("Click “{name}”", { name: shown.text }),
        redacted: shown.redacted,
      };
    }
    const verb = step.action === "expect" ? tr("Check") : tr("Wait for");
    if (step.condition?.name) {
      return {
        description: tr("{verb} {state} “{name}”", {
          verb,
          state: step.condition.name,
          name: shown.text,
        }),
        redacted: shown.redacted,
      };
    }
    return {
      description: tr("{verb} “{name}”", { verb, name: shown.text }),
      redacted: shown.redacted,
    };
  }
  if (step.action === "click")
    return { description: tr("Click at pointer"), redacted: false };
  if (step.action === "double_click")
    return { description: tr("Double-click at pointer"), redacted: false };
  if (step.action === "right_click")
    return { description: tr("Right-click at pointer"), redacted: false };
  if (step.action === "press") {
    return {
      description: tr("Press {keys}", {
        keys: keyNames(step.text, platform),
      }),
      redacted: false,
    };
  }
  if (step.action === "scroll") {
    return {
      description: tr(
        step.dy < 0 ? "Scroll up {amount}" : "Scroll down {amount}",
        { amount: Math.abs(step.dy) },
      ),
      redacted: false,
    };
  }
  if (step.action === "open") {
    const shown = safeLabel(step.text);
    return {
      description: tr("Open {target}", { target: shown.text }),
      redacted: shown.redacted,
    };
  }
  if (step.action === "wait")
    return { description: tr("Wait briefly"), redacted: false };
  if (step.action === "label") {
    const shown = safeLabel(step.text);
    return {
      description: tr("Show label “{text}”", { text: shown.text }),
      redacted: shown.redacted,
    };
  }
  if (step.action === "copy_region")
    return { description: tr("Copy screen region"), redacted: false };
  if (step.action === "record") {
    return {
      description: tr("Record screen for {seconds} seconds", {
        seconds: step.seconds,
      }),
      redacted: false,
    };
  }
  return { description: step.action, redacted: false };
}

function reviewInfo(step, item, app, platform) {
  const review = needsReview(step);
  if (!review)
    return { needsReview: false, reviewKind: null, handRequired: false };
  const target =
    item ||
    (step.action === "click" && step.text
      ? { name: step.text, role: "button" }
      : null);
  const reviewKind = cost(step, { item: target, app, platform });
  const handRequired = !!(reviewKind && needsHand(step, reviewKind));
  return { needsReview: true, reviewKind, handRequired };
}

function stateMismatchDetail(item, condition, tr) {
  if (!condition.roles.includes(item.role)) {
    return tr("Found a {role}, expected {roles}", {
      role: item.role,
      roles: condition.roles.join(" or "),
    });
  }
  if (typeof item.target.control.state !== "boolean")
    return tr("Control does not report a state");
  return tr("Currently not {state}", { state: condition.name });
}

function exportPreview(preview) {
  return {
    workflow: preview.workflow,
    window: { ...preview.window },
    cancelled: preview.cancelled,
    ...(preview.reason && { reason: preview.reason }),
    canRun: preview.canRun,
    counts: { ...preview.counts },
    steps: preview.steps.map((step) => ({
      index: step.index,
      action: step.action,
      description: step.description,
      status: step.status,
      detail: step.detail,
      needsReview: step.needsReview,
      reviewKind: step.reviewKind,
      handRequired: step.handRequired,
      dependsOnEarlierStep: step.dependsOnEarlierStep,
      dependsOnStep: step.dependsOnStep,
      requiresFreshCheck: step.requiresFreshCheck,
      redacted: step.redacted,
    })),
  };
}

function formatStepTag(step, tr) {
  const tags = [];
  if (step.status === "pass") tags.push(tr("passes"));
  else if (step.status === "fail") tags.push(tr("check failed"));
  else if (step.status === "missing") tags.push(tr("missing"));
  else if (step.status === "ambiguous") tags.push(tr("ambiguous"));
  else if (step.status === "unavailable") tags.push(tr("unavailable"));
  else if (step.status === "deferred")
    tags.push(
      tr("fresh check during run (after step {step})", {
        step: step.dependsOnStep,
      }),
    );
  else tags.push(tr("ready"));

  if (step.needsReview) {
    tags.push(
      step.handRequired ? tr("needs click review") : tr("needs review"),
    );
  }
  return tags.join(" · ");
}

function formatPreviewNotice(preview, tr, version) {
  const act = (kind) =>
    version != null
      ? `workflow-preview:${kind}:${version}`
      : `workflow-preview:${kind}`;
  const title = tr("Preview · {workflow}", { workflow: preview.workflow });
  if (preview.cancelled) {
    return {
      title,
      text: preview.summary,
      right: { label: tr("Close"), act: act("cancel") },
    };
  }
  const bits = [tr("Window: {window}", { window: preview.window.label })];
  if (preview.counts.passed)
    bits.push(tr("{count} passed", { count: preview.counts.passed }));
  const blockers =
    preview.counts.missing +
    preview.counts.ambiguous +
    preview.counts.failed +
    preview.counts.unavailable;
  if (blockers) bits.push(tr("{count} blocked", { count: blockers }));
  if (preview.counts.deferred)
    bits.push(
      tr("{count} need a fresh check", { count: preview.counts.deferred }),
    );
  if (preview.counts.needsReview)
    bits.push(tr("{count} need review", { count: preview.counts.needsReview }));
  const lines = preview.steps.map((step) => {
    const tag = formatStepTag(step, tr);
    const extra = step.detail ? " — " + step.detail : "";
    return `${step.index}. ${step.description} (${tag})${extra}`;
  });
  const text =
    bits.join(" · ") +
    "\n" +
    tr("Read-only preview. Nothing was clicked or typed.");
  if (preview.canRun) {
    return {
      title,
      text,
      body: lines.join("\n"),
      left: { label: tr("Cancel"), act: act("cancel") },
      right: { label: tr("Run"), act: act("run") },
    };
  }
  return {
    title,
    text,
    body: lines.join("\n"),
    left: { label: tr("Preview again"), act: act("refresh") },
    right: { label: tr("Close"), act: act("cancel") },
  };
}

// Inspect a bound workflow strictly read-only against the current window.
// Never sends input, switches windows, launches apps, writes the clipboard,
// or contacts a model.
async function previewSteps({
  name,
  steps,
  guard,
  signal = guard?.signal,
  version,
  readWindow,
  appInfo,
  platform = process.platform,
  tr = (s, values) =>
    values ? s.replace(/\{(\w+)\}/g, (_, k) => values[k] ?? "{" + k + "}") : s,
  onPrepared,
}) {
  const checkAborted = () => {
    if (signal?.aborted) {
      const error = Error("Workflow preview cancelled.");
      error.name = "AbortError";
      throw error;
    }
  };
  checkAborted();

  const beforeWindow = (await readWindow?.()) || null;
  checkAborted();

  const needsControlLookup = steps.some(
    (step) =>
      ["click", "expect", "wait for"].includes(step.action) && !!step.text,
  );
  let items = [];
  let mapInfo = null;
  if (guard?.map) {
    const mapArgs = {
      named: true,
      readOnly: true,
      signal,
      ...(beforeWindow?.at && { at: beforeWindow.at }),
    };
    const rawItems = await guard.map(mapArgs);
    checkAborted();
    if (Array.isArray(rawItems)) items = rawItems;
    mapInfo = guard.lastMap ?? null;
  }

  const afterWindow = (await readWindow?.()) || beforeWindow;
  checkAborted();

  const snapshotWindow = mapInfo?.window || items[0]?.target?.window || "";
  const beforeApp = normalizedApp(beforeWindow);
  const afterApp = normalizedApp(afterWindow);
  const windowChanged =
    Boolean(beforeWindow?.id) !== Boolean(afterWindow?.id) ||
    (!!beforeWindow?.id && afterWindow?.id !== beforeWindow.id) ||
    Boolean(beforeApp) !== Boolean(afterApp) ||
    (!!beforeApp && !!afterApp && beforeApp !== afterApp) ||
    Boolean(beforeWindow?.pinned) !== Boolean(afterWindow?.pinned) ||
    (!!beforeWindow?.snapshotWindow &&
      snapshotWindow !== beforeWindow.snapshotWindow);
  const hasTarget = hasPositiveTargetIdentity(
    afterWindow || beforeWindow,
    snapshotWindow,
  );

  const windowSummary = {
    ...sanitizeWindow(afterWindow || beforeWindow, tr),
    available: mapInfo
      ? mapInfo.available
      : items.length > 0 || !needsControlLookup,
  };

  if (windowChanged) {
    const summary = tr(
      "The target window changed during preview. Preview cancelled.",
    );
    const cancelled = {
      workflow: name,
      window: windowSummary,
      cancelled: true,
      reason: "window-changed",
      canRun: false,
      counts: {
        total: steps.length,
        passed: 0,
        failed: 0,
        missing: 0,
        ambiguous: 0,
        unavailable: 0,
        deferred: 0,
        ready: 0,
        needsReview: 0,
      },
      steps: [],
      summary,
    };
    cancelled.notice = formatPreviewNotice(cancelled, tr, version);
    cancelled.export = () => exportPreview(cancelled);
    cancelled.toJSON = cancelled.export;
    return cancelled;
  }

  const app =
    (typeof appInfo === "function" ? appInfo() : appInfo) ||
    guard?.front?.() ||
    (windowSummary.app
      ? { id: windowSummary.app, name: windowSummary.app }
      : null);

  let screenChangedBy = null;
  const counts = {
    total: steps.length,
    passed: 0,
    failed: 0,
    missing: 0,
    ambiguous: 0,
    unavailable: 0,
    deferred: 0,
    ready: 0,
    needsReview: 0,
  };
  let hasBlockers = false;

  const analyzed = steps.map((step, idx) => {
    const index = idx + 1;
    const { description, redacted } = describeStep(step, { platform, tr });
    const isNamed =
      ["click", "expect", "wait for"].includes(step.action) && !!step.text;
    const dependsOnEarlierStep =
      screenChangedBy !== null &&
      (isNamed ||
        [
          "click",
          "double_click",
          "right_click",
          "type",
          "press",
          "scroll",
          "copy_region",
          "record",
        ].includes(step.action));
    const dependsOnStep = dependsOnEarlierStep ? screenChangedBy : null;
    const requiresFreshCheck = dependsOnEarlierStep;

    let status = "ready";
    let detail = "";
    let matchedItem = null;

    if (isNamed) {
      const incomplete = mapInfo?.truncated === true;
      const unavailable = mapInfo ? !mapInfo.available : false;
      const matches =
        !incomplete && !unavailable
          ? matchLabel(items, { label: step.text })
          : [];

      if (dependsOnEarlierStep) {
        status = "deferred";
        counts.deferred++;
        if (unavailable) {
          detail = tr("Active window controls unavailable now");
        } else if (incomplete) {
          detail = tr("Control search incomplete now");
        } else if (matches.length === 0) {
          detail = tr("Not visible yet; checked again after step {step}", {
            step: dependsOnStep,
          });
        } else if (matches.length > 1) {
          detail = tr(
            "{count} matching controls now; must be unique after step {step}",
            { count: matches.length, step: dependsOnStep },
          );
        } else {
          matchedItem = matches[0];
          if (step.condition) {
            detail = satisfied(matchedItem, step.condition)
              ? tr("Currently {state}; checked again after step {step}", {
                  state: step.condition.name,
                  step: dependsOnStep,
                })
              : tr("Currently not {state}; checked again after step {step}", {
                  state: step.condition.name,
                  step: dependsOnStep,
                });
          } else {
            detail = tr("Checked again after step {step}", {
              step: dependsOnStep,
            });
          }
        }
      } else if (unavailable) {
        status = "unavailable";
        counts.unavailable++;
        hasBlockers = true;
        detail = tr("Active window controls could not be read");
      } else if (incomplete) {
        status = "ambiguous";
        counts.ambiguous++;
        hasBlockers = true;
        detail = tr(
          "Control search was incomplete; cannot confirm unique match",
        );
      } else if (matches.length === 0) {
        status = "missing";
        counts.missing++;
        hasBlockers = true;
        detail = tr("Control not found in the current window");
      } else if (matches.length > 1) {
        status = "ambiguous";
        counts.ambiguous++;
        hasBlockers = true;
        detail = tr("{count} controls match this name", {
          count: matches.length,
        });
      } else {
        matchedItem = matches[0];
        if (
          step.action === "click" &&
          hit(items, matchedItem.x, matchedItem.y) !== matchedItem
        ) {
          status = "ambiguous";
          counts.ambiguous++;
          hasBlockers = true;
          detail = tr("Control is overlapped by another control");
        } else if (step.condition && !satisfied(matchedItem, step.condition)) {
          status = "fail";
          counts.failed++;
          hasBlockers = true;
          detail = stateMismatchDetail(matchedItem, step.condition, tr);
        } else {
          status = "pass";
          counts.passed++;
          detail = step.condition
            ? tr("Unique {role} is {state}", {
                role: matchedItem.role,
                state: step.condition.name,
              })
            : tr("Unique {role} found", { role: matchedItem.role });
        }
      }
    } else if (dependsOnEarlierStep) {
      status = "deferred";
      counts.deferred++;
      detail = tr("Target rechecked after step {step}", {
        step: dependsOnStep,
      });
    } else if (!hasTarget && needsTargetWindow(step)) {
      status = "unavailable";
      counts.unavailable++;
      hasBlockers = true;
      detail = tr("Target window could not be identified");
    } else {
      status = "ready";
      counts.ready++;
    }

    const review = reviewInfo(step, matchedItem, app, platform);
    if (review.needsReview) counts.needsReview++;

    if (mutatesScreen(step)) screenChangedBy = index;

    return {
      index,
      action: step.action,
      description,
      status,
      detail,
      needsReview: review.needsReview,
      reviewKind: review.reviewKind,
      handRequired: review.handRequired,
      dependsOnEarlierStep,
      dependsOnStep,
      requiresFreshCheck,
      redacted,
    };
  });

  const canRun = !hasBlockers;
  const summaryParts = [
    tr("Preview · {workflow}", { workflow: name }),
    tr("Window: {window}", { window: windowSummary.label }),
  ];
  if (counts.passed)
    summaryParts.push(tr("{count} passed", { count: counts.passed }));
  if (counts.missing)
    summaryParts.push(tr("{count} missing", { count: counts.missing }));
  if (counts.ambiguous)
    summaryParts.push(tr("{count} ambiguous", { count: counts.ambiguous }));
  if (counts.failed)
    summaryParts.push(tr("{count} failed", { count: counts.failed }));
  if (counts.unavailable)
    summaryParts.push(tr("{count} unavailable", { count: counts.unavailable }));
  if (counts.deferred)
    summaryParts.push(
      tr("{count} require fresh check", { count: counts.deferred }),
    );
  if (counts.needsReview)
    summaryParts.push(tr("{count} need review", { count: counts.needsReview }));

  const preview = {
    workflow: name,
    window: windowSummary,
    cancelled: false,
    canRun,
    counts,
    steps: analyzed,
    summary: summaryParts.join(" · "),
  };
  preview.notice = formatPreviewNotice(preview, tr, version);
  preview.export = () => exportPreview(preview);
  preview.toJSON = preview.export;

  const requiresTarget = analyzed.some(
    (step, idx) => !step.dependsOnEarlierStep && needsTargetWindow(steps[idx]),
  );

  onPrepared?.({
    canRun,
    target: {
      windowId: afterWindow?.id || beforeWindow?.id || "",
      snapshotWindow,
      pinned: windowSummary.pinned,
      app: windowSummary.app,
      requiresTarget,
    },
  });

  return preview;
}

module.exports = {
  exportPreview,
  formatPreviewNotice,
  hasPositiveTargetIdentity,
  mutatesScreen,
  needsTargetWindow,
  previewSteps,
  previewTargetMatches,
  safeLabel,
  sanitizeWindow,
};
