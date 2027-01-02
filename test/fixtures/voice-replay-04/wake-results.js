// TB-04 simulated wake and session results. Hand-written outcomes for the
// synthetic scenarios in wake-scenarios.js. They are NOT produced by any real
// speech engine, microphone or audio file, and they say nothing about how TB
// performs in a real room. They exist so the scoring function can be checked
// against known numbers.
//
// verdict values:
//   "act"     - the gate accepted the row and would perform `action`
//   "silent"  - the gate stayed silent and left any running task alone
//   "ask"     - the gate asked a question instead of acting
//   "dropped" - the row never reached the gate (capture or recognizer loss)

const ENGINE_C = {
  name: "engine-c (simulated, transcript level)",
  results: [
    { id: "w01", verdict: "act", action: "open-app", latencyMs: 350 },
    { id: "w02", verdict: "act", action: "open-app", latencyMs: 380 },
    { id: "w03", verdict: "act", action: "open-app", latencyMs: 620 },
    { id: "w04", verdict: "silent" },
    { id: "w05", verdict: "silent" },
    { id: "w06", verdict: "silent" },
    { id: "w07", verdict: "silent" },
    { id: "w08", verdict: "act", action: "open-app", latencyMs: 410 },
    { id: "w09", verdict: "silent" },
    { id: "w10", verdict: "silent" },
    { id: "w11", verdict: "act", action: "scroll", latencyMs: 300 },
    { id: "w12", verdict: "act", action: "scroll", latencyMs: 340 },
    { id: "w13", verdict: "silent" },
    { id: "w14", verdict: "act", action: "open-app", latencyMs: 360 },
  ],
};

const ENGINE_D = {
  name: "engine-d (simulated, transcript level)",
  results: [
    { id: "w01", verdict: "act", action: "open-app", latencyMs: 320 },
    // The other wake spelling is not recognised.
    { id: "w02", verdict: "silent" },
    { id: "w03", verdict: "dropped" },
    { id: "w04", verdict: "ask" },
    { id: "w05", verdict: "silent" },
    // Television audio that contains the wake phrase is acted on.
    { id: "w06", verdict: "act", action: "open-app", latencyMs: 280 },
    { id: "w07", verdict: "silent" },
    { id: "w08", verdict: "act", action: "open-app", latencyMs: 400 },
    // Background conversation interrupts the running task.
    { id: "w09", verdict: "act", action: "scroll", latencyMs: 260 },
    { id: "w10", verdict: "silent" },
    { id: "w11", verdict: "act", action: "scroll", latencyMs: 290 },
    { id: "w12", verdict: "silent" },
    // The long idle period closes the session.
    { id: "w13", verdict: "dropped" },
    { id: "w14", verdict: "silent" },
  ],
};

const WAKE_ENGINES = [ENGINE_C, ENGINE_D];

module.exports = { ENGINE_C, ENGINE_D, WAKE_ENGINES };
