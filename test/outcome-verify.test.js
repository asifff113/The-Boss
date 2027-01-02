"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { test } = require("node:test");

const {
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
} = require("../app/outcome-verify");
const { fixtures } = require("./fixtures/outcome-fixtures");

function noopSleep() {
  return Promise.resolve();
}

function makeDraftReader(reads) {
  let index = 0;
  return async () => {
    const value = reads[Math.min(index, reads.length - 1)];
    index += 1;
    return value;
  };
}

function makeRecordLister(polls) {
  let index = 0;
  return async () => {
    const value = polls[Math.min(index, polls.length - 1)];
    index += 1;
    return value;
  };
}

test("exports authoritative statuses, surface signal list, and TB-37B fingerprint shape", () => {
  assert.deepEqual(STATUSES, {
    VERIFIED: "verified",
    UNCERTAIN: "uncertain",
    DUPLICATE: "duplicate",
    FAILED: "failed",
  });
  assert.deepEqual(SURFACE_SIGNALS, [
    "toast",
    "button_hidden",
    "button_visible",
    "timer",
    "model_claim",
    "visual_change",
  ]);
  assert.deepEqual(DEFAULT_POLL_INTERVALS_MS, [150, 350, 700]);

  const textFp = fingerprint("hello world");
  assert.deepEqual(Object.keys(textFp).sort(), ["bytes", "sha256"]);
  assert.equal(textFp.bytes, 11);
  assert.match(textFp.sha256, /^[0-9a-f]{64}$/);

  const bufFp = fingerprint(Buffer.from("hello world", "utf8"));
  assert.deepEqual(bufFp, textFp);

  const objA = fingerprint({ b: 2, a: 1, nested: { y: true, x: "ok" } });
  const objB = fingerprint({ a: 1, nested: { x: "ok", y: true }, b: 2 });
  assert.deepEqual(objA, objB);
  assert.throws(() => fingerprint(undefined), TypeError);
});

test("isSuccessToast detects claiming toasts and ignores failure toasts", () => {
  assert.equal(isSuccessToast("Draft saved"), true);
  assert.equal(isSuccessToast("Submitted successfully"), true);
  assert.equal(isSuccessToast({ text: "Export complete" }), true);
  assert.equal(isSuccessToast("Could not save draft"), false);
  assert.equal(isSuccessToast("Export failed"), false);
  assert.equal(isSuccessToast("Saving..."), false);
  assert.equal(isSuccessToast(null), false);
});

test("canAutoRetry always returns false and nextStepsFor never recommends auto-retry", () => {
  for (const status of Object.values(STATUSES)) {
    assert.equal(canAutoRetry({ status }), false);
    assert.equal(
      canAutoRetry({ status, reason: "false_success_toast" }),
      false,
    );
  }
  assert.equal(canAutoRetry(null), false);
  assert.equal(canAutoRetry(undefined), false);

  const steps = nextStepsFor("submit", "uncertain", "false_success_toast");
  assert.ok(steps.length >= 1);
  assert.ok(steps.some((line) => /do not retry automatically/i.test(line)));
});

test("fixture 1: false success toast on draft returns uncertain without auto-retry", async () => {
  const f = fixtures.falseSuccessToastDraft;
  const outcome = await verifySavedDraft({
    readDraft: makeDraftReader(f.reads),
    expectedContent: f.expectedContent,
    beforeContent: f.beforeContent,
    draftId: f.draftId,
    expectedRevision: f.expectedRevision,
    surface: f.surface,
    pollIntervalsMs: [10],
    sleep: noopSleep,
  });

  assert.equal(outcome.status, f.expected.status);
  assert.equal(outcome.reason, f.expected.reason);
  assert.equal(outcome.falseToast, f.expected.falseToast);
  assert.equal(outcome.autoRetry, false);
  assert.equal(outcome.retryAllowed, false);
  assert.ok(outcome.surfaceSignalsIgnored.includes("toast"));
  assert.equal(outcome.evidence.source, "reopened_draft");
});

test("fixture 2: false success toast on submit returns uncertain without auto-retry", async () => {
  const f = fixtures.falseSuccessToastSubmit;
  const outcome = await verifySubmittedRecord({
    listRecords: makeRecordLister(f.polls),
    expectedPayload: f.expectedPayload,
    idempotencyKey: f.idempotencyKey,
    beforeIds: f.beforeIds,
    surface: f.surface,
    pollIntervalsMs: [10],
    sleep: noopSleep,
  });

  assert.equal(outcome.status, f.expected.status);
  assert.equal(outcome.reason, f.expected.reason);
  assert.equal(outcome.falseToast, f.expected.falseToast);
  assert.equal(outcome.autoRetry, false);
  assert.equal(outcome.retryAllowed, false);
  assert.ok(outcome.surfaceSignalsIgnored.includes("toast"));
  assert.ok(outcome.surfaceSignalsIgnored.includes("button_hidden"));
});

test("fixture 3: submit button vanished without record returns uncertain", async () => {
  const f = fixtures.failedDialogButtonVanished;
  const outcome = await verifySubmittedRecord({
    listRecords: makeRecordLister(f.polls),
    expectedPayload: f.expectedPayload,
    idempotencyKey: f.idempotencyKey,
    beforeIds: f.beforeIds,
    surface: f.surface,
    pollIntervalsMs: [10],
    sleep: noopSleep,
  });

  assert.equal(outcome.status, f.expected.status);
  assert.equal(outcome.reason, f.expected.reason);
  assert.equal(outcome.falseToast, f.expected.falseToast);
  assert.equal(outcome.autoRetry, false);
});

test("fixture 4: false success toast on export handles missing and 0-byte files", async () => {
  const f = fixtures.falseSuccessToastExport;

  for (const variant of [f.missingVariant, f.emptyVariant]) {
    let idx = 0;
    const outcome = await verifyExportedFile({
      filePath: f.filePath,
      expectedContent: f.expectedContent,
      surface: f.surface,
      pollIntervalsMs: [10],
      sleep: noopSleep,
      statFile: async () => {
        const st = variant.stats[Math.min(idx, variant.stats.length - 1)];
        idx += 1;
        if (st === null) {
          const err = new Error("ENOENT");
          err.code = "ENOENT";
          throw err;
        }
        return st;
      },
      readFile: async () =>
        variant.buffers[
          Math.min(Math.max(0, idx - 1), variant.buffers.length - 1)
        ],
    });

    assert.equal(outcome.status, f.expected.status);
    assert.equal(outcome.reason, f.expected.reason);
    assert.equal(outcome.falseToast, f.expected.falseToast);
    assert.equal(outcome.evidence.fileState, variant.fileState);
    assert.equal(outcome.autoRetry, false);
  }
});

test("fixture 5: delayed draft save confirms on attempt 3", async () => {
  const f = fixtures.delayedSaveDraft;
  const delays = [];
  const outcome = await verifySavedDraft({
    readDraft: makeDraftReader(f.reads),
    expectedContent: f.expectedContent,
    beforeContent: f.beforeContent,
    draftId: f.draftId,
    expectedRevision: f.expectedRevision,
    surface: f.surface,
    pollIntervalsMs: [10, 20, 30],
    sleep: async (ms) => {
      delays.push(ms);
    },
  });

  assert.equal(outcome.status, f.expected.status);
  assert.equal(outcome.delayed, f.expected.delayed);
  assert.equal(outcome.attempts, f.expected.attempts);
  assert.deepEqual(delays, [10, 20]);
  assert.equal(outcome.autoRetry, false);
  assert.equal(outcome.evidence.sha256, fingerprint(f.expectedContent).sha256);
});

test("fixture 6: delayed draft save timeout returns uncertain save_not_confirmed", async () => {
  const f = fixtures.delayedSaveDraftTimeout;
  const outcome = await verifySavedDraft({
    readDraft: makeDraftReader(f.reads),
    expectedContent: f.expectedContent,
    beforeContent: f.beforeContent,
    draftId: f.draftId,
    expectedRevision: f.expectedRevision,
    surface: f.surface,
    pollIntervalsMs: [10, 20],
    sleep: noopSleep,
  });

  assert.equal(outcome.status, f.expected.status);
  assert.equal(outcome.reason, f.expected.reason);
  assert.equal(outcome.attempts, 3);
  assert.equal(outcome.autoRetry, false);
});

test("fixture 7: delayed export file waits through ENOENT and partial write until stable", async () => {
  const f = fixtures.delayedExportFile;
  let stepIndex = 0;

  const outcome = await verifyExportedFile({
    filePath: f.filePath,
    expectedContent: f.expectedContent,
    surface: f.surface,
    pollIntervalsMs: [10, 20, 30],
    sleep: noopSleep,
    statFile: async () => {
      const step = f.steps[Math.min(stepIndex, f.steps.length - 1)];
      stepIndex += 1;
      if (step.code === "ENOENT") {
        const err = new Error("missing");
        err.code = "ENOENT";
        throw err;
      }
      return {
        size: Buffer.byteLength(step.content, "utf8"),
        pending: step.pending,
        isFile: () => true,
      };
    },
    readFile: async () => {
      const step =
        f.steps[Math.min(Math.max(0, stepIndex - 1), f.steps.length - 1)];
      return Buffer.from(step.content, "utf8");
    },
  });

  assert.equal(outcome.status, f.expected.status);
  assert.equal(outcome.delayed, f.expected.delayed);
  assert.equal(outcome.attempts, 4);
  assert.equal(outcome.evidence.source, "reopened_file");
  assert.equal(outcome.evidence.sha256, fingerprint(f.expectedContent).sha256);
  assert.equal(outcome.autoRetry, false);
});

test("fixture 8: duplicate records with same idempotencyKey return duplicate", async () => {
  const f = fixtures.duplicateSubmittedRecord;
  const outcome = await verifySubmittedRecord({
    listRecords: makeRecordLister(f.polls),
    expectedPayload: f.expectedPayload,
    idempotencyKey: f.idempotencyKey,
    beforeIds: f.beforeIds,
    surface: f.surface,
    pollIntervalsMs: [10],
    sleep: noopSleep,
  });

  assert.equal(outcome.status, f.expected.status);
  assert.deepEqual(outcome.recordIds, f.expected.recordIds);
  assert.equal(outcome.autoRetry, false);
  assert.equal(outcome.retryAllowed, false);
});

test("fixture 9: duplicate new records by payload fingerprint without idempotencyKey", async () => {
  const f = fixtures.duplicateByPayloadWithoutKey;
  const outcome = await verifySubmittedRecord({
    listRecords: makeRecordLister(f.polls),
    expectedPayload: f.expectedPayload,
    beforeIds: f.beforeIds,
    surface: f.surface,
    pollIntervalsMs: [10],
    sleep: noopSleep,
  });

  assert.equal(outcome.status, f.expected.status);
  assert.deepEqual(outcome.recordIds, f.expected.recordIds);
  assert.equal(outcome.autoRetry, false);
});

test("fixture 10: verified submit despite button still visible reports uiContradiction", async () => {
  const f = fixtures.successfulSubmitButtonStillVisible;
  const outcome = await verifySubmittedRecord({
    listRecords: makeRecordLister(f.polls),
    expectedPayload: f.expectedPayload,
    idempotencyKey: f.idempotencyKey,
    beforeIds: f.beforeIds,
    surface: f.surface,
    pollIntervalsMs: [10],
    sleep: noopSleep,
  });

  assert.equal(outcome.status, f.expected.status);
  assert.equal(outcome.recordId, f.expected.recordId);
  assert.equal(outcome.uiContradiction, f.expected.uiContradiction);
  assert.equal(outcome.autoRetry, false);
});

test("fixture 11: clean confirmed failed draft returns failed", async () => {
  const f = fixtures.cleanConfirmedFailedDraft;
  const outcome = await verifySavedDraft({
    readDraft: makeDraftReader(f.reads),
    expectedContent: f.expectedContent,
    beforeContent: f.beforeContent,
    draftId: f.draftId,
    expectedRevision: f.expectedRevision,
    surface: f.surface,
    pollIntervalsMs: [10],
    sleep: noopSleep,
  });

  assert.equal(outcome.status, f.expected.status);
  assert.equal(outcome.reason, "unchanged_after_settle");
  assert.equal(outcome.falseToast, false);
  assert.equal(outcome.autoRetry, false);
});

test("fixture 12: mismatched draft content returns uncertain content_mismatch", async () => {
  const f = fixtures.mismatchedDraftContent;
  const outcome = await verifySavedDraft({
    readDraft: makeDraftReader(f.reads),
    expectedContent: f.expectedContent,
    beforeContent: f.beforeContent,
    draftId: f.draftId,
    expectedRevision: f.expectedRevision,
    surface: f.surface,
    pollIntervalsMs: [10],
    sleep: noopSleep,
  });

  assert.equal(outcome.status, f.expected.status);
  assert.equal(outcome.reason, f.expected.reason);
  assert.equal(outcome.falseToast, true);
  assert.equal(outcome.autoRetry, false);
});

test("fixture 13: export format failure returns uncertain format_invalid", async () => {
  const f = fixtures.exportFormatFailure;
  const buf = Buffer.from(f.content, "utf8");
  const outcome = await verifyExportedFile({
    filePath: f.filePath,
    surface: f.surface,
    pollIntervalsMs: [10],
    sleep: noopSleep,
    statFile: async () => ({ size: buf.byteLength, isFile: () => true }),
    readFile: async () => buf,
    validateFormat: (data) => data.toString("utf8").startsWith("id,status\n"),
  });

  assert.equal(outcome.status, f.expected.status);
  assert.equal(outcome.reason, f.expected.reason);
  assert.equal(outcome.falseToast, true);
  assert.equal(outcome.autoRetry, false);
});

test("verifyExportedFile checks real temp-dir files and cleans up", async (t) => {
  const dir = await fs.promises.mkdtemp(path.join(os.tmpdir(), "tb15-export-"));
  t.after(async () => {
    await fs.promises.rm(dir, { recursive: true, force: true });
  });

  const validFile = path.join(dir, "ok.csv");
  const content = "id,name\n1,alpha\n2,beta\n";
  await fs.promises.writeFile(validFile, content, "utf8");

  const okOutcome = await verifyExportedFile({
    filePath: validFile,
    expectedSha256: fingerprint(content).sha256,
    validateFormat: (buf) => buf.toString("utf8").startsWith("id,name\n"),
    pollIntervalsMs: [5],
    sleep: noopSleep,
  });
  assert.equal(okOutcome.status, "verified");
  assert.equal(okOutcome.evidence.source, "reopened_file");
  assert.equal(okOutcome.evidence.bytes, Buffer.byteLength(content, "utf8"));

  const missingOutcome = await verifyExportedFile({
    filePath: path.join(dir, "missing.csv"),
    surface: { toast: "Export complete" },
    pollIntervalsMs: [5],
    sleep: noopSleep,
  });
  assert.equal(missingOutcome.status, "uncertain");
  assert.equal(missingOutcome.reason, "false_success_toast");
  assert.equal(missingOutcome.evidence.fileState, "missing");

  const emptyFile = path.join(dir, "empty.csv");
  await fs.promises.writeFile(emptyFile, "", "utf8");
  const emptyOutcome = await verifyExportedFile({
    filePath: emptyFile,
    pollIntervalsMs: [5],
    sleep: noopSleep,
  });
  assert.equal(emptyOutcome.status, "uncertain");
  assert.equal(emptyOutcome.reason, "empty_file");
});

test("verifySavedDraft, verifySubmittedRecord, and verifyExportedFile honor AbortSignal mid-poll", async () => {
  const draftAbort = new AbortController();
  let draftCalls = 0;
  const draftOutcome = await verifySavedDraft({
    readDraft: async () => {
      draftCalls += 1;
      draftAbort.abort();
      return { content: "old" };
    },
    expectedContent: "new",
    pollIntervalsMs: [50, 50],
    signal: draftAbort.signal,
  });
  assert.equal(draftOutcome.status, "uncertain");
  assert.equal(draftOutcome.reason, "cancelled");
  assert.equal(draftCalls, 1);

  const submitAbort = new AbortController();
  let submitCalls = 0;
  const submitOutcome = await verifySubmittedRecord({
    listRecords: async () => {
      submitCalls += 1;
      submitAbort.abort();
      return [];
    },
    idempotencyKey: "k-1",
    pollIntervalsMs: [50, 50],
    signal: submitAbort.signal,
  });
  assert.equal(submitOutcome.status, "uncertain");
  assert.equal(submitOutcome.reason, "cancelled");
  assert.equal(submitCalls, 1);

  const exportAbort = new AbortController();
  let exportCalls = 0;
  const exportOutcome = await verifyExportedFile({
    filePath: "/virtual/abort.csv",
    pollIntervalsMs: [50, 50],
    signal: exportAbort.signal,
    statFile: async () => {
      exportCalls += 1;
      exportAbort.abort();
      const err = new Error("ENOENT");
      err.code = "ENOENT";
      throw err;
    },
  });
  assert.equal(exportOutcome.status, "uncertain");
  assert.equal(exportOutcome.reason, "cancelled");
  assert.equal(exportCalls, 1);
});

test("executeVerifiedWrite calls write exactly once across every non-verified outcome", async () => {
  const nonVerifiedCases = [
    {
      name: "uncertain",
      outcome: { status: "uncertain", reason: "false_success_toast" },
    },
    {
      name: "duplicate",
      outcome: { status: "duplicate", reason: "duplicate_record" },
    },
    {
      name: "failed",
      outcome: { status: "failed", reason: "unchanged_after_settle" },
    },
  ];

  for (const tc of nonVerifiedCases) {
    let writeCount = 0;
    let verifyCount = 0;
    const result = await executeVerifiedWrite({
      write: async () => {
        writeCount += 1;
        return { ok: true };
      },
      verify: async () => {
        verifyCount += 1;
        return tc.outcome;
      },
    });
    assert.equal(writeCount, 1, `${tc.name} must call write once`);
    assert.equal(verifyCount, 1, `${tc.name} must call verify once`);
    assert.equal(result.writesAttempted, 1);
    assert.equal(result.autoRetried, false);
    assert.equal(result.outcome, tc.outcome);
  }

  let thrownWrites = 0;
  const crashResult = await executeVerifiedWrite({
    write: async () => {
      thrownWrites += 1;
      throw new Error("network dropped after send");
    },
    verify: async ({ writeError }) => {
      assert.match(writeError.message, /network dropped/);
      return { status: "uncertain", reason: "read_error", autoRetry: false };
    },
  });
  assert.equal(thrownWrites, 1);
  assert.equal(crashResult.writesAttempted, 1);
  assert.equal(crashResult.autoRetried, false);
  assert.equal(crashResult.outcome.status, "uncertain");
});

test("regression (TB-15): verifyExportedFile requires stable consecutive reads even on the final poll", async () => {
  function runExport(reads, extra = {}) {
    let idx = 0;
    return verifyExportedFile({
      filePath: "/virtual/exports/growing.csv",
      pollIntervalsMs: [0, 0],
      sleep: noopSleep,
      statFile: async () => {
        const entry = reads[Math.min(idx, reads.length - 1)];
        const buf = Buffer.from(entry.data, "utf8");
        return {
          size: entry.statSize ?? buf.byteLength,
          pending: entry.pending ?? false,
          inFlight: entry.inFlight ?? false,
          isFile: () => true,
        };
      },
      readFile: async () => {
        const entry = reads[Math.min(idx, reads.length - 1)];
        idx += 1;
        return Buffer.from(entry.data, "utf8");
      },
      ...extra,
    });
  }

  // Growing bytes without expected hash: "a", "ab", "abc"
  const growing = await runExport([
    { data: "a" },
    { data: "ab" },
    { data: "abc" },
  ]);
  assert.equal(growing.status, "uncertain");
  assert.equal(growing.reason, "file_still_changing");
  assert.equal(growing.autoRetry, false);

  // Same-length changing bytes without expected hash: "a", "b", "c"
  const churning = await runExport([
    { data: "a" },
    { data: "b" },
    { data: "c" },
  ]);
  assert.equal(churning.status, "uncertain");
  assert.equal(churning.reason, "file_still_changing");
  assert.equal(churning.autoRetry, false);

  // Two-poll growing without expected hash: "a", "aa"
  const twoPoll = await runExport([{ data: "a" }, { data: "aa" }], {
    pollIntervalsMs: [0],
  });
  assert.equal(twoPoll.status, "uncertain");
  assert.equal(twoPoll.reason, "file_still_changing");
  assert.equal(twoPoll.evidence.stable, false);

  // Single-poll without expected hash cannot prove stability
  const singlePoll = await runExport([{ data: "a" }], {
    pollIntervalsMs: [],
  });
  assert.equal(singlePoll.status, "uncertain");
  assert.equal(singlePoll.reason, "file_still_changing");

  // With expected content reached only on the final poll
  const expectedOnLast = await runExport([{ data: "a" }, { data: "ab" }], {
    expectedContent: "ab",
    pollIntervalsMs: [0],
  });
  assert.equal(expectedOnLast.status, "uncertain");
  assert.equal(expectedOnLast.reason, "file_still_changing");

  // Stat size disagrees with read bytes mid-read
  const sizeMismatch = await runExport([
    { data: "ab", statSize: 5 },
    { data: "ab", statSize: 5 },
    { data: "ab", statSize: 5 },
  ]);
  assert.equal(sizeMismatch.status, "uncertain");
  assert.equal(sizeMismatch.reason, "file_still_changing");

  // inFlight stat stays uncertain
  const inFlight = await runExport([
    { data: "ab", inFlight: true },
    { data: "ab", inFlight: true },
    { data: "ab", inFlight: true },
  ]);
  assert.equal(inFlight.status, "uncertain");
  assert.equal(inFlight.reason, "file_still_changing");

  // Positive control: "a", "ab", "ab" stabilizes and verifies
  const stable = await runExport([
    { data: "a" },
    { data: "ab" },
    { data: "ab" },
  ]);
  assert.equal(stable.status, "verified");
  assert.equal(stable.attempts, 3);
  assert.equal(stable.delayed, true);
  assert.equal(stable.evidence.stable, true);
  assert.equal(stable.autoRetry, false);
});

test("regression (TB-15): verifySubmittedRecord rejects unrelated rows, missing baseline, and missing IDs", async () => {
  // Lone unrelated old row with beforeIds: [], no key, no expectedPayload
  const unrelatedEmpty = await verifySubmittedRecord({
    listRecords: makeRecordLister([[{ id: "old-1", payload: "Z" }]]),
    beforeIds: [],
    pollIntervalsMs: [0],
    sleep: noopSleep,
  });
  assert.equal(unrelatedEmpty.status, "uncertain");
  assert.equal(unrelatedEmpty.autoRetry, false);

  // Lone unrelated old row with beforeIds omitted, no key, no expectedPayload
  const unrelatedNoBase = await verifySubmittedRecord({
    listRecords: makeRecordLister([[{ id: "old-1", payload: "Z" }]]),
    pollIntervalsMs: [0],
    sleep: noopSleep,
  });
  assert.equal(unrelatedNoBase.status, "uncertain");
  assert.equal(unrelatedNoBase.autoRetry, false);

  // Matching expectedPayload with baseline omitted accepts preexisting row otherwise
  const missingBaseline = await verifySubmittedRecord({
    listRecords: makeRecordLister([[{ id: "old-1", payload: "A" }]]),
    expectedPayload: "A",
    pollIntervalsMs: [0],
    sleep: noopSleep,
  });
  assert.equal(missingBaseline.status, "uncertain");
  assert.equal(missingBaseline.reason, "missing_baseline");
  assert.equal(missingBaseline.autoRetry, false);

  // Matching row without a valid non-empty ID must stay uncertain even with explicit baseline
  for (const badId of [undefined, null, "", "   "]) {
    const missingId = await verifySubmittedRecord({
      listRecords: makeRecordLister([[{ id: badId, payload: "A" }]]),
      expectedPayload: "A",
      beforeIds: [],
      pollIntervalsMs: [0],
      sleep: noopSleep,
    });
    assert.equal(missingId.status, "uncertain", `id=${JSON.stringify(badId)}`);
    assert.equal(missingId.reason, "missing_record_identity");
    assert.equal(missingId.autoRetry, false);
  }

  // Blank/whitespace idempotencyKey must not match
  const blankKey = await verifySubmittedRecord({
    listRecords: makeRecordLister([
      [{ id: "rec-1", idempotencyKey: "   ", payload: "A" }],
    ]),
    idempotencyKey: "   ",
    expectedPayload: "A",
    pollIntervalsMs: [0],
    sleep: noopSleep,
  });
  assert.equal(blankKey.status, "uncertain");
  assert.equal(blankKey.autoRetry, false);

  // Keyed record with missing ID must stay uncertain
  const keyedMissingId = await verifySubmittedRecord({
    listRecords: makeRecordLister([
      [{ id: "", idempotencyKey: "k-1", payload: "A" }],
    ]),
    idempotencyKey: "k-1",
    expectedPayload: "A",
    pollIntervalsMs: [0],
    sleep: noopSleep,
  });
  assert.equal(keyedMissingId.status, "uncertain");
  assert.equal(keyedMissingId.reason, "missing_record_identity");

  // Known prior ID in beforeIds stays uncertain
  const priorOnly = await verifySubmittedRecord({
    listRecords: makeRecordLister([[{ id: "old-1", payload: "A" }]]),
    expectedPayload: "A",
    beforeIds: ["old-1"],
    pollIntervalsMs: [0],
    sleep: noopSleep,
  });
  assert.equal(priorOnly.status, "uncertain");

  // Mismatched keyed payload stays uncertain
  const keyedMismatch = await verifySubmittedRecord({
    listRecords: makeRecordLister([
      [{ id: "rec-1", idempotencyKey: "k-1", payload: "B" }],
    ]),
    idempotencyKey: "k-1",
    expectedPayload: "A",
    pollIntervalsMs: [0],
    sleep: noopSleep,
  });
  assert.equal(keyedMismatch.status, "uncertain");
  assert.equal(keyedMismatch.reason, "record_mismatch");

  // Positive control 1: explicit baseline + fresh non-empty ID + matching payload
  const verifiedBaseline = await verifySubmittedRecord({
    listRecords: makeRecordLister([
      [
        { id: "old-1", payload: "A" },
        { id: "new-2", payload: "A" },
      ],
    ]),
    expectedPayload: "A",
    beforeIds: ["old-1"],
    pollIntervalsMs: [0],
    sleep: noopSleep,
  });
  assert.equal(verifiedBaseline.status, "verified");
  assert.equal(verifiedBaseline.recordId, "new-2");

  // Positive control 2: valid idempotencyKey + non-empty ID + matching payload
  const verifiedKeyed = await verifySubmittedRecord({
    listRecords: makeRecordLister([
      [{ id: "rec-1", idempotencyKey: "k-1", payload: "A" }],
    ]),
    idempotencyKey: "k-1",
    expectedPayload: "A",
    pollIntervalsMs: [0],
    sleep: noopSleep,
  });
  assert.equal(verifiedKeyed.status, "verified");
  assert.equal(verifiedKeyed.recordId, "rec-1");
});

test("regression (TB-15): pending/in-flight drafts and records wait until settled to catch delayed duplicates", async () => {
  // Record-level inFlight hides delayed duplicate unless verifier keeps polling
  const dupRecordFlag = await verifySubmittedRecord({
    listRecords: makeRecordLister([
      [{ id: "r1", payload: "A", inFlight: true }],
      [
        { id: "r1", payload: "A", inFlight: false },
        { id: "r2", payload: "A", inFlight: false },
      ],
    ]),
    expectedPayload: "A",
    beforeIds: [],
    pollIntervalsMs: [0],
    sleep: noopSleep,
  });
  assert.equal(dupRecordFlag.status, "duplicate");
  assert.deepEqual(dupRecordFlag.recordIds, ["r1", "r2"]);
  assert.equal(dupRecordFlag.attempts, 2);
  assert.equal(dupRecordFlag.autoRetry, false);

  // List-level inFlight hides delayed duplicate unless verifier keeps polling
  const dupListFlag = await verifySubmittedRecord({
    listRecords: makeRecordLister([
      { records: [{ id: "r1", payload: "A" }], inFlight: true },
      {
        records: [
          { id: "r1", payload: "A" },
          { id: "r2", payload: "A" },
        ],
        inFlight: false,
      },
    ]),
    expectedPayload: "A",
    beforeIds: [],
    pollIntervalsMs: [0],
    sleep: noopSleep,
  });
  assert.equal(dupListFlag.status, "duplicate");
  assert.deepEqual(dupListFlag.recordIds, ["r1", "r2"]);
  assert.equal(dupListFlag.attempts, 2);

  // Persistent inFlight record stays uncertain
  const stuckInFlight = await verifySubmittedRecord({
    listRecords: makeRecordLister([
      [{ id: "r1", payload: "A", inFlight: true }],
      [{ id: "r1", payload: "A", inFlight: true }],
    ]),
    expectedPayload: "A",
    beforeIds: [],
    pollIntervalsMs: [0],
    sleep: noopSleep,
  });
  assert.equal(stuckInFlight.status, "uncertain");
  assert.equal(stuckInFlight.reason, "write_still_in_flight");

  // Positive control: inFlight -> settled single record verifies on attempt 2
  const settledRecord = await verifySubmittedRecord({
    listRecords: makeRecordLister([
      [{ id: "r1", payload: "A", inFlight: true }],
      [{ id: "r1", payload: "A", inFlight: false }],
    ]),
    expectedPayload: "A",
    beforeIds: [],
    pollIntervalsMs: [0],
    sleep: noopSleep,
  });
  assert.equal(settledRecord.status, "verified");
  assert.equal(settledRecord.attempts, 2);
  assert.equal(settledRecord.delayed, true);
  assert.equal(settledRecord.recordId, "r1");

  // Pending matching draft stays uncertain when never settled
  const stuckDraft = await verifySavedDraft({
    readDraft: makeDraftReader([
      { draftId: "d1", revision: 2, content: "ok", pending: true },
      { draftId: "d1", revision: 2, content: "ok", inFlight: true },
    ]),
    expectedContent: "ok",
    draftId: "d1",
    expectedRevision: 2,
    pollIntervalsMs: [0],
    sleep: noopSleep,
  });
  assert.equal(stuckDraft.status, "uncertain");
  assert.equal(stuckDraft.reason, "save_still_pending");

  // Positive control: pending matching draft -> settled matching draft verifies
  const settledDraft = await verifySavedDraft({
    readDraft: makeDraftReader([
      { draftId: "d1", revision: 2, content: "ok", pending: true },
      {
        draftId: "d1",
        revision: 2,
        content: "ok",
        pending: false,
        inFlight: false,
      },
    ]),
    expectedContent: "ok",
    draftId: "d1",
    expectedRevision: 2,
    pollIntervalsMs: [0],
    sleep: noopSleep,
  });
  assert.equal(settledDraft.status, "verified");
  assert.equal(settledDraft.attempts, 2);
  assert.equal(settledDraft.delayed, true);
});

test("regression (TB-15): abort inside async callbacks overrides matching data and preserves evidence", async () => {
  // 1. readDraft aborts and returns matching settled draft
  const draftAbort = new AbortController();
  const draftOutcome = await verifySavedDraft({
    readDraft: async () => {
      draftAbort.abort();
      return {
        draftId: "d1",
        revision: 2,
        content: "saved text",
        pending: false,
        inFlight: false,
      };
    },
    expectedContent: "saved text",
    draftId: "d1",
    expectedRevision: 2,
    pollIntervalsMs: [0],
    sleep: noopSleep,
    signal: draftAbort.signal,
  });
  assert.equal(draftOutcome.status, "uncertain");
  assert.equal(draftOutcome.reason, "cancelled");
  assert.equal(draftOutcome.autoRetry, false);
  assert.equal(
    draftOutcome.evidence.observedSha256,
    fingerprint("saved text").sha256,
  );

  // 2. listRecords aborts and returns matching settled record
  const submitAbort = new AbortController();
  const submitOutcome = await verifySubmittedRecord({
    listRecords: async () => {
      submitAbort.abort();
      return [{ id: "rec-1", idempotencyKey: "k-1", payload: "A" }];
    },
    idempotencyKey: "k-1",
    expectedPayload: "A",
    pollIntervalsMs: [0],
    sleep: noopSleep,
    signal: submitAbort.signal,
  });
  assert.equal(submitOutcome.status, "uncertain");
  assert.equal(submitOutcome.reason, "cancelled");
  assert.equal(submitOutcome.autoRetry, false);
  assert.equal(submitOutcome.evidence.recordsObserved, 1);

  // 3. statFile aborts and returns valid stat
  const statAbort = new AbortController();
  const statOutcome = await verifyExportedFile({
    filePath: "/virtual/stat-abort.csv",
    expectedContent: "ok",
    pollIntervalsMs: [0],
    sleep: noopSleep,
    signal: statAbort.signal,
    statFile: async () => {
      statAbort.abort();
      return { size: 2, isFile: () => true };
    },
    readFile: async () => Buffer.from("ok", "utf8"),
  });
  assert.equal(statOutcome.status, "uncertain");
  assert.equal(statOutcome.reason, "cancelled");
  assert.equal(statOutcome.autoRetry, false);

  // 4. readFile aborts and returns matching buffer
  const readAbort = new AbortController();
  const readOutcome = await verifyExportedFile({
    filePath: "/virtual/read-abort.csv",
    expectedContent: "ok",
    pollIntervalsMs: [0],
    sleep: noopSleep,
    signal: readAbort.signal,
    statFile: async () => ({ size: 2, isFile: () => true }),
    readFile: async () => {
      readAbort.abort();
      return Buffer.from("ok", "utf8");
    },
  });
  assert.equal(readOutcome.status, "uncertain");
  assert.equal(readOutcome.reason, "cancelled");
  assert.equal(readOutcome.autoRetry, false);
  assert.equal(readOutcome.evidence.sha256, fingerprint("ok").sha256);
  assert.equal(readOutcome.evidence.bytes, 2);

  // 5. validateFormat aborts and returns true
  const fmtAbort = new AbortController();
  const fmtOutcome = await verifyExportedFile({
    filePath: "/virtual/fmt-abort.csv",
    expectedContent: "ok",
    pollIntervalsMs: [0],
    sleep: noopSleep,
    signal: fmtAbort.signal,
    statFile: async () => ({ size: 2, isFile: () => true }),
    readFile: async () => Buffer.from("ok", "utf8"),
    validateFormat: async () => {
      fmtAbort.abort();
      return true;
    },
  });
  assert.equal(fmtOutcome.status, "uncertain");
  assert.equal(fmtOutcome.reason, "cancelled");
  assert.equal(fmtOutcome.autoRetry, false);
  assert.equal(fmtOutcome.evidence.sha256, fingerprint("ok").sha256);
  assert.equal(fmtOutcome.evidence.bytes, 2);

  // 6. validateFormat throws AbortError
  const fmtThrowOutcome = await verifyExportedFile({
    filePath: "/virtual/fmt-throw.csv",
    expectedContent: "ok",
    pollIntervalsMs: [0],
    sleep: noopSleep,
    statFile: async () => ({ size: 2, isFile: () => true }),
    readFile: async () => Buffer.from("ok", "utf8"),
    validateFormat: async () => {
      const err = new Error("aborted");
      err.name = "AbortError";
      throw err;
    },
  });
  assert.equal(fmtThrowOutcome.status, "uncertain");
  assert.equal(fmtThrowOutcome.reason, "cancelled");
  assert.equal(fmtThrowOutcome.autoRetry, false);

  // 7. executeVerifiedWrite wrapping cancelled verification never retries write
  let writes = 0;
  const wrappedAbort = new AbortController();
  const wrapped = await executeVerifiedWrite({
    write: async () => {
      writes += 1;
      return { ok: true };
    },
    verify: async () =>
      verifySavedDraft({
        readDraft: async () => {
          wrappedAbort.abort();
          return { content: "ok" };
        },
        expectedContent: "ok",
        pollIntervalsMs: [0],
        sleep: noopSleep,
        signal: wrappedAbort.signal,
      }),
  });
  assert.equal(writes, 1);
  assert.equal(wrapped.writesAttempted, 1);
  assert.equal(wrapped.autoRetried, false);
  assert.equal(wrapped.outcome.status, "uncertain");
  assert.equal(wrapped.outcome.reason, "cancelled");
});
