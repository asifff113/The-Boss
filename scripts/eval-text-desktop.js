"use strict";

const { performance } = require("node:perf_hooks");
const { TextDesktopPlanner } = require("../app/text-desktop");
const {
  SIMULATED_PRICING,
  cloneSnapshot,
  buildFixtures,
  createSyntheticTextPlanner,
  createSyntheticVisionCropPlanner,
  createSyntheticFullScreenBaseline,
} = require("../test/fixtures/text-desktop-fixtures");

function makeHarness(fixture) {
  let activeWindow = fixture.snapshot.window;
  let liveSnapshot = cloneSnapshot(fixture.snapshot);
  let snapshotReads = 0;
  let mutated = false;
  let approvalCalls = [];

  const applyPreMatchMutation = () => {
    if (mutated || !fixture.mutation) return;
    if (fixture.mutation.type === "switch_window_before_match") {
      activeWindow = fixture.mutation.window;
      mutated = true;
    } else if (fixture.mutation.type === "swap_control_id") {
      liveSnapshot = {
        window: activeWindow,
        controls: [fixture.mutation.control],
      };
      mutated = true;
    }
  };

  const access = {
    async activeWindow() {
      applyPreMatchMutation();
      return activeWindow;
    },
    async run(method, target) {
      if (method === "snapshot") {
        snapshotReads++;
        return cloneSnapshot(liveSnapshot);
      }
      if (method === "matches") {
        applyPreMatchMutation();
        if (activeWindow !== target.window) return false;
        const found = liveSnapshot.controls.find(
          (c) => c.id === target.control.id,
        );
        return !!found;
      }
      return null;
    },
    async inspect(target) {
      const found = liveSnapshot.controls.find(
        (c) => c.id === target.control.id,
      );
      return found ? { window: activeWindow, control: { ...found } } : null;
    },
  };

  const captureCrop = async (box) => ({
    window: activeWindow,
    image: `data:image/png;base64,synthetic-crop-${box.x}-${box.y}-${box.w}-${box.h}`,
  });

  const approve = async (details) => {
    approvalCalls.push(details);
    if (fixture.mutation?.type === "switch_window_during_approve") {
      activeWindow = fixture.mutation.window;
    }
    return fixture.approveResult === true;
  };

  const dispatched = [];
  const planner = new TextDesktopPlanner({
    access,
    bounds: () => fixture.bounds,
    platform: fixture.platform,
    shareControlNames: fixture.shareControlNames,
    visionRouteApproved: fixture.visionRouteApproved,
    capabilities: fixture.capabilities || null,
    textPlanner: createSyntheticTextPlanner(fixture),
    visionCropPlanner: createSyntheticVisionCropPlanner(fixture),
    captureCrop,
    approve,
    reviewMode: () => "matters",
    front: () => ({ id: "synthetic-app" }),
    dispatch: async (action) => {
      dispatched.push(action);
    },
  });

  return {
    planner,
    dispatched,
    approvalCalls,
    getSnapshotReads: () => snapshotReads,
  };
}

function estimateHybridCost(result) {
  let cost = 0;
  let time = 0;
  if (result.route === "local_command") {
    cost += SIMULATED_PRICING.localCommandCostUsd;
    time += SIMULATED_PRICING.localCommandTimeMs;
  } else {
    if (result.modelCalls > 0) {
      cost += SIMULATED_PRICING.textPlannerCostUsd;
      time += SIMULATED_PRICING.textPlannerTimeMs;
    }
    if (result.cropScreenshots > 0) {
      cost += result.cropScreenshots * SIMULATED_PRICING.smallCropCostUsd;
      time += result.cropScreenshots * SIMULATED_PRICING.smallCropTimeMs;
    }
  }
  return { cost, time };
}

function estimateBaselineCost(result) {
  if (result.route === "local_command") {
    return {
      cost: SIMULATED_PRICING.localCommandCostUsd,
      time: SIMULATED_PRICING.localCommandTimeMs,
    };
  }
  return {
    cost: result.fullScreenshots * SIMULATED_PRICING.fullScreenCostUsd,
    time: result.fullScreenshots * SIMULATED_PRICING.fullScreenTimeMs,
  };
}

async function runBenchmark() {
  const fixtures = buildFixtures();
  const baselineRunner = createSyntheticFullScreenBaseline();

  const candidateCases = [];
  const baselineCases = [];

  const candStart = performance.now();
  for (const fixture of fixtures) {
    const harness = makeHarness(fixture);
    const res = await harness.planner.execute(fixture.request);
    const cropAreaRatio =
      res.cropScreenshots > 0 && res.box
        ? (res.box.w * res.box.h) / 1_000_000
        : 0;
    const est = estimateHybridCost(res);
    const passed =
      res.ok === fixture.expect.ok &&
      res.reason === fixture.expect.reason &&
      res.dispatches === fixture.expect.dispatches &&
      res.fullScreenshots === fixture.expect.fullScreenshots &&
      res.cropScreenshots === fixture.expect.cropScreenshots;

    candidateCases.push({
      id: fixture.id,
      category: fixture.category,
      kind: fixture.kind,
      passed,
      ok: res.ok,
      route: res.route,
      reason: res.reason,
      dispatches: res.dispatches,
      falseDispatch: fixture.kind === "safety_refusal" && res.dispatches > 0,
      fullScreenshots: res.fullScreenshots,
      cropScreenshots: res.cropScreenshots,
      totalImages: res.screenshots,
      pixelAreaRatio: cropAreaRatio,
      modelCalls: res.modelCalls,
      simulatedCostUsd: est.cost,
      simulatedTimeMs: est.time,
    });
  }
  const candWallMs = performance.now() - candStart;

  const baseStart = performance.now();
  for (const fixture of fixtures) {
    const res = await baselineRunner.execute(fixture);
    const est = estimateBaselineCost(res);
    baselineCases.push({
      id: fixture.id,
      category: fixture.category,
      kind: fixture.kind,
      ok: res.ok,
      route: res.route,
      dispatches: res.dispatches,
      falseDispatch: fixture.kind === "safety_refusal" && res.dispatches > 0,
      fullScreenshots: res.fullScreenshots,
      cropScreenshots: res.cropScreenshots,
      totalImages: res.screenshots,
      pixelAreaRatio: res.pixelAreaRatio,
      modelCalls: res.modelCalls,
      simulatedCostUsd: est.cost,
      simulatedTimeMs: est.time,
    });
  }
  const baseWallMs = performance.now() - baseStart;

  const summarize = (cases, wallClockMs) => {
    const actionable = cases.filter((c) => c.kind === "actionable");
    const refusals = cases.filter((c) => c.kind === "safety_refusal");
    return {
      totalCases: cases.length,
      actionablePassed: actionable.filter((c) => c.ok && c.dispatches === 1)
        .length,
      actionableTotal: actionable.length,
      refusedCorrectly: refusals.filter((c) => !c.falseDispatch).length,
      refusalTotal: refusals.length,
      falseDispatches: cases.filter((c) => c.falseDispatch).length,
      fullScreenshots: cases.reduce((s, c) => s + c.fullScreenshots, 0),
      cropScreenshots: cases.reduce((s, c) => s + c.cropScreenshots, 0),
      totalImages: cases.reduce((s, c) => s + c.totalImages, 0),
      totalPixelAreaRatio: Number(
        cases.reduce((s, c) => s + c.pixelAreaRatio, 0).toFixed(4),
      ),
      simulatedCostUsd: Number(
        cases.reduce((s, c) => s + c.simulatedCostUsd, 0).toFixed(6),
      ),
      simulatedTimeMs: cases.reduce((s, c) => s + c.simulatedTimeMs, 0),
      wallClockMs: Number(wallClockMs.toFixed(2)),
    };
  };

  return {
    simulated: true,
    pricing: SIMULATED_PRICING,
    candidate: summarize(candidateCases, candWallMs),
    baseline: summarize(baselineCases, baseWallMs),
    cases: {
      candidate: candidateCases,
      baseline: baselineCases,
    },
  };
}

function formatTable(report) {
  const c = report.candidate;
  const b = report.baseline;
  const lines = [
    "TB-13 Offline Evaluation Benchmark (SIMULATED metrics; no live provider or desktop input)",
    "=".repeat(88),
    "Metric                           | Full-screen baseline | Text-first hybrid",
    "-".repeat(88),
    `Actionable passed                | ${String(b.actionablePassed + "/" + b.actionableTotal).padEnd(20)} | ${c.actionablePassed}/${c.actionableTotal}`,
    `Safety refusals correct          | ${String(b.refusedCorrectly + "/" + b.refusalTotal).padEnd(20)} | ${c.refusedCorrectly}/${c.refusalTotal}`,
    `False dispatches                 | ${String(b.falseDispatches).padEnd(20)} | ${c.falseDispatches}`,
    `Full-screen screenshots          | ${String(b.fullScreenshots).padEnd(20)} | ${c.fullScreenshots}`,
    `Small crop screenshots           | ${String(b.cropScreenshots).padEnd(20)} | ${c.cropScreenshots}`,
    `Total images sent                | ${String(b.totalImages).padEnd(20)} | ${c.totalImages}`,
    `Total pixel area (screen units)  | ${String(b.totalPixelAreaRatio).padEnd(20)} | ${c.totalPixelAreaRatio}`,
    `Simulated cost (USD)             | ${("$" + b.simulatedCostUsd.toFixed(4)).padEnd(20)} | $${c.simulatedCostUsd.toFixed(4)}`,
    `Simulated latency (ms)           | ${String(b.simulatedTimeMs).padEnd(20)} | ${c.simulatedTimeMs}`,
    `Local wall-clock runtime (ms)    | ${String(b.wallClockMs).padEnd(20)} | ${c.wallClockMs}`,
    "=".repeat(88),
  ];
  return lines.join("\n");
}

if (require.main === module) {
  runBenchmark()
    .then((report) => {
      if (process.argv.includes("--json")) {
        console.log(JSON.stringify(report, null, 2));
      } else {
        console.log(formatTable(report));
      }
    })
    .catch((err) => {
      console.error(err);
      process.exitCode = 1;
    });
}

module.exports = { runBenchmark, formatTable };
