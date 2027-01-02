"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");

/**
 * Authoritative outcome verification for saved drafts, submitted records, and
 * exported files (TB-15).
 *
 * Surface signals (toasts, button visibility, timers, model claims, visual
 * diffs) are never accepted as proof that a write succeeded. Every verifier
 * performs strictly read-only confirmation against durable state and never
 * authorizes automatic retries.
 */

const STATUSES = Object.freeze({
  VERIFIED: "verified",
  UNCERTAIN: "uncertain",
  DUPLICATE: "duplicate",
  FAILED: "failed",
});

const SURFACE_SIGNALS = Object.freeze([
  "toast",
  "button_hidden",
  "button_visible",
  "timer",
  "model_claim",
  "visual_change",
]);

const DEFAULT_POLL_INTERVALS_MS = Object.freeze([150, 350, 700]);

const SUCCESS_TOAST_RE =
  /\b(saved|submitted|sent|exported|completed|complete|done|success|successfully|created|published)\b/i;
const FAILURE_TOAST_RE =
  /\b(not|failed|error|unable|couldn't|could not|denied|rejected|cancelled|canceled|timeout|timed out)\b/i;

function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === "object") {
    const out = {};
    for (const key of Object.keys(value).sort()) {
      if (value[key] !== undefined) out[key] = canonicalize(value[key]);
    }
    return out;
  }
  return value;
}

function toBuffer(data) {
  if (data === undefined) {
    throw new TypeError("Cannot fingerprint undefined data.");
  }
  if (Buffer.isBuffer(data)) return data;
  if (data instanceof Uint8Array) {
    return Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  }
  if (typeof data === "string") return Buffer.from(data, "utf8");
  return Buffer.from(JSON.stringify(canonicalize(data)), "utf8");
}

/**
 * Compute a deterministic SHA-256 hex digest and byte length.
 * Matches the `{ sha256, bytes }` shape used by TB-37B research state records.
 */
function fingerprint(data) {
  const buf = toBuffer(data);
  return {
    sha256: crypto.createHash("sha256").update(buf).digest("hex"),
    bytes: buf.byteLength,
  };
}

function toastText(toast) {
  if (!toast) return "";
  if (typeof toast === "string") return toast.trim();
  if (typeof toast === "object") {
    return String(toast.text || toast.message || "").trim();
  }
  return "";
}

/**
 * Return true when a UI toast claims success. Never treated as proof.
 */
function isSuccessToast(toast) {
  const text = toastText(toast);
  if (!text) return false;
  if (FAILURE_TOAST_RE.test(text)) return false;
  return SUCCESS_TOAST_RE.test(text);
}

/**
 * Automatic retries are never permitted for write outcomes.
 */
function canAutoRetry() {
  return false;
}

function collectIgnoredSurfaceSignals(surface) {
  if (!surface || typeof surface !== "object") return [];
  const ignored = [];
  if (toastText(surface.toast)) ignored.push("toast");
  if (surface.buttonVisible === false) ignored.push("button_hidden");
  if (surface.buttonVisible === true) ignored.push("button_visible");
  if (surface.timerFired === true) ignored.push("timer");
  if (surface.modelClaim) ignored.push("model_claim");
  if (surface.visualChange === true) ignored.push("visual_change");
  return ignored;
}

function nextStepsFor(kind, status, reason) {
  if (status === STATUSES.VERIFIED) {
    return ["Record the verified evidence and continue."];
  }
  if (status === STATUSES.DUPLICATE) {
    return [
      "Do not retry the write.",
      "Inspect the duplicate record IDs with the user before taking action.",
    ];
  }
  if (status === STATUSES.FAILED) {
    return [
      "The write is confirmed unchanged; inspect the failure cause before asking whether to try again.",
      "Do not retry automatically.",
    ];
  }
  if (reason === "false_success_toast") {
    return [
      `Do not trust the UI toast; the ${kind} could not be confirmed from durable state.`,
      "Wait or ask the user to inspect the target directly. Do not retry automatically.",
    ];
  }
  if (reason === "cancelled") {
    return [
      "Verification was cancelled before confirming the outcome.",
      "Re-read the durable state before taking any further write action.",
    ];
  }
  if (reason === "format_invalid") {
    return [
      "Inspect the exported file contents; the format check failed.",
      "Do not retry the export automatically.",
    ];
  }
  if (reason === "content_mismatch" || reason === "record_mismatch") {
    return [
      "Inspect the mismatched durable state with the user before making changes.",
      "Do not overwrite or retry automatically.",
    ];
  }
  if (reason === "file_still_changing") {
    return [
      "The exported file is still changing or has not produced consecutive matching reads.",
      "Wait for the export to settle and re-read it. Do not retry automatically.",
    ];
  }
  if (reason === "write_still_in_flight" || reason === "save_still_pending") {
    return [
      `The ${kind} is still pending or in flight, so the outcome cannot be confirmed yet.`,
      "Re-read the durable state after it settles. Do not retry automatically.",
    ];
  }
  if (
    reason === "missing_record_identity" ||
    reason === "missing_baseline" ||
    reason === "insufficient_verification_criteria"
  ) {
    return [
      "Insufficient identity or baseline evidence to prove this record belongs to the write.",
      "Inspect the durable record list with the user. Do not retry automatically.",
    ];
  }
  return [
    `Could not confirm the ${kind} from durable state.`,
    "Inspect the target before deciding whether to retry. Do not retry automatically.",
  ];
}

function hasNonEmptyId(value) {
  if (typeof value === "string") return value.trim().length > 0;
  if (typeof value === "number") return Number.isFinite(value);
  return false;
}

function hasValidKey(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function defaultSleep(ms, signal) {
  if (signal?.aborted) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      if (signal) signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    function onAbort() {
      clearTimeout(timer);
      resolve();
    }
    if (signal) signal.addEventListener("abort", onAbort, { once: true });
  });
}

function normalizeIntervals(pollIntervalsMs) {
  if (pollIntervalsMs === undefined) return [...DEFAULT_POLL_INTERVALS_MS];
  if (!Array.isArray(pollIntervalsMs)) {
    throw new TypeError(
      "pollIntervalsMs must be an array of non-negative numbers.",
    );
  }
  return pollIntervalsMs.map((ms) => {
    const n = Number(ms);
    if (!Number.isFinite(n) || n < 0) {
      throw new TypeError(
        "pollIntervalsMs entries must be non-negative finite numbers.",
      );
    }
    return n;
  });
}

function isAbortError(err, signal) {
  return (
    Boolean(signal?.aborted) ||
    err?.name === "AbortError" ||
    err?.code === "ABORT_ERR"
  );
}

function buildOutcome({
  kind,
  status,
  reason,
  attempts,
  delayed = false,
  falseToast = false,
  uiContradiction = null,
  recordId = null,
  recordIds = null,
  surface = null,
  evidence = {},
}) {
  const result = {
    kind,
    status,
    reason,
    attempts,
    delayed: Boolean(delayed),
    falseToast: Boolean(falseToast),
    uiContradiction,
    autoRetry: false,
    retryAllowed: false,
    surfaceSignalsIgnored: collectIgnoredSurfaceSignals(surface),
    evidence,
    nextSteps: nextStepsFor(kind, status, reason),
  };
  if (recordId !== null) result.recordId = recordId;
  if (recordIds !== null) result.recordIds = recordIds;
  return result;
}

function normalizeDraftRead(raw) {
  if (raw === null || raw === undefined) return null;
  if (
    typeof raw === "string" ||
    Buffer.isBuffer(raw) ||
    raw instanceof Uint8Array
  ) {
    return { content: raw };
  }
  if (typeof raw === "object" && "content" in raw) {
    return raw;
  }
  return { content: raw };
}

/**
 * Verify a saved draft by reopening and fingerprinting durable draft state.
 */
async function verifySavedDraft(options = {}) {
  const {
    readDraft,
    expectedContent,
    beforeContent,
    draftId,
    expectedRevision,
    surface = null,
    pollIntervalsMs,
    sleep = defaultSleep,
    signal,
  } = options;

  if (typeof readDraft !== "function") {
    throw new TypeError("verifySavedDraft requires a readDraft function.");
  }

  const intervals = normalizeIntervals(pollIntervalsMs);
  const expectedFp = fingerprint(expectedContent);
  const beforeFp =
    beforeContent !== undefined ? fingerprint(beforeContent) : null;
  const claimedSuccess = isSuccessToast(surface?.toast);

  let attempts = 0;
  let lastState = null;
  let lastFp = null;
  let lastError = null;
  let draftIdMismatch = false;
  let revisionMismatch = false;
  let lastPendingMatch = false;

  for (let i = 0; i <= intervals.length; i += 1) {
    if (signal?.aborted) {
      return buildOutcome({
        kind: "draft",
        status: STATUSES.UNCERTAIN,
        reason: "cancelled",
        attempts,
        surface,
        evidence: {
          source: "reopened_draft",
          expectedSha256: expectedFp.sha256,
        },
      });
    }

    if (i > 0) {
      await sleep(intervals[i - 1], signal);
      if (signal?.aborted) {
        return buildOutcome({
          kind: "draft",
          status: STATUSES.UNCERTAIN,
          reason: "cancelled",
          attempts,
          surface,
          evidence: {
            source: "reopened_draft",
            expectedSha256: expectedFp.sha256,
          },
        });
      }
    }

    attempts += 1;
    let raw;
    try {
      raw = await readDraft({ attempt: attempts, signal });
      lastError = null;
    } catch (err) {
      if (isAbortError(err, signal)) {
        return buildOutcome({
          kind: "draft",
          status: STATUSES.UNCERTAIN,
          reason: "cancelled",
          attempts,
          surface,
          evidence: {
            source: "reopened_draft",
            expectedSha256: expectedFp.sha256,
          },
        });
      }
      lastError = err;
      continue;
    }

    if (signal?.aborted) {
      const cancelledState = normalizeDraftRead(raw);
      let cancelledFp = null;
      if (cancelledState && cancelledState.content !== undefined) {
        try {
          cancelledFp = fingerprint(cancelledState.content);
        } catch {
          cancelledFp = null;
        }
      }
      return buildOutcome({
        kind: "draft",
        status: STATUSES.UNCERTAIN,
        reason: "cancelled",
        attempts,
        surface,
        evidence: {
          source: "reopened_draft",
          expectedSha256: expectedFp.sha256,
          observedSha256: cancelledFp ? cancelledFp.sha256 : null,
          observedBytes: cancelledFp ? cancelledFp.bytes : null,
          draftId: cancelledState?.draftId ?? draftId ?? null,
          revision: cancelledState?.revision ?? null,
          observedDuringCancel: true,
        },
      });
    }

    const state = normalizeDraftRead(raw);
    lastState = state;
    if (!state || state.content === undefined) {
      lastFp = null;
      lastPendingMatch = false;
      continue;
    }

    const currentFp = fingerprint(state.content);
    lastFp = currentFp;
    draftIdMismatch = draftId !== undefined && state.draftId !== draftId;
    revisionMismatch =
      expectedRevision !== undefined && state.revision !== expectedRevision;

    if (
      currentFp.sha256 === expectedFp.sha256 &&
      !draftIdMismatch &&
      !revisionMismatch
    ) {
      const draftSettled = state.pending !== true && state.inFlight !== true;
      if (!draftSettled) {
        lastPendingMatch = true;
        continue;
      }
      return buildOutcome({
        kind: "draft",
        status: STATUSES.VERIFIED,
        reason: "draft_matched",
        attempts,
        delayed: attempts > 1,
        falseToast: false,
        surface,
        evidence: {
          source: "reopened_draft",
          draftId: state.draftId ?? draftId ?? null,
          revision: state.revision ?? expectedRevision ?? null,
          sha256: currentFp.sha256,
          bytes: currentFp.bytes,
        },
      });
    }
    lastPendingMatch = false;
  }

  const evidence = {
    source: "reopened_draft",
    expectedSha256: expectedFp.sha256,
    expectedBytes: expectedFp.bytes,
    observedSha256: lastFp ? lastFp.sha256 : null,
    observedBytes: lastFp ? lastFp.bytes : null,
    draftId: lastState?.draftId ?? draftId ?? null,
    revision: lastState?.revision ?? null,
    error: lastError ? String(lastError.message || lastError) : null,
  };

  if (lastError && !lastFp) {
    return buildOutcome({
      kind: "draft",
      status: STATUSES.UNCERTAIN,
      reason: "read_error",
      attempts,
      falseToast: claimedSuccess,
      surface,
      evidence,
    });
  }

  const matchesBefore = Boolean(
    beforeFp && lastFp && lastFp.sha256 === beforeFp.sha256,
  );
  const matchesExpectedContentOnly = Boolean(
    lastFp && lastFp.sha256 === expectedFp.sha256,
  );

  if (
    lastFp &&
    !matchesBefore &&
    (!matchesExpectedContentOnly || draftIdMismatch || revisionMismatch)
  ) {
    return buildOutcome({
      kind: "draft",
      status: STATUSES.UNCERTAIN,
      reason: "content_mismatch",
      attempts,
      falseToast: claimedSuccess,
      surface,
      evidence,
    });
  }

  if (lastPendingMatch) {
    return buildOutcome({
      kind: "draft",
      status: STATUSES.UNCERTAIN,
      reason: "save_still_pending",
      attempts,
      falseToast: claimedSuccess,
      surface,
      evidence,
    });
  }

  if (claimedSuccess) {
    return buildOutcome({
      kind: "draft",
      status: STATUSES.UNCERTAIN,
      reason: "false_success_toast",
      attempts,
      falseToast: true,
      surface,
      evidence,
    });
  }

  if (
    matchesBefore &&
    lastState?.confirmedUnchanged === true &&
    lastState?.inFlight === false &&
    !lastState?.pending
  ) {
    return buildOutcome({
      kind: "draft",
      status: STATUSES.FAILED,
      reason: "unchanged_after_settle",
      attempts,
      falseToast: false,
      surface,
      evidence,
    });
  }

  return buildOutcome({
    kind: "draft",
    status: STATUSES.UNCERTAIN,
    reason: "save_not_confirmed",
    attempts,
    falseToast: false,
    surface,
    evidence,
  });
}

function normalizeRecordList(raw) {
  if (Array.isArray(raw)) {
    return {
      records: raw,
      inFlight: undefined,
      pending: undefined,
      confirmedNotCreated: undefined,
    };
  }
  if (raw && typeof raw === "object" && Array.isArray(raw.records)) {
    return {
      records: raw.records,
      inFlight: raw.inFlight,
      pending: raw.pending,
      confirmedNotCreated: raw.confirmedNotCreated,
    };
  }
  return {
    records: [],
    inFlight: undefined,
    pending: undefined,
    confirmedNotCreated: undefined,
  };
}

function recordPayload(record) {
  if (!record || typeof record !== "object") return undefined;
  return record.payload !== undefined ? record.payload : record.content;
}

/**
 * Verify a submitted record by reading durable records and checking for
 * idempotency keys, payload fingerprints, and duplicates.
 */
async function verifySubmittedRecord(options = {}) {
  const {
    listRecords,
    expectedPayload,
    idempotencyKey,
    beforeIds,
    surface = null,
    pollIntervalsMs,
    sleep = defaultSleep,
    signal,
  } = options;

  if (typeof listRecords !== "function") {
    throw new TypeError(
      "verifySubmittedRecord requires a listRecords function.",
    );
  }

  const intervals = normalizeIntervals(pollIntervalsMs);
  const hasKey = hasValidKey(idempotencyKey);
  const hasExplicitBaseline = beforeIds !== undefined && beforeIds !== null;
  if (
    hasExplicitBaseline &&
    !(beforeIds instanceof Set || Array.isArray(beforeIds))
  ) {
    throw new TypeError(
      "beforeIds must be an Array or Set of prior record IDs.",
    );
  }
  const prior = hasExplicitBaseline
    ? beforeIds instanceof Set
      ? beforeIds
      : new Set(beforeIds)
    : null;
  const expectedFp =
    expectedPayload !== undefined ? fingerprint(expectedPayload) : null;
  const claimedSuccess = isSuccessToast(surface?.toast);

  if (signal?.aborted) {
    return buildOutcome({
      kind: "submit",
      status: STATUSES.UNCERTAIN,
      reason: "cancelled",
      attempts: 0,
      surface,
      evidence: {
        source: "record_list",
        idempotencyKey: hasKey ? idempotencyKey : null,
      },
    });
  }

  if (!hasKey && !(hasExplicitBaseline && expectedFp !== null)) {
    const reason =
      !hasExplicitBaseline && expectedFp !== null
        ? "missing_baseline"
        : "insufficient_verification_criteria";
    return buildOutcome({
      kind: "submit",
      status: STATUSES.UNCERTAIN,
      reason,
      attempts: 0,
      falseToast: claimedSuccess,
      surface,
      evidence: {
        source: "record_list",
        idempotencyKey: null,
        expectedSha256: expectedFp ? expectedFp.sha256 : null,
        hasExplicitBaseline,
      },
    });
  }

  let attempts = 0;
  let lastMeta = {
    records: [],
    inFlight: undefined,
    pending: undefined,
    confirmedNotCreated: undefined,
  };
  let lastError = null;
  let lastPendingMatch = null;
  let lastMissingIdentity = false;

  for (let i = 0; i <= intervals.length; i += 1) {
    if (signal?.aborted) {
      return buildOutcome({
        kind: "submit",
        status: STATUSES.UNCERTAIN,
        reason: "cancelled",
        attempts,
        surface,
        evidence: {
          source: "record_list",
          idempotencyKey: hasKey ? idempotencyKey : null,
        },
      });
    }

    if (i > 0) {
      await sleep(intervals[i - 1], signal);
      if (signal?.aborted) {
        return buildOutcome({
          kind: "submit",
          status: STATUSES.UNCERTAIN,
          reason: "cancelled",
          attempts,
          surface,
          evidence: {
            source: "record_list",
            idempotencyKey: hasKey ? idempotencyKey : null,
          },
        });
      }
    }

    attempts += 1;
    let raw;
    try {
      raw = await listRecords({ attempt: attempts, signal });
      lastError = null;
    } catch (err) {
      if (isAbortError(err, signal)) {
        return buildOutcome({
          kind: "submit",
          status: STATUSES.UNCERTAIN,
          reason: "cancelled",
          attempts,
          surface,
          evidence: {
            source: "record_list",
            idempotencyKey: hasKey ? idempotencyKey : null,
          },
        });
      }
      lastError = err;
      continue;
    }

    if (signal?.aborted) {
      const cancelledMeta = normalizeRecordList(raw);
      return buildOutcome({
        kind: "submit",
        status: STATUSES.UNCERTAIN,
        reason: "cancelled",
        attempts,
        surface,
        evidence: {
          source: "record_list",
          idempotencyKey: hasKey ? idempotencyKey : null,
          recordsObserved: cancelledMeta.records.length,
          observedDuringCancel: true,
        },
      });
    }

    lastMeta = normalizeRecordList(raw);
    const records = lastMeta.records;

    const matches = records.filter((record) => {
      if (!record || typeof record !== "object") return false;
      if (hasKey) {
        return record.idempotencyKey === idempotencyKey;
      }
      if (hasNonEmptyId(record.id) && prior.has(record.id)) return false;
      const payload = recordPayload(record);
      if (payload === undefined) return false;
      return fingerprint(payload).sha256 === expectedFp.sha256;
    });

    if (matches.length > 1) {
      const recordIds = matches.map((r) => (hasNonEmptyId(r.id) ? r.id : null));
      return buildOutcome({
        kind: "submit",
        status: STATUSES.DUPLICATE,
        reason: "duplicate_record",
        attempts,
        delayed: attempts > 1,
        recordIds,
        surface,
        evidence: {
          source: "record_list",
          idempotencyKey: hasKey ? idempotencyKey : null,
          matchCount: matches.length,
          recordIds,
          expectedSha256: expectedFp ? expectedFp.sha256 : null,
        },
      });
    }

    if (matches.length === 1) {
      const match = matches[0];
      const recordSettled =
        lastMeta.inFlight !== true &&
        lastMeta.pending !== true &&
        match.inFlight !== true &&
        match.pending !== true;
      if (!recordSettled) {
        lastPendingMatch = match;
        lastMissingIdentity = false;
        continue;
      }

      const observedPayload = recordPayload(match);
      const observedFp =
        observedPayload !== undefined ? fingerprint(observedPayload) : null;

      if (
        expectedFp &&
        (!observedFp || observedFp.sha256 !== expectedFp.sha256)
      ) {
        const validId = hasNonEmptyId(match.id) ? match.id : null;
        return buildOutcome({
          kind: "submit",
          status: STATUSES.UNCERTAIN,
          reason: "record_mismatch",
          attempts,
          delayed: attempts > 1,
          recordId: validId,
          recordIds: validId !== null ? [validId] : null,
          surface,
          evidence: {
            source: "record_list",
            idempotencyKey: hasKey ? idempotencyKey : null,
            expectedSha256: expectedFp.sha256,
            observedSha256: observedFp ? observedFp.sha256 : null,
          },
        });
      }

      if (!hasNonEmptyId(match.id)) {
        lastPendingMatch = null;
        lastMissingIdentity = true;
        continue;
      }

      const uiContradiction =
        surface?.buttonVisible === true ? "button_still_visible" : null;

      return buildOutcome({
        kind: "submit",
        status: STATUSES.VERIFIED,
        reason: "record_found",
        attempts,
        delayed: attempts > 1,
        falseToast: false,
        uiContradiction,
        recordId: match.id,
        recordIds: [match.id],
        surface,
        evidence: {
          source: "record_list",
          idempotencyKey: hasKey ? idempotencyKey : null,
          recordId: match.id,
          sha256: observedFp ? observedFp.sha256 : null,
          bytes: observedFp ? observedFp.bytes : null,
        },
      });
    }

    lastPendingMatch = null;
    lastMissingIdentity = false;
  }

  const evidence = {
    source: "record_list",
    idempotencyKey: hasKey ? idempotencyKey : null,
    expectedSha256: expectedFp ? expectedFp.sha256 : null,
    recordsObserved: lastMeta.records.length,
    error: lastError ? String(lastError.message || lastError) : null,
  };

  if (lastError) {
    return buildOutcome({
      kind: "submit",
      status: STATUSES.UNCERTAIN,
      reason: "read_error",
      attempts,
      falseToast: claimedSuccess,
      surface,
      evidence,
    });
  }

  if (lastPendingMatch) {
    const validId = hasNonEmptyId(lastPendingMatch.id)
      ? lastPendingMatch.id
      : null;
    return buildOutcome({
      kind: "submit",
      status: STATUSES.UNCERTAIN,
      reason: "write_still_in_flight",
      attempts,
      falseToast: claimedSuccess,
      recordId: validId,
      surface,
      evidence,
    });
  }

  if (lastMissingIdentity) {
    return buildOutcome({
      kind: "submit",
      status: STATUSES.UNCERTAIN,
      reason: "missing_record_identity",
      attempts,
      falseToast: claimedSuccess,
      surface,
      evidence,
    });
  }

  if (claimedSuccess) {
    return buildOutcome({
      kind: "submit",
      status: STATUSES.UNCERTAIN,
      reason: "false_success_toast",
      attempts,
      falseToast: true,
      surface,
      evidence,
    });
  }

  if (surface?.buttonVisible === false) {
    return buildOutcome({
      kind: "submit",
      status: STATUSES.UNCERTAIN,
      reason: "ui_only_without_record",
      attempts,
      falseToast: false,
      surface,
      evidence,
    });
  }

  if (
    lastMeta.confirmedNotCreated === true &&
    lastMeta.inFlight === false &&
    lastMeta.pending !== true
  ) {
    return buildOutcome({
      kind: "submit",
      status: STATUSES.FAILED,
      reason: "record_not_found",
      attempts,
      falseToast: false,
      surface,
      evidence,
    });
  }

  return buildOutcome({
    kind: "submit",
    status: STATUSES.UNCERTAIN,
    reason: "record_not_confirmed",
    attempts,
    falseToast: false,
    surface,
    evidence,
  });
}

function defaultStatFile(filePath) {
  return fs.promises.stat(filePath);
}

function defaultReadFile(filePath) {
  return fs.promises.readFile(filePath);
}

/**
 * Verify an exported file by statting, reopening, fingerprinting, checking
 * stability across polls while growing, and optionally validating its format.
 */
async function verifyExportedFile(options = {}) {
  const {
    filePath,
    expectedContent,
    expectedSha256,
    minBytes = 1,
    validateFormat,
    statFile = defaultStatFile,
    readFile = defaultReadFile,
    surface = null,
    pollIntervalsMs,
    sleep = defaultSleep,
    signal,
  } = options;

  if (!filePath || typeof filePath !== "string") {
    throw new TypeError("verifyExportedFile requires a filePath string.");
  }

  const intervals = normalizeIntervals(pollIntervalsMs);
  const expectedFp =
    expectedContent !== undefined ? fingerprint(expectedContent) : null;
  const targetSha256 = expectedSha256
    ? String(expectedSha256).toLowerCase()
    : expectedFp
      ? expectedFp.sha256
      : null;
  const claimedSuccess = isSuccessToast(surface?.toast);

  let attempts = 0;
  let lastFileState = "missing";
  let lastFp = null;
  let lastSize = null;
  let lastError = null;
  let previousSnapshot = null;
  let fileChangedBetweenLastPolls = false;
  let formatFailure = null;

  for (let i = 0; i <= intervals.length; i += 1) {
    if (signal?.aborted) {
      return buildOutcome({
        kind: "export",
        status: STATUSES.UNCERTAIN,
        reason: "cancelled",
        attempts,
        surface,
        evidence: { source: "reopened_file", filePath },
      });
    }

    if (i > 0) {
      await sleep(intervals[i - 1], signal);
      if (signal?.aborted) {
        return buildOutcome({
          kind: "export",
          status: STATUSES.UNCERTAIN,
          reason: "cancelled",
          attempts,
          surface,
          evidence: { source: "reopened_file", filePath },
        });
      }
    }

    attempts += 1;
    let stat;
    try {
      stat = await statFile(filePath, { attempt: attempts, signal });
      lastError = null;
    } catch (err) {
      if (isAbortError(err, signal)) {
        return buildOutcome({
          kind: "export",
          status: STATUSES.UNCERTAIN,
          reason: "cancelled",
          attempts,
          surface,
          evidence: { source: "reopened_file", filePath },
        });
      }
      if (err?.code === "ENOENT") {
        lastFileState = "missing";
        lastSize = null;
        lastFp = null;
        previousSnapshot = null;
        continue;
      }
      lastFileState = "read_error";
      lastError = err;
      continue;
    }

    if (signal?.aborted) {
      return buildOutcome({
        kind: "export",
        status: STATUSES.UNCERTAIN,
        reason: "cancelled",
        attempts,
        surface,
        evidence: {
          source: "reopened_file",
          filePath,
          bytes: stat?.size ?? lastSize,
          sha256: lastFp ? lastFp.sha256 : null,
          observedDuringCancel: true,
        },
      });
    }

    if (!stat) {
      lastFileState = "missing";
      lastSize = null;
      lastFp = null;
      previousSnapshot = null;
      continue;
    }

    if (typeof stat.isFile === "function" && !stat.isFile()) {
      lastFileState = "not_regular_file";
      lastSize = stat.size ?? null;
      lastFp = null;
      previousSnapshot = null;
      continue;
    }

    let rawBuf;
    try {
      rawBuf = await readFile(filePath, { attempt: attempts, signal });
      lastError = null;
    } catch (err) {
      if (isAbortError(err, signal)) {
        return buildOutcome({
          kind: "export",
          status: STATUSES.UNCERTAIN,
          reason: "cancelled",
          attempts,
          surface,
          evidence: { source: "reopened_file", filePath },
        });
      }
      if (err?.code === "ENOENT") {
        lastFileState = "missing";
        lastSize = null;
        lastFp = null;
        previousSnapshot = null;
        continue;
      }
      lastFileState = "read_error";
      lastError = err;
      continue;
    }

    if (signal?.aborted) {
      let cancelledFp = null;
      if (rawBuf !== undefined) {
        try {
          cancelledFp = fingerprint(toBuffer(rawBuf));
        } catch {
          cancelledFp = null;
        }
      }
      return buildOutcome({
        kind: "export",
        status: STATUSES.UNCERTAIN,
        reason: "cancelled",
        attempts,
        surface,
        evidence: {
          source: "reopened_file",
          filePath,
          bytes: cancelledFp ? cancelledFp.bytes : lastSize,
          sha256: cancelledFp ? cancelledFp.sha256 : null,
          observedDuringCancel: true,
        },
      });
    }

    const buf = toBuffer(rawBuf);
    const currentFp = fingerprint(buf);
    if (
      typeof stat.size === "number" &&
      Number.isFinite(stat.size) &&
      stat.size !== buf.byteLength
    ) {
      lastSize = buf.byteLength;
      lastFp = currentFp;
      lastFileState = "changing";
      fileChangedBetweenLastPolls = true;
      previousSnapshot = null;
      continue;
    }

    const currentSnapshot = { size: buf.byteLength, sha256: currentFp.sha256 };
    const isStable =
      previousSnapshot !== null &&
      previousSnapshot.size === currentSnapshot.size &&
      previousSnapshot.sha256 === currentSnapshot.sha256;
    fileChangedBetweenLastPolls = previousSnapshot !== null && !isStable;
    previousSnapshot = currentSnapshot;
    lastSize = buf.byteLength;
    lastFp = currentFp;

    if (buf.byteLength === 0) {
      lastFileState = "empty";
      continue;
    }
    if (buf.byteLength < minBytes) {
      lastFileState = "too_small";
      continue;
    }

    if (stat.pending === true || stat.inFlight === true) {
      lastFileState = "changing";
      fileChangedBetweenLastPolls = true;
      continue;
    }

    if (targetSha256) {
      if (currentFp.sha256 !== targetSha256) {
        lastFileState = "content_mismatch";
        continue;
      }
      if (fileChangedBetweenLastPolls) {
        lastFileState = "changing";
        continue;
      }
    } else if (!isStable) {
      lastFileState = "changing";
      continue;
    }

    if (typeof validateFormat === "function") {
      let verdict;
      try {
        verdict = await validateFormat(buf, stat, { signal });
      } catch (err) {
        if (isAbortError(err, signal)) {
          return buildOutcome({
            kind: "export",
            status: STATUSES.UNCERTAIN,
            reason: "cancelled",
            attempts,
            surface,
            evidence: {
              source: "reopened_file",
              filePath,
              bytes: currentFp.bytes,
              sha256: currentFp.sha256,
              observedDuringCancel: true,
            },
          });
        }
        throw err;
      }
      if (signal?.aborted) {
        return buildOutcome({
          kind: "export",
          status: STATUSES.UNCERTAIN,
          reason: "cancelled",
          attempts,
          surface,
          evidence: {
            source: "reopened_file",
            filePath,
            bytes: currentFp.bytes,
            sha256: currentFp.sha256,
            observedDuringCancel: true,
          },
        });
      }
      const ok =
        typeof verdict === "boolean"
          ? verdict
          : Boolean(verdict && verdict.ok === true);
      if (!ok) {
        lastFileState = "format_invalid";
        formatFailure =
          verdict && typeof verdict === "object" && verdict.reason
            ? String(verdict.reason)
            : "format_validation_failed";
        return buildOutcome({
          kind: "export",
          status: STATUSES.UNCERTAIN,
          reason: "format_invalid",
          attempts,
          delayed: attempts > 1,
          falseToast: claimedSuccess,
          surface,
          evidence: {
            source: "reopened_file",
            filePath,
            fileState: "format_invalid",
            formatFailure,
            bytes: currentFp.bytes,
            sha256: currentFp.sha256,
            stable: isStable || !fileChangedBetweenLastPolls,
          },
        });
      }
    }

    return buildOutcome({
      kind: "export",
      status: STATUSES.VERIFIED,
      reason: "file_verified",
      attempts,
      delayed: attempts > 1,
      falseToast: false,
      surface,
      evidence: {
        source: "reopened_file",
        filePath,
        fileState: "verified",
        bytes: currentFp.bytes,
        sha256: currentFp.sha256,
        stable: true,
      },
    });
  }

  const evidence = {
    source: "reopened_file",
    filePath,
    fileState: lastFileState,
    bytes: lastFp ? lastFp.bytes : lastSize,
    sha256: lastFp ? lastFp.sha256 : null,
    expectedSha256: targetSha256,
    formatFailure,
    error: lastError ? String(lastError.message || lastError) : null,
  };

  if (lastFileState === "read_error") {
    return buildOutcome({
      kind: "export",
      status: STATUSES.UNCERTAIN,
      reason: "read_error",
      attempts,
      falseToast: claimedSuccess,
      surface,
      evidence,
    });
  }

  if (
    lastFileState === "missing" ||
    lastFileState === "empty" ||
    lastFileState === "too_small"
  ) {
    const reason = claimedSuccess
      ? "false_success_toast"
      : lastFileState === "missing"
        ? "file_missing"
        : lastFileState === "empty"
          ? "empty_file"
          : "file_too_small";
    return buildOutcome({
      kind: "export",
      status: STATUSES.UNCERTAIN,
      reason,
      attempts,
      falseToast: claimedSuccess,
      surface,
      evidence,
    });
  }

  if (lastFileState === "changing" || fileChangedBetweenLastPolls) {
    return buildOutcome({
      kind: "export",
      status: STATUSES.UNCERTAIN,
      reason: "file_still_changing",
      attempts,
      falseToast: claimedSuccess,
      surface,
      evidence: { ...evidence, stable: false },
    });
  }

  if (lastFileState === "content_mismatch") {
    return buildOutcome({
      kind: "export",
      status: STATUSES.UNCERTAIN,
      reason: "content_mismatch",
      attempts,
      falseToast: claimedSuccess,
      surface,
      evidence,
    });
  }

  return buildOutcome({
    kind: "export",
    status: STATUSES.UNCERTAIN,
    reason: claimedSuccess ? "false_success_toast" : lastFileState,
    attempts,
    falseToast: claimedSuccess,
    surface,
    evidence,
  });
}

/**
 * Execute a write callback at most once, then run independent verification.
 * Even if the write throws or verification returns uncertain/duplicate/failed,
 * `write()` is never retried automatically.
 */
async function executeVerifiedWrite({ write, verify } = {}) {
  if (typeof write !== "function") {
    throw new TypeError("executeVerifiedWrite requires a write function.");
  }
  if (typeof verify !== "function") {
    throw new TypeError("executeVerifiedWrite requires a verify function.");
  }

  let writeResult;
  let writeError = null;
  let writesAttempted = 0;

  try {
    writesAttempted = 1;
    writeResult = await write();
  } catch (err) {
    writeError = err;
  }

  const outcome = await verify({ writeResult, writeError });
  return {
    outcome,
    writesAttempted,
    autoRetried: false,
    writeError,
  };
}

module.exports = {
  STATUSES,
  SURFACE_SIGNALS,
  DEFAULT_POLL_INTERVALS_MS,
  fingerprint,
  isSuccessToast,
  canAutoRetry,
  nextStepsFor,
  verifySavedDraft,
  verifySubmittedRecord,
  verifyExportedFile,
  executeVerifiedWrite,
};
