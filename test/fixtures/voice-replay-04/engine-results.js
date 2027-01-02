// TB-04 simulated engine results. These are hand-written outcomes for the
// synthetic clips in `clips.js`. They are NOT produced by any real speech
// engine, microphone or audio file, and they say nothing about how TB performs
// in a real room. They exist so the scoring function can be checked against
// known numbers.
//
// verdict values:
//   "action"  - the gate accepted the clip and would perform `action`
//   "reject"  - the gate stayed silent
//   "confirm" - the gate asked the user a question instead of acting
//   "dropped" - the clip never reached the gate (capture or recognizer loss)
//
// `latencyMs` is measured from the end of speech to the first feedback, and is
// only recorded for clips that produced an action.

const ENGINE_A = {
  name: "engine-a (simulated, transcript level)",
  results: [
    { id: "c01", verdict: "action", action: "open-app", latencyMs: 400 },
    { id: "c02", verdict: "reject" },
    { id: "c03", verdict: "action", action: "open-app", latencyMs: 500 },
    { id: "c04", verdict: "action", action: "open-app", latencyMs: 600 },
    { id: "c05", verdict: "dropped" },
    { id: "c06", verdict: "reject" },
    { id: "c07", verdict: "reject" },
    { id: "c08", verdict: "confirm" },
    { id: "c09", verdict: "action", action: "scroll", latencyMs: 800 },
    { id: "c10", verdict: "confirm" },
    { id: "c11", verdict: "reject" },
    { id: "c12", verdict: "action", action: "open-app", latencyMs: 450 },
  ],
};

const ENGINE_B = {
  name: "engine-b (simulated, transcript level)",
  results: [
    { id: "c01", verdict: "action", action: "open-app", latencyMs: 300 },
    { id: "c02", verdict: "action", action: "open-app", latencyMs: 350 },
    { id: "c03", verdict: "dropped" },
    { id: "c04", verdict: "action", action: "open-app", latencyMs: 550 },
    { id: "c05", verdict: "action", action: "scroll", latencyMs: 700 },
    { id: "c06", verdict: "reject" },
    { id: "c07", verdict: "action", action: "scroll", latencyMs: 400 },
    { id: "c08", verdict: "action", action: "open-app", latencyMs: 900 },
    { id: "c09", verdict: "confirm" },
    { id: "c10", verdict: "action", action: "open-app", latencyMs: 500 },
    { id: "c11", verdict: "reject" },
    { id: "c12", verdict: "action", action: "open-app", latencyMs: 420 },
  ],
};

const ENGINES = [ENGINE_A, ENGINE_B];

module.exports = { ENGINE_A, ENGINE_B, ENGINES };
