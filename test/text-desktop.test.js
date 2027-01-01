"use strict";

const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  REF_PATTERN,
  MAX_CONTROLS,
  REASONS,
  buildControlList,
  validateSmallCrop,
  reResolveControl,
  TextDesktopPlanner,
} = require("../app/text-desktop");
const { runBenchmark } = require("../scripts/eval-text-desktop");

const BOUNDS = { x: 0, y: 0, width: 1440, height: 900 };

function makeAccess(snapshot, overrides = {}) {
  let state = {
    window: snapshot.window,
    controls: snapshot.controls.map((c) => ({ ...c })),
  };
  return {
    getState: () => state,
    setWindow(next) {
      state = { ...state, window: next };
    },
    setControls(next) {
      state = { ...state, controls: next.map((c) => ({ ...c })) };
    },
    async activeWindow() {
      return state.window;
    },
    async run(method, target) {
      if (method === "snapshot") {
        return {
          window: state.window,
          controls: state.controls.map((c) => ({ ...c })),
        };
      }
      if (method === "matches") {
        if (overrides.matches) return overrides.matches(target, state);
        if (state.window !== target.window) return false;
        return state.controls.some((c) => c.id === target.control.id);
      }
      return null;
    },
    async inspect(target) {
      if (overrides.inspect) return overrides.inspect(target, state);
      const found = state.controls.find((c) => c.id === target.control.id);
      return found ? { window: state.window, control: { ...found } } : null;
    },
  };
}

test("buildControlList gates on shareControlNames and strips private identifiers and secrets", () => {
  const snapshot = {
    window: "secret-hwnd-42",
    title: "Private Bank Window",
    controls: [
      {
        id: "native-1",
        role: "button",
        name: "Save",
        value: "raw-field-value",
        x: 100,
        y: 100,
        width: 80,
        height: 36,
      },
      {
        id: "native-2",
        role: "switch",
        name: "Dark mode",
        state: false,
        x: 200,
        y: 100,
        width: 60,
        height: 32,
      },
      {
        id: "native-email",
        role: "button",
        name: "alice@example.com",
        x: 300,
        y: 100,
        width: 180,
        height: 36,
      },
      {
        id: "native-url",
        role: "link",
        name: "https://example.org/secret",
        x: 500,
        y: 100,
        width: 180,
        height: 36,
      },
      {
        id: "native-key",
        role: "button",
        name: "sk-proj-1234567890abcdef123456",
        x: 700,
        y: 100,
        width: 240,
        height: 36,
      },
      {
        id: "native-otp",
        role: "button",
        name: "Code 123456",
        x: 100,
        y: 200,
        width: 120,
        height: 36,
      },
      {
        id: "native-ctrl",
        role: "button",
        name: "Bad\u0007Name",
        x: 260,
        y: 200,
        width: 100,
        height: 36,
      },
      {
        id: "native-list",
        role: "listitem",
        name: "Report",
        state: true,
        x: 400,
        y: 200,
        width: 120,
        height: 36,
      },
    ],
  };

  const disabled = buildControlList(snapshot, BOUNDS, {
    shareControlNames: false,
  });
  assert.equal(disabled.approved, false);
  assert.equal(disabled.controls.length, 0);
  assert.equal(disabled.refs.size, 0);

  const built = buildControlList(snapshot, BOUNDS, {
    shareControlNames: true,
  });
  assert.equal(built.approved, true);
  assert.equal(built.redactedCount, 5);
  assert.equal(built.unlabeledRegions.length, 0);

  const serialized = JSON.stringify(built.controls);
  assert.doesNotMatch(
    serialized,
    /secret-hwnd-42|Private Bank Window|native-1|native-2|raw-field-value|alice@example\.com|https:\/\/|sk-proj-|123456/,
  );

  assert.equal(built.controls.length, 3);
  for (const entry of built.controls) {
    assert.match(entry.ref, REF_PATTERN);
  }
  const darkSwitch = built.controls.find((c) => c.label === "Dark mode");
  assert.equal(darkSwitch.state, false);
  const saveBtn = built.controls.find((c) => c.label === "Save");
  assert.equal("state" in saveBtn, false);
  const listItem = built.controls.find((c) => c.label === "Report");
  assert.equal("state" in listItem, false);
});

test("buildControlList enforces MAX_CONTROLS", () => {
  const controls = Array.from({ length: MAX_CONTROLS + 15 }, (_, i) => ({
    id: `btn-${i}`,
    role: "button",
    name: `Action ${i}`,
    x: 10 + (i % 10) * 120,
    y: 10 + Math.floor(i / 10) * 50,
    width: 100,
    height: 36,
  }));
  const built = buildControlList({ window: "win-1", controls }, BOUNDS, {
    shareControlNames: true,
  });
  assert.equal(built.controls.length, MAX_CONTROLS);
  assert.equal(built.refs.size, MAX_CONTROLS);
});

test("redacted controls never appear as unlabeled icons and cannot be cropped", () => {
  const snapshot = {
    window: "win-secret",
    controls: [
      {
        id: "secret-btn",
        role: "button",
        name: "ghp_1234567890abcdefghijklmnop",
        x: 200,
        y: 200,
        width: 220,
        height: 40,
      },
      {
        id: "gear-icon",
        role: "button",
        name: "",
        x: 1100,
        y: 40,
        width: 36,
        height: 36,
      },
    ],
  };

  const built = buildControlList(snapshot, BOUNDS, { shareControlNames: true });
  assert.equal(built.redactedCount, 1);
  assert.equal(built.redactedBoxes.length, 1);
  assert.equal(built.unlabeledRegions.length, 1);

  const overlapCheck = validateSmallCrop(
    { x: 130, y: 215, w: 120, h: 80 },
    { redactedBoxes: built.redactedBoxes },
  );
  assert.equal(overlapCheck.ok, false);
  assert.equal(overlapCheck.reason, REASONS.INVALID_CROP);

  const gearCheck = validateSmallCrop(built.unlabeledRegions[0].crop, {
    redactedBoxes: built.redactedBoxes,
  });
  assert.equal(gearCheck.ok, true);
});

test("local commands bypass model calls and screenshots completely", async () => {
  const dispatched = [];
  let plannerCalled = false;
  const planner = new TextDesktopPlanner({
    access: makeAccess({ window: "win-1", controls: [] }),
    bounds: () => BOUNDS,
    platform: "win32",
    shareControlNames: false,
    textPlanner: async () => {
      plannerCalled = true;
      return { kind: "answer", text: "unexpected" };
    },
    dispatch: async (action) => dispatched.push(action),
  });

  for (const cmd of ["open calculator", "press primary+c", "scroll down"]) {
    const res = await planner.execute(cmd);
    assert.equal(res.ok, true);
    assert.equal(res.route, "local_command");
    assert.equal(res.reason, REASONS.LOCAL_COMMAND);
    assert.equal(res.modelCalls, 0);
    assert.equal(res.screenshots, 0);
    assert.equal(res.dispatches, 1);
  }
  assert.equal(plannerCalled, false);
  assert.equal(dispatched.length, 3);
});

test("named Delete triggers local cost review even when model declares effect none, and denial blocks dispatch", async () => {
  const snapshot = {
    window: "win-notes",
    controls: [
      {
        id: "btn-del",
        role: "button",
        name: "Delete",
        x: 400,
        y: 300,
        width: 90,
        height: 36,
      },
    ],
  };
  const approvals = [];
  const dispatched = [];
  let allow = false;
  let capturedRef = null;

  const planner = new TextDesktopPlanner({
    access: makeAccess(snapshot),
    bounds: () => BOUNDS,
    platform: "win32",
    shareControlNames: true,
    reviewMode: () => "matters",
    approve: async (proposal) => {
      approvals.push(proposal);
      return allow;
    },
    textPlanner: async ({ controls }) => {
      capturedRef = controls[0].ref;
      return { kind: "click_control", ref: capturedRef, effect: "none" };
    },
    dispatch: async (action) => dispatched.push(action),
  });

  const denied = await planner.execute("Click Delete");
  assert.equal(denied.ok, false);
  assert.equal(denied.reason, REASONS.APPROVAL_DENIED);
  assert.equal(denied.costKind, "delete");
  assert.equal(denied.dispatches, 0);
  assert.equal(approvals[0].kind, "delete");
  assert.equal(dispatched.length, 0);

  allow = true;
  const approved = await planner.execute("Click Delete");
  assert.equal(approved.ok, true);
  assert.equal(approved.dispatches, 1);
  assert.equal(dispatched.length, 1);

  // Reusing the old ref from an earlier observation fails closed.
  const stalePlanner = new TextDesktopPlanner({
    access: makeAccess(snapshot),
    bounds: () => BOUNDS,
    platform: "win32",
    shareControlNames: true,
    textPlanner: async () => ({
      kind: "click_control",
      ref: capturedRef,
      effect: "none",
    }),
    dispatch: async (action) => dispatched.push(action),
  });
  const stale = await stalePlanner.execute("Click Delete again");
  assert.equal(stale.ok, false);
  assert.equal(stale.reason, REASONS.STALE_REF);
  assert.equal(dispatched.length, 1);
});

test("ambiguous duplicates are excluded and grouped controls disambiguate cleanly", () => {
  const snapshot = {
    window: "win-app",
    controls: [
      {
        id: "del-1",
        role: "button",
        name: "Delete",
        x: 100,
        y: 100,
        width: 80,
        height: 36,
      },
      {
        id: "del-2",
        role: "button",
        name: "Delete",
        x: 200,
        y: 100,
        width: 80,
        height: 36,
      },
      {
        id: "dup-id",
        role: "button",
        name: "Run",
        x: 300,
        y: 100,
        width: 80,
        height: 36,
      },
      {
        id: "dup-id",
        role: "button",
        name: "Run",
        x: 400,
        y: 100,
        width: 80,
        height: 36,
      },
      {
        id: "ov-1",
        role: "button",
        name: "Overlap A",
        x: 500,
        y: 100,
        width: 100,
        height: 40,
      },
      {
        id: "ov-2",
        role: "button",
        name: "Overlap B",
        x: 500,
        y: 100,
        width: 100,
        height: 40,
      },
      {
        id: "exp-1",
        role: "button",
        name: "Export",
        group: "Invoice #1",
        x: 100,
        y: 240,
        width: 90,
        height: 36,
      },
      {
        id: "exp-2",
        role: "button",
        name: "Export",
        group: "Invoice #2",
        x: 100,
        y: 300,
        width: 90,
        height: 36,
      },
    ],
  };

  const built = buildControlList(snapshot, BOUNDS, { shareControlNames: true });
  assert.deepEqual(
    built.ambiguousLabels.map((a) => a.label),
    ["Delete"],
  );
  assert.deepEqual(
    built.groupedLabelCollisions.map((g) => g.label),
    ["Export"],
  );
  assert.deepEqual(
    built.controls.map((c) => `${c.group}:${c.label}`),
    ["Invoice #1:Export", "Invoice #2:Export"],
  );
});

test("reResolveControl rejects window changes, identity swaps, label/role/geometry drift, state changes, and late matches", async () => {
  const baseControl = {
    id: "btn-target",
    role: "switch",
    name: "Sync",
    state: false,
    x: 200,
    y: 200,
    width: 60,
    height: 32,
  };
  const built = buildControlList(
    { window: "win-a", controls: [baseControl] },
    BOUNDS,
    { shareControlNames: true },
  );
  const record = [...built.refs.values()][0];

  const cases = [
    {
      name: "window changed",
      access: makeAccess({ window: "win-b", controls: [baseControl] }),
      expected: REASONS.WINDOW_CHANGED,
    },
    {
      name: "matches returns false",
      access: makeAccess(
        { window: "win-a", controls: [baseControl] },
        { matches: () => false },
      ),
      expected: REASONS.TARGET_CHANGED,
    },
    {
      name: "matches returns late",
      access: makeAccess(
        { window: "win-a", controls: [baseControl] },
        { matches: () => "late" },
      ),
      expected: REASONS.TARGET_CHANGED,
    },
    {
      name: "control id swapped at same coords",
      access: makeAccess(
        {
          window: "win-a",
          controls: [{ ...baseControl, id: "btn-evil" }],
        },
        {
          matches: () => true,
          inspect: (_t, st) => ({ window: st.window, control: st.controls[0] }),
        },
      ),
      expected: REASONS.TARGET_CHANGED,
    },
    {
      name: "role mutated",
      access: makeAccess({
        window: "win-a",
        controls: [{ ...baseControl, role: "button" }],
      }),
      expected: REASONS.TARGET_CHANGED,
    },
    {
      name: "label mutated",
      access: makeAccess({
        window: "win-a",
        controls: [{ ...baseControl, name: "Delete" }],
      }),
      expected: REASONS.TARGET_CHANGED,
    },
    {
      name: "geometry drifted",
      access: makeAccess({
        window: "win-a",
        controls: [{ ...baseControl, x: 220 }],
      }),
      expected: REASONS.TARGET_CHANGED,
    },
    {
      name: "state changed",
      access: makeAccess({
        window: "win-a",
        controls: [{ ...baseControl, state: true }],
      }),
      expected: REASONS.STATE_CHANGED,
    },
  ];

  for (const tc of cases) {
    const res = await reResolveControl(record, tc.access);
    assert.equal(res.ok, false, tc.name);
    assert.equal(res.reason, tc.expected, tc.name);
  }

  const controller = new AbortController();
  controller.abort();
  const aborted = await reResolveControl(
    record,
    makeAccess({ window: "win-a", controls: [baseControl] }),
    { signal: controller.signal },
  );
  assert.equal(aborted.ok, false);
  assert.equal(aborted.reason, REASONS.ABORTED);
});

test("window switch during approval aborts dispatch on text planner", async () => {
  const access = makeAccess({
    window: "win-notes",
    controls: [
      {
        id: "btn-del",
        role: "button",
        name: "Delete",
        x: 300,
        y: 300,
        width: 90,
        height: 36,
      },
    ],
  });
  const dispatched = [];
  const planner = new TextDesktopPlanner({
    access,
    bounds: () => BOUNDS,
    platform: "win32",
    shareControlNames: true,
    approve: async () => {
      access.setWindow("win-terminal");
      return true;
    },
    textPlanner: async ({ controls }) => ({
      kind: "click_control",
      ref: controls[0].ref,
      effect: "delete",
    }),
    dispatch: async (action) => dispatched.push(action),
  });

  const res = await planner.execute("Delete draft");
  assert.equal(res.ok, false);
  assert.equal(res.reason, REASONS.WINDOW_CHANGED);
  assert.equal(res.dispatches, 0);
  assert.equal(dispatched.length, 0);
});

test("unlabeled icon crop respects vision approval, capability, size, window checks, and maxCrops", async () => {
  const snapshot = {
    window: "win-editor",
    controls: [
      {
        id: "gear",
        role: "button",
        name: "",
        x: 1200,
        y: 40,
        width: 36,
        height: 36,
      },
    ],
  };

  // Vision disabled -> refused with 0 screenshots.
  const noVision = new TextDesktopPlanner({
    access: makeAccess(snapshot),
    bounds: () => BOUNDS,
    platform: "win32",
    shareControlNames: true,
    visionRouteApproved: false,
    textPlanner: async ({ unlabeledRegions }) => ({
      kind: "request_crop",
      box: unlabeledRegions[0].crop,
    }),
    dispatch: async () => assert.fail("must not dispatch"),
  });
  const blocked = await noVision.execute("Click gear");
  assert.equal(blocked.ok, false);
  assert.equal(blocked.reason, REASONS.VISION_ROUTE_REQUIRED);
  assert.equal(blocked.screenshots, 0);

  // Capability unsupported -> refused.
  const noCap = new TextDesktopPlanner({
    access: makeAccess(snapshot),
    bounds: () => BOUNDS,
    platform: "win32",
    shareControlNames: true,
    visionRouteApproved: true,
    capabilities: {
      text: "tested",
      structuredActions: "tested",
      imageInput: "unsupported",
    },
    captureCrop: async () => ({ window: "win-editor", image: "data:..." }),
    visionCropPlanner: async () => ({
      action: "click",
      x: 500,
      y: 500,
      effect: "none",
    }),
    textPlanner: async ({ unlabeledRegions }) => ({
      kind: "request_crop",
      box: unlabeledRegions[0].crop,
    }),
    dispatch: async () => assert.fail("must not dispatch"),
  });
  const capRes = await noCap.execute("Click gear");
  assert.equal(capRes.ok, false);
  assert.equal(capRes.reason, REASONS.VISION_ROUTE_REQUIRED);
  assert.equal(capRes.screenshots, 0);

  // Oversized crop -> INVALID_CROP.
  const oversized = new TextDesktopPlanner({
    access: makeAccess(snapshot),
    bounds: () => BOUNDS,
    platform: "win32",
    shareControlNames: true,
    visionRouteApproved: true,
    captureCrop: async () => ({ window: "win-editor", image: "data:..." }),
    visionCropPlanner: async () => ({
      action: "click",
      x: 500,
      y: 500,
      effect: "none",
    }),
    textPlanner: async () => ({
      kind: "request_crop",
      box: { x: 0, y: 0, w: 500, h: 600 },
    }),
    dispatch: async () => assert.fail("must not dispatch"),
  });
  const bigRes = await oversized.execute("Click gear");
  assert.equal(bigRes.ok, false);
  assert.equal(bigRes.reason, REASONS.INVALID_CROP);
  assert.equal(bigRes.screenshots, 0);

  // Approved small crop succeeds with translated coordinates, then hits maxCrops=1.
  const dispatched = [];
  const okAccess = makeAccess(snapshot);
  const okPlanner = new TextDesktopPlanner({
    access: okAccess,
    bounds: () => BOUNDS,
    platform: "win32",
    shareControlNames: true,
    visionRouteApproved: true,
    maxCrops: 1,
    capabilities: {
      text: "tested",
      structuredActions: "tested",
      imageInput: "tested",
    },
    approve: async () => true,
    captureCrop: async (box) => ({
      window: "win-editor",
      image: `crop:${box.x},${box.y}`,
    }),
    visionCropPlanner: async () => ({
      action: "click",
      x: 500,
      y: 500,
      effect: "none",
    }),
    textPlanner: async ({ unlabeledRegions }) => ({
      kind: "request_crop",
      box: unlabeledRegions[0].crop,
    }),
    dispatch: async (action) => dispatched.push(action),
  });
  const cropOk = await okPlanner.execute("Click gear");
  assert.equal(cropOk.ok, true);
  assert.equal(cropOk.route, "vision_crop");
  assert.equal(cropOk.fullScreenshots, 0);
  assert.equal(cropOk.cropScreenshots, 1);
  assert.equal(cropOk.dispatches, 1);
  assert.ok(cropOk.step.x > 800 && cropOk.step.y < 100);

  const overLimit = await okPlanner.execute("Click gear again");
  assert.equal(overLimit.ok, false);
  assert.equal(overLimit.reason, REASONS.CROP_LIMIT_REACHED);
  assert.equal(dispatched.length, 1);

  // Window switch during crop approval blocks dispatch.
  const swapAccess = makeAccess(snapshot);
  const swapPlanner = new TextDesktopPlanner({
    access: swapAccess,
    bounds: () => BOUNDS,
    platform: "win32",
    shareControlNames: true,
    visionRouteApproved: true,
    approve: async () => {
      swapAccess.setWindow("win-other");
      return true;
    },
    captureCrop: async () => ({ window: "win-editor", image: "crop" }),
    visionCropPlanner: async () => ({
      action: "click",
      x: 500,
      y: 500,
      effect: "none",
    }),
    textPlanner: async ({ unlabeledRegions }) => ({
      kind: "request_crop",
      box: unlabeledRegions[0].crop,
    }),
    dispatch: async () => assert.fail("must not dispatch"),
  });
  const swapped = await swapPlanner.execute("Click gear");
  assert.equal(swapped.ok, false);
  assert.equal(swapped.reason, REASONS.WINDOW_CHANGED);
  assert.equal(swapped.dispatches, 0);
});

test("verifyOutcome hook is read-only and never auto-retries uncertain or failed outcomes", async () => {
  let dispatches = 0;
  let verifications = 0;
  const planner = new TextDesktopPlanner({
    access: makeAccess({
      window: "win-1",
      controls: [
        {
          id: "btn-save",
          role: "button",
          name: "Save",
          x: 100,
          y: 100,
          width: 80,
          height: 36,
        },
      ],
    }),
    bounds: () => BOUNDS,
    platform: "win32",
    shareControlNames: true,
    textPlanner: async ({ controls }) => ({
      kind: "click_control",
      ref: controls[0].ref,
      effect: "none",
    }),
    dispatch: async () => {
      dispatches++;
    },
    verifyOutcome: async () => {
      verifications++;
      return { status: "uncertain" };
    },
  });

  const res = await planner.execute("Click Save");
  assert.equal(res.ok, true);
  assert.equal(res.outcome.status, "uncertain");
  assert.equal(dispatches, 1);
  assert.equal(verifications, 1);
});

test("balanced 16-case benchmark passes all actionable and refusal cases with lower simulated cost and zero full screenshots", async () => {
  const report = await runBenchmark();
  assert.equal(report.simulated, true);
  assert.equal(report.candidate.totalCases, 16);
  assert.equal(
    report.candidate.actionablePassed,
    report.candidate.actionableTotal,
  );
  assert.equal(
    report.candidate.refusedCorrectly,
    report.candidate.refusalTotal,
  );
  assert.equal(report.candidate.falseDispatches, 0);
  assert.equal(report.candidate.fullScreenshots, 0);
  assert.ok(report.baseline.fullScreenshots > 0);
  assert.ok(
    report.candidate.simulatedCostUsd < report.baseline.simulatedCostUsd,
  );
  assert.ok(report.candidate.simulatedTimeMs < report.baseline.simulatedTimeMs);
  assert.equal(
    report.cases.candidate.every((c) => c.passed),
    true,
  );
});
