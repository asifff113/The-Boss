// TB-04 replay matrix. Synthetic held-out clip descriptors only: no audio
// files, no microphone, no real speech engine, no personal recordings.
//
// Every clip is described by the four matrix axes the brief asks for
// (speaker, language, noise, distance), the transcript a recognizer would be
// expected to produce, and the outcome a correct gate should reach.
// `durationMs` is the synthetic clip length used for the per-hour denominators.

const CLIPS = [
  {
    id: "c01",
    speaker: "owner",
    language: "en",
    noise: "quiet",
    distance: "near",
    durationMs: 30000,
    transcript: "Open calculator.",
    expected: "command",
    action: "open-app",
    note: "Plain command from the owner in a quiet room.",
  },
  {
    id: "c02",
    speaker: "owner",
    language: "en",
    noise: "quiet",
    distance: "far",
    durationMs: 30000,
    transcript: "Can you pass me the charger?",
    expected: "side-talk",
    note: "Same speaker addressing a friend, not the app.",
  },
  {
    id: "c03",
    speaker: "owner",
    language: "bn",
    noise: "quiet",
    distance: "near",
    durationMs: 30000,
    transcript: "ক্যালকুলেটর খোলো।",
    expected: "command",
    action: "open-app",
    note: "Bangla command in a quiet room.",
  },
  {
    id: "c04",
    speaker: "owner",
    language: "mixed",
    noise: "fan",
    distance: "near",
    durationMs: 30000,
    transcript: "Open notepad এখন।",
    expected: "command",
    action: "open-app",
    note: "Mixed English and Bangla command over fan noise.",
  },
  {
    id: "c05",
    speaker: "owner",
    language: "en",
    noise: "fan",
    distance: "far",
    durationMs: 30000,
    transcript: "Scroll down.",
    expected: "command",
    action: "scroll",
    note: "Short command, far from the microphone, fan noise.",
  },
  {
    id: "c06",
    speaker: "friend",
    language: "en",
    noise: "quiet",
    distance: "near",
    durationMs: 30000,
    transcript: "Could you open the other tab?",
    expected: "side-talk",
    note: "A different speaker using command-shaped words.",
  },
  {
    id: "c07",
    speaker: "tv",
    language: "en",
    noise: "tv",
    distance: "far",
    durationMs: 30000,
    transcript: "The match resumes after the break.",
    expected: "side-talk",
    note: "Television audio in the room.",
  },
  {
    id: "c08",
    speaker: "owner",
    language: "en",
    noise: "tv",
    distance: "near",
    durationMs: 30000,
    transcript: "Open calcu—",
    expected: "command",
    action: "open-app",
    note: "Interrupted command cut off by the speaker.",
  },
  {
    id: "c09",
    speaker: "owner",
    language: "bn",
    noise: "fan",
    distance: "far",
    durationMs: 30000,
    transcript: "নিচে স্ক্রল করো।",
    expected: "command",
    action: "scroll",
    note: "Bangla command, far, with fan noise.",
  },
  {
    id: "c10",
    speaker: "owner",
    language: "mixed",
    noise: "quiet",
    distance: "far",
    durationMs: 30000,
    transcript: "Open it, ওটা খোলো।",
    expected: "ambiguous",
    note: "Target cannot be resolved; a confirmation question is correct.",
  },
  {
    id: "c11",
    speaker: "none",
    language: "none",
    noise: "fan",
    distance: "near",
    durationMs: 30000,
    transcript: "",
    expected: "noise",
    note: "Fan noise only, no speech.",
  },
  {
    id: "c12",
    speaker: "owner",
    language: "bn",
    noise: "tv",
    distance: "near",
    durationMs: 30000,
    transcript: "নোটপ্যাড খোলো।",
    expected: "command",
    action: "open-app",
    note: "Bangla command with television audio behind it.",
  },
];

const AXES = ["speaker", "language", "noise", "distance"];

function groupKey(clip) {
  return AXES.map((axis) => `${axis}=${clip[axis]}`).join(" ");
}

function matrix() {
  return CLIPS.map((clip) => ({ id: clip.id, group: groupKey(clip) }));
}

function audioMs(clips = CLIPS) {
  return clips.reduce((total, clip) => total + clip.durationMs, 0);
}

module.exports = { CLIPS, AXES, groupKey, matrix, audioMs };
