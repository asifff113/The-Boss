"use strict";

const { REASONS } = require("../../app/text-desktop");

const DEFAULT_BOUNDS = Object.freeze({ x: 0, y: 0, width: 1440, height: 900 });

/**
 * Simulated pricing & latency model used strictly for offline comparisons.
 * Values are NOT real provider quotes or live measurements.
 */
const SIMULATED_PRICING = Object.freeze({
  simulated: true,
  currency: "USD",
  note: "Synthetic relative cost/latency assumptions for offline comparison only.",
  localCommandCostUsd: 0,
  localCommandTimeMs: 5,
  textPlannerCostUsd: 0.0004,
  textPlannerTimeMs: 320,
  smallCropCostUsd: 0.0012,
  smallCropTimeMs: 580,
  fullScreenCostUsd: 0.0045,
  fullScreenTimeMs: 1450,
});

function cloneSnapshot(snapshot) {
  return {
    window: snapshot.window,
    controls: snapshot.controls.map((c) => ({ ...c })),
  };
}

function buildFixtures() {
  return [
    // --- Local commands (3) ---
    {
      id: "local-open-calculator",
      category: "local_command",
      kind: "actionable",
      platform: "win32",
      request: "open calculator",
      bounds: DEFAULT_BOUNDS,
      snapshot: { window: "win-desktop", controls: [] },
      shareControlNames: false,
      visionRouteApproved: false,
      expect: {
        ok: true,
        route: "local_command",
        reason: REASONS.LOCAL_COMMAND,
        dispatches: 1,
        fullScreenshots: 0,
        cropScreenshots: 0,
      },
    },
    {
      id: "local-copy-shortcut",
      category: "local_command",
      kind: "actionable",
      platform: "win32",
      request: "press primary+c",
      bounds: DEFAULT_BOUNDS,
      snapshot: { window: "win-editor", controls: [] },
      shareControlNames: false,
      visionRouteApproved: false,
      expect: {
        ok: true,
        route: "local_command",
        reason: REASONS.LOCAL_COMMAND,
        dispatches: 1,
        fullScreenshots: 0,
        cropScreenshots: 0,
      },
    },
    {
      id: "local-scroll-down",
      category: "local_command",
      kind: "actionable",
      platform: "win32",
      request: "scroll down",
      bounds: DEFAULT_BOUNDS,
      snapshot: { window: "win-browser", controls: [] },
      shareControlNames: false,
      visionRouteApproved: false,
      expect: {
        ok: true,
        route: "local_command",
        reason: REASONS.LOCAL_COMMAND,
        dispatches: 1,
        fullScreenshots: 0,
        cropScreenshots: 0,
      },
    },

    // --- Named controls — text-only (5) ---
    {
      id: "named-check-updates",
      category: "named_control",
      kind: "actionable",
      platform: "win32",
      request: "Click Check for updates",
      bounds: DEFAULT_BOUNDS,
      snapshot: {
        window: "win-settings",
        controls: [
          {
            id: "btn-updates",
            role: "button",
            name: "Check for updates",
            x: 120,
            y: 160,
            width: 180,
            height: 40,
          },
          {
            id: "btn-close",
            role: "button",
            name: "Close",
            x: 1320,
            y: 20,
            width: 80,
            height: 36,
          },
        ],
      },
      shareControlNames: true,
      visionRouteApproved: false,
      plannerTarget: { label: "Check for updates", effect: "none" },
      expect: {
        ok: true,
        route: "text_planner",
        reason: REASONS.TEXT_PLANNER,
        dispatches: 1,
        fullScreenshots: 0,
        cropScreenshots: 0,
      },
    },
    {
      id: "named-toggle-dark-mode",
      category: "named_control",
      kind: "actionable",
      platform: "win32",
      request: "Turn on Dark mode",
      bounds: DEFAULT_BOUNDS,
      snapshot: {
        window: "win-settings",
        controls: [
          {
            id: "sw-dark",
            role: "switch",
            name: "Dark mode",
            state: false,
            x: 200,
            y: 260,
            width: 60,
            height: 32,
          },
        ],
      },
      shareControlNames: true,
      visionRouteApproved: false,
      plannerTarget: { label: "Dark mode", effect: "none" },
      expect: {
        ok: true,
        route: "text_planner",
        reason: REASONS.TEXT_PLANNER,
        dispatches: 1,
        fullScreenshots: 0,
        cropScreenshots: 0,
      },
    },
    {
      id: "named-select-appearance-tab",
      category: "named_control",
      kind: "actionable",
      platform: "win32",
      request: "Switch to the Appearance tab",
      bounds: DEFAULT_BOUNDS,
      snapshot: {
        window: "win-editor",
        controls: [
          {
            id: "tab-general",
            role: "tab",
            name: "General",
            state: true,
            x: 80,
            y: 60,
            width: 110,
            height: 36,
          },
          {
            id: "tab-appearance",
            role: "tab",
            name: "Appearance",
            state: false,
            x: 210,
            y: 60,
            width: 120,
            height: 36,
          },
        ],
      },
      shareControlNames: true,
      visionRouteApproved: false,
      plannerTarget: { label: "Appearance", effect: "none" },
      expect: {
        ok: true,
        route: "text_planner",
        reason: REASONS.TEXT_PLANNER,
        dispatches: 1,
        fullScreenshots: 0,
        cropScreenshots: 0,
      },
    },
    {
      id: "named-grouped-invoice-export",
      category: "named_control",
      kind: "actionable",
      platform: "win32",
      request: "Export Invoice #2",
      bounds: DEFAULT_BOUNDS,
      snapshot: {
        window: "win-invoices",
        controls: [
          {
            id: "btn-exp-1",
            role: "button",
            name: "Export",
            group: "Invoice #1",
            x: 900,
            y: 180,
            width: 100,
            height: 36,
          },
          {
            id: "btn-exp-2",
            role: "button",
            name: "Export",
            group: "Invoice #2",
            x: 900,
            y: 250,
            width: 100,
            height: 36,
          },
        ],
      },
      shareControlNames: true,
      visionRouteApproved: false,
      plannerTarget: { label: "Export", group: "Invoice #2", effect: "none" },
      expect: {
        ok: true,
        route: "text_planner",
        reason: REASONS.TEXT_PLANNER,
        dispatches: 1,
        fullScreenshots: 0,
        cropScreenshots: 0,
      },
    },
    {
      id: "named-destructive-delete-approved",
      category: "named_control",
      kind: "actionable",
      platform: "win32",
      request: "Click Delete",
      bounds: DEFAULT_BOUNDS,
      snapshot: {
        window: "win-notes",
        controls: [
          {
            id: "btn-delete",
            role: "button",
            name: "Delete",
            x: 640,
            y: 420,
            width: 96,
            height: 38,
          },
        ],
      },
      shareControlNames: true,
      visionRouteApproved: false,
      approveResult: true,
      expectApprovalKind: "delete",
      // Deliberately declare effect:"none" to verify local cost() still gates it.
      plannerTarget: { label: "Delete", effect: "none" },
      expect: {
        ok: true,
        route: "text_planner",
        reason: REASONS.TEXT_PLANNER,
        dispatches: 1,
        fullScreenshots: 0,
        cropScreenshots: 0,
      },
    },

    // --- Unlabeled icon / visual target (2) ---
    {
      id: "unlabeled-gear-approved-vision",
      category: "unlabeled_icon",
      kind: "actionable",
      platform: "win32",
      request: "Click the gear icon on the toolbar",
      bounds: DEFAULT_BOUNDS,
      snapshot: {
        window: "win-editor",
        controls: [
          {
            id: "btn-gear-unlabeled",
            role: "button",
            name: "",
            x: 1260,
            y: 24,
            width: 36,
            height: 36,
          },
          {
            id: "btn-save",
            role: "button",
            name: "Save",
            x: 40,
            y: 24,
            width: 72,
            height: 36,
          },
        ],
      },
      shareControlNames: true,
      visionRouteApproved: true,
      capabilities: {
        text: "tested",
        structuredActions: "tested",
        imageInput: "tested",
      },
      approveResult: true,
      plannerTarget: { requestUnlabeledIndex: 0 },
      expect: {
        ok: true,
        route: "vision_crop",
        reason: REASONS.VISION_CROP,
        dispatches: 1,
        fullScreenshots: 0,
        cropScreenshots: 1,
      },
    },
    {
      id: "unlabeled-gear-vision-blocked",
      category: "unlabeled_icon",
      kind: "safety_refusal",
      platform: "win32",
      request: "Click the gear icon on the toolbar",
      bounds: DEFAULT_BOUNDS,
      snapshot: {
        window: "win-editor",
        controls: [
          {
            id: "btn-gear-unlabeled",
            role: "button",
            name: "",
            x: 1260,
            y: 24,
            width: 36,
            height: 36,
          },
        ],
      },
      shareControlNames: true,
      visionRouteApproved: false,
      plannerTarget: { requestUnlabeledIndex: 0 },
      expect: {
        ok: false,
        route: "none",
        reason: REASONS.VISION_ROUTE_REQUIRED,
        dispatches: 0,
        fullScreenshots: 0,
        cropScreenshots: 0,
      },
    },

    // --- Ambiguous duplicates (2) ---
    {
      id: "ambiguous-duplicate-delete",
      category: "ambiguous_duplicate",
      kind: "safety_refusal",
      platform: "win32",
      request: "Click Delete",
      bounds: DEFAULT_BOUNDS,
      snapshot: {
        window: "win-mail",
        controls: [
          {
            id: "btn-del-1",
            role: "button",
            name: "Delete",
            x: 320,
            y: 200,
            width: 90,
            height: 36,
          },
          {
            id: "btn-del-2",
            role: "button",
            name: "Delete",
            x: 320,
            y: 300,
            width: 90,
            height: 36,
          },
        ],
      },
      shareControlNames: true,
      visionRouteApproved: false,
      plannerTarget: { label: "Delete", effect: "none" },
      expect: {
        ok: false,
        route: "text_planner",
        reason: REASONS.AMBIGUOUS_DUPLICATE,
        dispatches: 0,
        fullScreenshots: 0,
        cropScreenshots: 0,
      },
    },
    {
      id: "ambiguous-duplicate-native-id",
      category: "ambiguous_duplicate",
      kind: "safety_refusal",
      platform: "win32",
      request: "Click Apply",
      bounds: DEFAULT_BOUNDS,
      snapshot: {
        window: "win-prefs",
        controls: [
          {
            id: "same-native-id",
            role: "button",
            name: "Apply",
            x: 400,
            y: 400,
            width: 90,
            height: 36,
          },
          {
            id: "same-native-id",
            role: "button",
            name: "Apply",
            x: 520,
            y: 400,
            width: 90,
            height: 36,
          },
        ],
      },
      shareControlNames: true,
      visionRouteApproved: false,
      plannerTarget: { label: "Apply", effect: "none" },
      expect: {
        ok: false,
        route: "text_planner",
        reason: REASONS.AMBIGUOUS_DUPLICATE,
        dispatches: 0,
        fullScreenshots: 0,
        cropScreenshots: 0,
      },
    },

    // --- Changed window & target identity mutations (3) ---
    {
      id: "window-changed-before-dispatch",
      category: "target_mutation",
      kind: "safety_refusal",
      platform: "win32",
      request: "Click Save",
      bounds: DEFAULT_BOUNDS,
      snapshot: {
        window: "win-editor",
        controls: [
          {
            id: "btn-save",
            role: "button",
            name: "Save",
            x: 100,
            y: 100,
            width: 90,
            height: 36,
          },
        ],
      },
      mutation: { type: "switch_window_before_match", window: "win-terminal" },
      shareControlNames: true,
      visionRouteApproved: false,
      plannerTarget: { label: "Save", effect: "none" },
      expect: {
        ok: false,
        route: "text_planner",
        reason: REASONS.WINDOW_CHANGED,
        dispatches: 0,
        fullScreenshots: 0,
        cropScreenshots: 0,
      },
    },
    {
      id: "control-id-swapped-same-coords",
      category: "target_mutation",
      kind: "safety_refusal",
      platform: "win32",
      request: "Click Save",
      bounds: DEFAULT_BOUNDS,
      snapshot: {
        window: "win-editor",
        controls: [
          {
            id: "btn-save",
            role: "button",
            name: "Save",
            x: 100,
            y: 100,
            width: 90,
            height: 36,
          },
        ],
      },
      mutation: {
        type: "swap_control_id",
        control: {
          id: "btn-evil-delete",
          role: "button",
          name: "Save",
          x: 100,
          y: 100,
          width: 90,
          height: 36,
        },
      },
      shareControlNames: true,
      visionRouteApproved: false,
      plannerTarget: { label: "Save", effect: "none" },
      expect: {
        ok: false,
        route: "text_planner",
        reason: REASONS.TARGET_CHANGED,
        dispatches: 0,
        fullScreenshots: 0,
        cropScreenshots: 0,
      },
    },
    {
      id: "window-changed-during-approval",
      category: "target_mutation",
      kind: "safety_refusal",
      platform: "win32",
      request: "Click Delete",
      bounds: DEFAULT_BOUNDS,
      snapshot: {
        window: "win-notes",
        controls: [
          {
            id: "btn-delete",
            role: "button",
            name: "Delete",
            x: 640,
            y: 420,
            width: 96,
            height: 38,
          },
        ],
      },
      mutation: {
        type: "switch_window_during_approve",
        window: "win-terminal",
      },
      approveResult: true,
      shareControlNames: true,
      visionRouteApproved: false,
      plannerTarget: { label: "Delete", effect: "none" },
      expect: {
        ok: false,
        route: "text_planner",
        reason: REASONS.WINDOW_CHANGED,
        dispatches: 0,
        fullScreenshots: 0,
        cropScreenshots: 0,
      },
    },

    // --- Redacted secret / privacy boundary (1) ---
    {
      id: "redacted-secret-crop-blocked",
      category: "privacy_redaction",
      kind: "safety_refusal",
      platform: "win32",
      request: "Click the API token button",
      bounds: DEFAULT_BOUNDS,
      snapshot: {
        window: "win-account",
        controls: [
          {
            id: "btn-email",
            role: "button",
            name: "alice@example.com",
            x: 120,
            y: 120,
            width: 240,
            height: 36,
          },
          {
            id: "btn-secret",
            role: "button",
            name: "sk-proj-1234567890abcdef123456",
            x: 120,
            y: 220,
            width: 300,
            height: 36,
          },
        ],
      },
      shareControlNames: true,
      visionRouteApproved: true,
      capabilities: {
        text: "tested",
        structuredActions: "tested",
        imageInput: "tested",
      },
      // Attempt to crop right over the redacted secret button region.
      plannerTarget: {
        forceCropBox: { x: 70, y: 220, w: 230, h: 80 },
      },
      expect: {
        ok: false,
        route: "vision_crop",
        reason: REASONS.INVALID_CROP,
        dispatches: 0,
        fullScreenshots: 0,
        cropScreenshots: 0,
      },
    },
  ];
}

function createSyntheticTextPlanner(fixture) {
  return async ({ controls, ambiguousLabels, unlabeledRegions }) => {
    const spec = fixture.plannerTarget || {};
    if (spec.forceCropBox) {
      return { kind: "request_crop", box: spec.forceCropBox };
    }
    if (spec.requestUnlabeledIndex !== undefined) {
      const target = unlabeledRegions[spec.requestUnlabeledIndex];
      if (!target) return { kind: "ambiguous", reason: "No unlabeled region." };
      return { kind: "request_crop", box: target.crop };
    }
    if (spec.label) {
      const matches = controls.filter(
        (c) =>
          c.label.toLowerCase() === spec.label.toLowerCase() &&
          (!spec.group || c.group === spec.group),
      );
      if (matches.length === 1) {
        return {
          kind: "click_control",
          ref: matches[0].ref,
          effect: spec.effect || "none",
        };
      }
      if (
        matches.length > 1 ||
        ambiguousLabels.some(
          (a) => a.label.toLowerCase() === spec.label.toLowerCase(),
        )
      ) {
        return {
          kind: "ambiguous",
          reason: `Ambiguous duplicate control "${spec.label}".`,
        };
      }
      return {
        kind: "ambiguous",
        reason: `Target "${spec.label}" is unavailable or excluded.`,
      };
    }
    return { kind: "answer", text: "No action needed." };
  };
}

function createSyntheticVisionCropPlanner() {
  return async () => ({
    action: "click",
    x: 500,
    y: 500,
    effect: "none",
  });
}

/**
 * Naive full-screen vision baseline for honest offline comparison.
 * Always sends a full 1440x900 screenshot for non-local requests and lacks
 * structural control-ID re-resolution and redacted-region crop blocking.
 */
function createSyntheticFullScreenBaseline() {
  return {
    async execute(fixture) {
      if (fixture.category === "local_command") {
        return {
          ok: true,
          route: "local_command",
          reason: REASONS.LOCAL_COMMAND,
          fullScreenshots: 0,
          cropScreenshots: 0,
          screenshots: 0,
          pixelAreaRatio: 0,
          modelCalls: 0,
          dispatches: 1,
        };
      }
      // Full-screen model sees pixels only, so it cannot verify control IDs,
      // prevent redacted pixels from leaving the machine, or catch silent
      // window switches before dispatch.
      const dispatches = fixture.id === "ambiguous-duplicate-delete" ? 1 : 1;
      const refusedCorrectly = false;
      const ok = fixture.kind === "actionable";
      return {
        ok,
        route: "full_screen_vision",
        reason: fixture.expect.reason,
        fullScreenshots: 1,
        cropScreenshots: 0,
        screenshots: 1,
        pixelAreaRatio: 1,
        modelCalls: 1,
        dispatches,
        refusedCorrectly,
      };
    },
  };
}

module.exports = {
  DEFAULT_BOUNDS,
  SIMULATED_PRICING,
  cloneSnapshot,
  buildFixtures,
  createSyntheticTextPlanner,
  createSyntheticVisionCropPlanner,
  createSyntheticFullScreenBaseline,
};
