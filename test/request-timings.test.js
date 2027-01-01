const test = require("node:test");
const assert = require("node:assert/strict");
const { Guard } = require("../app/controls/guard");
const { RequestTimings } = require("../app/request-timings");
const { summarize } = require("../scripts/request-timings");

test("records the first observed phases of a completed request", () => {
  let now = 100;
  const samples = [];
  const timings = new RequestTimings({
    now: () => now,
    report: (sample) => samples.push(sample),
  });
  timings.start(1);
  now = 115.04;
  timings.mark(1, "providerMs");
  timings.transfer(1, 2);
  now = 122.57;
  timings.mark(1, "verifiedActionMs");
  timings.mark(2, "screenMs");
  now = 131;
  timings.mark(2, "screenMs");
  timings.mark(2, "planMs");
  now = 137;
  timings.mark(2, "verifiedActionMs");
  now = 152;
  timings.finish(2, "finished");
  timings.finish(2, "stopped");
  assert.deepEqual(samples, [
    {
      type: "tb-request-timing",
      outcome: "finished",
      providerMs: 15,
      screenMs: 22.6,
      planMs: 31,
      verifiedActionMs: 37,
      totalMs: 52,
    },
  ]);
});

test("a superseded request cannot affect its replacement or log unexpected data", () => {
  let now = 50;
  const samples = [];
  const timings = new RequestTimings({
    now: () => now,
    report: (sample) => samples.push(sample),
  });
  timings.start(1);
  timings.mark(1, "providerMs");
  now = 62;
  timings.start(2);
  timings.transfer(1, 3);
  timings.mark(1, "verifiedActionMs");
  timings.mark(2, "sample contents");
  timings.mark(2, "constructor");
  timings.finish(2, "sample contents");
  timings.finish(1, "finished");
  now = 67;
  timings.finish(2, "stopped");
  assert.deepEqual(samples, [
    { type: "tb-request-timing", outcome: "stopped", totalMs: 5 },
  ]);
});

test("verified latency requires a visible change, even when a click arrived", async () => {
  let now = 0;
  const samples = [];
  const timings = new RequestTimings({
    now: () => now,
    report: (sample) => samples.push(sample),
  });
  const step = { action: "click", x: 102, y: 304 };
  for (const [epoch, frame] of ["before", "after"].entries()) {
    const guard = new Guard({
      access: { close() {}, run: async () => null },
      bounds: () => null,
      read: async () => frame,
      delay: async () => {},
      patchMatches: (before, after) => before === after,
    });
    timings.start(epoch);
    await guard.observe("before");
    now += 5;
    await guard.after(step, false, {
      arrived: true,
      verified: () => timings.mark(epoch, "verifiedActionMs"),
    });
    now += 5;
    timings.finish(epoch, "finished");
  }
  assert.equal(samples[0].verifiedActionMs, undefined);
  assert.equal(samples[1].verifiedActionMs, 5);
});

test("summaries group outcomes and exclude unobserved stages", () => {
  const sample = (outcome, data) => ({
    type: "tb-request-timing",
    outcome,
    ...data,
  });
  const rows = [
    sample("finished", { providerMs: 10, totalMs: 31 }),
    sample("paused", { screenMs: 12, totalMs: 40 }),
    sample("finished", { providerMs: 20, verifiedActionMs: 27, totalMs: 28 }),
    sample("finished", { providerMs: -5, screenMs: 14, totalMs: 45 }),
    sample("finished", { screenMs: 19, totalMs: 18 }),
    sample("sample contents", { totalMs: 22 }),
    { totalMs: 12 },
  ];
  assert.deepEqual(summarize(rows), {
    finished: {
      samples: 4,
      providerMs: { samples: 2, p50: 10, p95: 20 },
      screenMs: { samples: 1, p50: 14, p95: 14 },
      verifiedActionMs: { samples: 1, p50: 27, p95: 27 },
      totalMs: { samples: 4, p50: 28, p95: 45 },
    },
    paused: {
      samples: 1,
      screenMs: { samples: 1, p50: 12, p95: 12 },
      totalMs: { samples: 1, p50: 40, p95: 40 },
    },
  });
});
