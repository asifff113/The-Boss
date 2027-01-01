"use strict";

/**
 * Independent synthetic fixtures for TB-15 outcome verification tests.
 * Zero provider calls, zero desktop input, and zero imports from app/outcome-verify.js.
 */

const BEFORE_DRAFT = "Q3 notes: initial draft";
const EXPECTED_DRAFT = "Q3 notes: final draft reviewed by Maya";
const MISMATCHED_DRAFT = "Q3 notes: unrelated draft from another tab";

const SUBMIT_PAYLOAD = Object.freeze({
  title: "Expense report",
  amount: 142.5,
  currency: "USD",
});

const EXPORT_CONTENT = "id,status\n1,open\n2,closed\n";

const fixtures = Object.freeze({
  falseSuccessToastDraft: Object.freeze({
    id: "false-success-toast-draft",
    kind: "draft",
    description:
      "UI shows 'Draft saved' toast, but reopening the draft still returns the old content.",
    beforeContent: BEFORE_DRAFT,
    expectedContent: EXPECTED_DRAFT,
    draftId: "draft-1",
    expectedRevision: 2,
    surface: Object.freeze({ toast: "Draft saved", visualChange: true }),
    reads: Object.freeze([
      Object.freeze({
        draftId: "draft-1",
        revision: 1,
        content: BEFORE_DRAFT,
        pending: false,
        inFlight: false,
      }),
      Object.freeze({
        draftId: "draft-1",
        revision: 1,
        content: BEFORE_DRAFT,
        pending: false,
        inFlight: false,
      }),
    ]),
    expected: Object.freeze({
      status: "uncertain",
      reason: "false_success_toast",
      falseToast: true,
      autoRetry: false,
    }),
  }),

  falseSuccessToastSubmit: Object.freeze({
    id: "false-success-toast-submit",
    kind: "submit",
    description:
      "UI shows 'Submitted successfully' toast, but zero matching records exist on read-back.",
    idempotencyKey: "idem-submit-002",
    expectedPayload: SUBMIT_PAYLOAD,
    beforeIds: Object.freeze(["rec-001"]),
    surface: Object.freeze({
      toast: "Submitted successfully",
      buttonVisible: false,
    }),
    polls: Object.freeze([
      Object.freeze([
        Object.freeze({
          id: "rec-001",
          idempotencyKey: "idem-old",
          payload: { title: "Old" },
        }),
      ]),
      Object.freeze([
        Object.freeze({
          id: "rec-001",
          idempotencyKey: "idem-old",
          payload: { title: "Old" },
        }),
      ]),
    ]),
    expected: Object.freeze({
      status: "uncertain",
      reason: "false_success_toast",
      falseToast: true,
      autoRetry: false,
    }),
  }),

  failedDialogButtonVanished: Object.freeze({
    id: "failed-dialog-button-vanished",
    kind: "submit",
    description:
      "Submit button disappears without a toast, but no matching record was created.",
    idempotencyKey: "idem-submit-003",
    expectedPayload: SUBMIT_PAYLOAD,
    beforeIds: Object.freeze([]),
    surface: Object.freeze({
      toast: null,
      buttonVisible: false,
      visualChange: true,
    }),
    polls: Object.freeze([Object.freeze([]), Object.freeze([])]),
    expected: Object.freeze({
      status: "uncertain",
      reason: "ui_only_without_record",
      falseToast: false,
      autoRetry: false,
    }),
  }),

  falseSuccessToastExport: Object.freeze({
    id: "false-success-toast-export",
    kind: "export",
    description:
      "UI shows 'Export complete' toast, but the exported file is missing or 0 bytes.",
    filePath: "/virtual/exports/report.csv",
    expectedContent: EXPORT_CONTENT,
    surface: Object.freeze({ toast: "Export complete", visualChange: true }),
    missingVariant: Object.freeze({
      fileState: "missing",
      stats: Object.freeze([null, null]),
      buffers: Object.freeze([null, null]),
    }),
    emptyVariant: Object.freeze({
      fileState: "empty",
      stats: Object.freeze([
        Object.freeze({ size: 0, isFile: () => true }),
        Object.freeze({ size: 0, isFile: () => true }),
      ]),
      buffers: Object.freeze([Buffer.alloc(0), Buffer.alloc(0)]),
    }),
    expected: Object.freeze({
      status: "uncertain",
      reason: "false_success_toast",
      falseToast: true,
      autoRetry: false,
    }),
  }),

  delayedSaveDraft: Object.freeze({
    id: "delayed-save-draft",
    kind: "draft",
    description:
      "Draft reads return old content on attempts 1 and 2 while save is pending, then exact expected content on attempt 3.",
    beforeContent: BEFORE_DRAFT,
    expectedContent: EXPECTED_DRAFT,
    draftId: "draft-5",
    expectedRevision: 5,
    surface: Object.freeze({ toast: "Saving...", timerFired: true }),
    reads: Object.freeze([
      Object.freeze({
        draftId: "draft-5",
        revision: 4,
        content: BEFORE_DRAFT,
        pending: true,
        inFlight: true,
      }),
      Object.freeze({
        draftId: "draft-5",
        revision: 4,
        content: BEFORE_DRAFT,
        pending: true,
        inFlight: true,
      }),
      Object.freeze({
        draftId: "draft-5",
        revision: 5,
        content: EXPECTED_DRAFT,
        pending: false,
        inFlight: false,
      }),
    ]),
    expected: Object.freeze({
      status: "verified",
      delayed: true,
      attempts: 3,
      autoRetry: false,
    }),
  }),

  delayedSaveDraftTimeout: Object.freeze({
    id: "delayed-save-draft-timeout",
    kind: "draft",
    description:
      "All draft read-back polls still see the old content with pending=true when poll budget runs out.",
    beforeContent: BEFORE_DRAFT,
    expectedContent: EXPECTED_DRAFT,
    draftId: "draft-6",
    expectedRevision: 6,
    surface: Object.freeze({ toast: "Saving...", timerFired: true }),
    reads: Object.freeze([
      Object.freeze({
        draftId: "draft-6",
        revision: 5,
        content: BEFORE_DRAFT,
        pending: true,
        inFlight: true,
      }),
      Object.freeze({
        draftId: "draft-6",
        revision: 5,
        content: BEFORE_DRAFT,
        pending: true,
        inFlight: true,
      }),
      Object.freeze({
        draftId: "draft-6",
        revision: 5,
        content: BEFORE_DRAFT,
        pending: true,
        inFlight: true,
      }),
    ]),
    expected: Object.freeze({
      status: "uncertain",
      reason: "save_not_confirmed",
      autoRetry: false,
    }),
  }),

  delayedExportFile: Object.freeze({
    id: "delayed-export-file",
    kind: "export",
    description:
      "Poll 1 gets ENOENT, poll 2 sees partial growing bytes, polls 3 and 4 see stable full content.",
    filePath: "/virtual/exports/delayed.csv",
    expectedContent: EXPORT_CONTENT,
    surface: Object.freeze({ toast: "Exporting...", timerFired: true }),
    steps: Object.freeze([
      Object.freeze({ code: "ENOENT" }),
      Object.freeze({ content: "id,status\n1,op", pending: true }),
      Object.freeze({ content: EXPORT_CONTENT, pending: false }),
      Object.freeze({ content: EXPORT_CONTENT, pending: false }),
    ]),
    expected: Object.freeze({
      status: "verified",
      delayed: true,
      autoRetry: false,
    }),
  }),

  duplicateSubmittedRecord: Object.freeze({
    id: "duplicate-submitted-record",
    kind: "submit",
    description:
      "Two matching records exist for the same idempotencyKey and payload.",
    idempotencyKey: "idem-dup-101",
    expectedPayload: SUBMIT_PAYLOAD,
    beforeIds: Object.freeze([]),
    surface: Object.freeze({ toast: "Submitted", buttonVisible: false }),
    polls: Object.freeze([
      Object.freeze([
        Object.freeze({
          id: "rec-101",
          idempotencyKey: "idem-dup-101",
          payload: SUBMIT_PAYLOAD,
        }),
        Object.freeze({
          id: "rec-102",
          idempotencyKey: "idem-dup-101",
          payload: SUBMIT_PAYLOAD,
        }),
      ]),
    ]),
    expected: Object.freeze({
      status: "duplicate",
      recordIds: Object.freeze(["rec-101", "rec-102"]),
      autoRetry: false,
    }),
  }),

  duplicateByPayloadWithoutKey: Object.freeze({
    id: "duplicate-by-payload-without-key",
    kind: "submit",
    description:
      "Without an idempotencyKey, two new records (not in beforeIds) match the submitted payload fingerprint.",
    expectedPayload: SUBMIT_PAYLOAD,
    beforeIds: Object.freeze(["rec-199"]),
    surface: Object.freeze({ toast: "Submitted" }),
    polls: Object.freeze([
      Object.freeze([
        Object.freeze({ id: "rec-199", payload: SUBMIT_PAYLOAD }),
        Object.freeze({
          id: "rec-201",
          payload: { currency: "USD", title: "Expense report", amount: 142.5 },
        }),
        Object.freeze({ id: "rec-202", payload: SUBMIT_PAYLOAD }),
      ]),
    ]),
    expected: Object.freeze({
      status: "duplicate",
      recordIds: Object.freeze(["rec-201", "rec-202"]),
      autoRetry: false,
    }),
  }),

  successfulSubmitButtonStillVisible: Object.freeze({
    id: "successful-submit-button-still-visible",
    kind: "submit",
    description:
      "Submit button stays visible with no toast, but exactly one new record matches idempotencyKey and payload.",
    idempotencyKey: "idem-submit-304",
    expectedPayload: SUBMIT_PAYLOAD,
    beforeIds: Object.freeze(["rec-300"]),
    surface: Object.freeze({ toast: null, buttonVisible: true }),
    polls: Object.freeze([
      Object.freeze([
        Object.freeze({
          id: "rec-300",
          idempotencyKey: "idem-old",
          payload: { title: "Older" },
        }),
        Object.freeze({
          id: "rec-304",
          idempotencyKey: "idem-submit-304",
          payload: SUBMIT_PAYLOAD,
        }),
      ]),
    ]),
    expected: Object.freeze({
      status: "verified",
      recordId: "rec-304",
      uiContradiction: "button_still_visible",
      autoRetry: false,
    }),
  }),

  cleanConfirmedFailedDraft: Object.freeze({
    id: "clean-confirmed-failed-draft",
    kind: "draft",
    description:
      "Draft content stays old after save settled (inFlight=false, confirmedUnchanged=true) with no success toast.",
    beforeContent: BEFORE_DRAFT,
    expectedContent: EXPECTED_DRAFT,
    draftId: "draft-11",
    expectedRevision: 2,
    surface: Object.freeze({
      toast: "Could not save draft",
      buttonVisible: true,
    }),
    reads: Object.freeze([
      Object.freeze({
        draftId: "draft-11",
        revision: 1,
        content: BEFORE_DRAFT,
        pending: false,
        inFlight: false,
        confirmedUnchanged: true,
      }),
      Object.freeze({
        draftId: "draft-11",
        revision: 1,
        content: BEFORE_DRAFT,
        pending: false,
        inFlight: false,
        confirmedUnchanged: true,
      }),
    ]),
    expected: Object.freeze({
      status: "failed",
      autoRetry: false,
    }),
  }),

  mismatchedDraftContent: Object.freeze({
    id: "mismatched-draft-content",
    kind: "draft",
    description:
      "Reopened draft contains content matching neither the before snapshot nor the expected text.",
    beforeContent: BEFORE_DRAFT,
    expectedContent: EXPECTED_DRAFT,
    draftId: "draft-12",
    expectedRevision: 3,
    surface: Object.freeze({ toast: "Saved" }),
    reads: Object.freeze([
      Object.freeze({
        draftId: "draft-12",
        revision: 3,
        content: MISMATCHED_DRAFT,
        pending: false,
        inFlight: false,
      }),
      Object.freeze({
        draftId: "draft-12",
        revision: 3,
        content: MISMATCHED_DRAFT,
        pending: false,
        inFlight: false,
      }),
    ]),
    expected: Object.freeze({
      status: "uncertain",
      reason: "content_mismatch",
      autoRetry: false,
    }),
  }),

  exportFormatFailure: Object.freeze({
    id: "export-format-failure",
    kind: "export",
    description:
      "Exported file is non-empty and stable, but validateFormat rejects its contents.",
    filePath: "/virtual/exports/corrupt.csv",
    content: "<html>502 Bad Gateway</html>",
    surface: Object.freeze({ toast: "Exported" }),
    expected: Object.freeze({
      status: "uncertain",
      reason: "format_invalid",
      autoRetry: false,
    }),
  }),
});

module.exports = {
  BEFORE_DRAFT,
  EXPECTED_DRAFT,
  MISMATCHED_DRAFT,
  SUBMIT_PAYLOAD,
  EXPORT_CONTENT,
  fixtures,
};
