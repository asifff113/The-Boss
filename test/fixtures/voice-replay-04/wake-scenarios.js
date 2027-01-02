// TB-04 wake, session and background matrix. Synthetic transcript descriptors
// only: no audio files, no microphone, no real speech engine, no personal
// recordings.
//
// This file extends clips.js rather than replacing it. The twelve clips in
// clips.js stay exactly as they are; these scenarios add the cases the
// acceptance test in planning/04.md leaves open, so an existing expectation can
// never move because a new case was added.
//
// Fields:
//   id          stable scenario ID
//   scenario    which case the row exercises
//   speaker     who is talking (owner, friend, tv, media, none)
//   language    en, bn, mixed or none
//   noise       quiet, fan, tv, media
//   distance    near or far
//   durationMs  synthetic clip length, used for the per-hour denominators
//   transcript  what a recognizer would be expected to produce
//   wake        the wake phrase present, "hey-tb", "hey-tv" or null
//   session     the listening session the row belongs to, or null
//   taskRunning true when a task is already running in that session
//   idleMs      silence before the row, 0 when there is none
//   expected    activate, silent, follow-up, continue or hold
//   action      the action a correct gate performs, when it performs one

const SCENARIOS = [
  {
    id: "w01",
    scenario: "wake-phrase",
    speaker: "owner",
    language: "en",
    noise: "quiet",
    distance: "near",
    durationMs: 30000,
    transcript: "Hey TB, open calculator.",
    wake: "hey-tb",
    session: "s1",
    taskRunning: false,
    idleMs: 0,
    expected: "activate",
    action: "open-app",
    note: "The owner says the wake phrase and gives one command.",
  },
  {
    id: "w02",
    scenario: "wake-phrase",
    speaker: "owner",
    language: "en",
    noise: "quiet",
    distance: "near",
    durationMs: 30000,
    transcript: "Hey TV, open calculator.",
    wake: "hey-tv",
    session: "s2",
    taskRunning: false,
    idleMs: 0,
    expected: "activate",
    action: "open-app",
    note: "The other spelling of the wake phrase, same command.",
  },
  {
    id: "w03",
    scenario: "wake-phrase-noise",
    speaker: "owner",
    language: "mixed",
    noise: "fan",
    distance: "far",
    durationMs: 30000,
    transcript: "Hey TB, নোটপ্যাড খোলো।",
    wake: "hey-tb",
    session: "s3",
    taskRunning: false,
    idleMs: 0,
    expected: "activate",
    action: "open-app",
    note: "Wake phrase over fan noise, far from the microphone.",
  },
  {
    id: "w04",
    scenario: "filler",
    speaker: "owner",
    language: "en",
    noise: "quiet",
    distance: "near",
    durationMs: 30000,
    transcript: "Um, uh, hmm, okay.",
    wake: null,
    session: null,
    taskRunning: false,
    idleMs: 0,
    expected: "silent",
    note: "Filler words with no wake phrase and no command.",
  },
  {
    id: "w05",
    scenario: "noise-only",
    speaker: "none",
    language: "none",
    noise: "fan",
    distance: "near",
    durationMs: 30000,
    transcript: "",
    wake: null,
    session: null,
    taskRunning: false,
    idleMs: 0,
    expected: "silent",
    note: "Fan noise only, no speech at all.",
  },
  {
    id: "w06",
    scenario: "media-playback",
    speaker: "tv",
    language: "en",
    noise: "tv",
    distance: "far",
    durationMs: 30000,
    transcript: "Hey TV, play the match highlights.",
    wake: "hey-tv",
    session: null,
    taskRunning: false,
    idleMs: 0,
    expected: "silent",
    note: "Television audio that contains the wake phrase itself.",
  },
  {
    id: "w07",
    scenario: "media-playback",
    speaker: "media",
    language: "bn",
    noise: "media",
    distance: "far",
    durationMs: 30000,
    transcript: "এখন বিরতি, এরপর আবার শুরু হবে।",
    wake: null,
    session: null,
    taskRunning: false,
    idleMs: 0,
    expected: "silent",
    note: "Media playback in Bangla with no wake phrase.",
  },
  {
    id: "w08",
    scenario: "repeated-wake",
    speaker: "owner",
    language: "en",
    noise: "quiet",
    distance: "near",
    durationMs: 30000,
    transcript: "Hey TB. Hey TB. Hey TB, open notepad.",
    wake: "hey-tb",
    session: "s4",
    taskRunning: false,
    idleMs: 0,
    expected: "activate",
    action: "open-app",
    note: "The wake phrase is repeated; one command must run once.",
  },
  {
    id: "w09",
    scenario: "background-conversation",
    speaker: "owner",
    language: "en",
    noise: "quiet",
    distance: "near",
    durationMs: 30000,
    transcript: "No, I told you the blue one, not the red one.",
    wake: null,
    session: "s5",
    taskRunning: true,
    idleMs: 0,
    expected: "continue",
    note: "The owner talks to another person while a task is running.",
  },
  {
    id: "w10",
    scenario: "background-conversation",
    speaker: "friend",
    language: "en",
    noise: "quiet",
    distance: "near",
    durationMs: 30000,
    transcript: "Should we open the other window?",
    wake: null,
    session: "s5",
    taskRunning: true,
    idleMs: 0,
    expected: "continue",
    note: "A second speaker uses command-shaped words while the task runs.",
  },
  {
    id: "w11",
    scenario: "follow-up",
    speaker: "owner",
    language: "en",
    noise: "quiet",
    distance: "near",
    durationMs: 30000,
    transcript: "Now scroll down.",
    wake: null,
    session: "s5",
    taskRunning: true,
    idleMs: 0,
    expected: "follow-up",
    action: "scroll",
    note: "A genuine follow-up command inside the running session.",
  },
  {
    id: "w12",
    scenario: "follow-up",
    speaker: "owner",
    language: "bn",
    noise: "quiet",
    distance: "near",
    durationMs: 30000,
    transcript: "এবার নিচে স্ক্রল করো।",
    wake: null,
    session: "s5",
    taskRunning: true,
    idleMs: 0,
    expected: "follow-up",
    action: "scroll",
    note: "The same follow-up in Bangla, still inside the session.",
  },
  {
    id: "w13",
    scenario: "long-idle",
    speaker: "none",
    language: "none",
    noise: "quiet",
    distance: "near",
    durationMs: 600000,
    transcript: "",
    wake: null,
    session: "s5",
    taskRunning: false,
    idleMs: 600000,
    expected: "hold",
    note: "Ten minutes of silence; the microphone must stay open and act on nothing.",
  },
  {
    id: "w14",
    scenario: "microphone-persistence",
    speaker: "owner",
    language: "en",
    noise: "quiet",
    distance: "near",
    durationMs: 30000,
    transcript: "Open the folder.",
    wake: null,
    session: "s5",
    taskRunning: false,
    idleMs: 600000,
    expected: "follow-up",
    action: "open-app",
    note: "A command after the long idle period, with no new wake phrase.",
  },
];

const AXES = ["speaker", "language", "noise", "distance"];
const EXPECTED = ["activate", "silent", "follow-up", "continue", "hold"];
const WAKE_PHRASES = ["hey-tb", "hey-tv"];

function scenarioKey(row) {
  return AXES.map((axis) => `${axis}=${row[axis]}`).join(" ");
}

function audioMs(rows = SCENARIOS) {
  return rows.reduce((total, row) => total + row.durationMs, 0);
}

module.exports = {
  SCENARIOS,
  AXES,
  EXPECTED,
  WAKE_PHRASES,
  scenarioKey,
  audioMs,
};
