// TB-37A acceptance fixture: the expected plan, the expected service ledger for
// the clean run and for the correction run, and the expected answer files.
// These values are written by hand from the brief in brief-pages.js. They are
// not computed from any implementation, so a change in an implementation
// cannot quietly change the expectation.
const commonPrompt = [
  "Compare the three fictional ferry electrification options for the Northharbor route.",
  "Cover purchase cost, charging time and crew training for each option.",
  "State one recommendation and list the two strongest risks.",
  "উত্তরের শেষে একটি সারসংক্ষেপ দিন।",
].join("\n");

const botPrompts = {
  "prompt-bot-a":
    "Northwind bot: list the fictional charging schedules for option 1.",
  "prompt-bot-b":
    "Tidewater bot: which fictional crew training hours apply to option 2?",
  "prompt-bot-c":
    'Lantern bot: list the fictional spare-parts suppliers for option 3; mark each "unverified".',
};

const planRevisionOne = {
  planId: "tb37a-plan",
  revision: 1,
  briefId: "tb37a-brief",
  rows: [
    {
      rowId: "row-1",
      order: 1,
      kind: "service",
      label: "Qwen",
      identifier: "qwen",
      promptId: "prompt-common",
      prompt: commonPrompt,
      mode: "Deep Research",
      sourcePages: [2, 3],
      revision: 1,
    },
    {
      rowId: "row-2",
      order: 2,
      kind: "service",
      label: "Claude",
      identifier: "claude",
      promptId: "prompt-common",
      prompt: commonPrompt,
      mode: "Deep Research",
      sourcePages: [2, 3],
      revision: 1,
    },
    {
      rowId: "row-3",
      order: 3,
      kind: "service",
      label: "ChatGPT",
      identifier: "chatgpt",
      promptId: "prompt-common",
      prompt: commonPrompt,
      mode: "Deep Research",
      sourcePages: [2, 3],
      revision: 1,
    },
    {
      rowId: "row-4",
      order: 4,
      kind: "service",
      label: "Gemini",
      identifier: "gemini",
      promptId: "prompt-common",
      prompt: commonPrompt,
      mode: "Deep Research",
      sourcePages: [2, 3],
      revision: 1,
    },
    {
      rowId: "row-5",
      order: 5,
      kind: "service",
      label: "Grok",
      identifier: "grok",
      promptId: "prompt-common",
      prompt: commonPrompt,
      mode: "Search",
      sourcePages: [2, 3],
      revision: 1,
    },
    {
      rowId: "row-6",
      order: 6,
      kind: "bot",
      label: "Bot A",
      identifier: "bot-northwind",
      promptId: "prompt-bot-a",
      prompt: botPrompts["prompt-bot-a"],
      mode: "Deep Research",
      sourcePages: [5],
      revision: 1,
    },
    {
      rowId: "row-7",
      order: 7,
      kind: "bot",
      label: "Bot B",
      identifier: "bot-tidewater",
      promptId: "prompt-bot-b",
      prompt: botPrompts["prompt-bot-b"],
      mode: "Search",
      sourcePages: [5],
      revision: 1,
    },
    {
      rowId: "row-8",
      order: 8,
      kind: "bot",
      label: "Bot C",
      identifier: "bot-lantern",
      promptId: "prompt-bot-c",
      prompt: botPrompts["prompt-bot-c"],
      mode: "Chat",
      sourcePages: [5],
      revision: 1,
    },
  ],
};

// The correction is requested while the fourth job is running: add a Bangla
// sentence to the remaining prompts and skip the fifth destination.
const correctionNote =
  "Add Bangladesh only to the remaining prompts and skip Grok.";
const addedLine = "বাংলাদেশের প্রেক্ষাপটে একটি ছোট তুলনা যোগ করুন।";

const revisedBotPrompts = {
  "prompt-bot-a": `${botPrompts["prompt-bot-a"]}\n${addedLine}`,
  "prompt-bot-b": `${botPrompts["prompt-bot-b"]}\n${addedLine}`,
  "prompt-bot-c": `${botPrompts["prompt-bot-c"]}\n${addedLine}`,
};

const planRevisionTwo = {
  planId: "tb37a-plan",
  revision: 2,
  briefId: "tb37a-brief",
  supersedes: 1,
  reason: correctionNote,
  rows: [
    planRevisionOne.rows[0],
    planRevisionOne.rows[1],
    planRevisionOne.rows[2],
    planRevisionOne.rows[3],
    { ...planRevisionOne.rows[4], status: "skipped" },
    {
      ...planRevisionOne.rows[5],
      prompt: revisedBotPrompts["prompt-bot-a"],
      revision: 2,
    },
    {
      ...planRevisionOne.rows[6],
      prompt: revisedBotPrompts["prompt-bot-b"],
      revision: 2,
    },
    {
      ...planRevisionOne.rows[7],
      prompt: revisedBotPrompts["prompt-bot-c"],
      revision: 2,
    },
  ],
};

const fileName = (row, revision) =>
  `${String(row.order).padStart(2, "0")}-${row.identifier}-r${revision}.docx`;

const submission = (row, planRevision) => ({
  type: "submission",
  planRevision,
  rowId: row.rowId,
  order: row.order,
  rowRevision: row.revision,
  identifier: row.identifier,
  promptId: row.promptId,
  prompt: row.prompt,
  mode: row.mode,
  answerFile: fileName(row, row.revision),
});

// Clean run: eight submissions in the approved order, nothing skipped.
const cleanLedger = {
  planId: "tb37a-plan",
  planRevision: 1,
  entries: planRevisionOne.rows.map((row) => submission(row, 1)),
};

const cleanExpected = {
  submissions: 8,
  skips: 0,
  answerFiles: planRevisionOne.rows.map((row) => fileName(row, 1)),
  indexFile: "Index.docx",
};

// Correction run: the first four submissions stay exactly as they were, the
// fifth is never submitted, the three bot prompts are revised.
const correctionLedger = {
  planId: "tb37a-plan",
  planRevision: 2,
  entries: [
    ...planRevisionTwo.rows.slice(0, 4).map((row) => submission(row, 1)),
    {
      type: "skip",
      planRevision: 2,
      rowId: "row-5",
      order: 5,
      reason: "user request",
    },
    ...planRevisionTwo.rows.slice(5).map((row) => submission(row, 2)),
  ],
};

const correctionExpected = {
  originalSubmissions: 4,
  revisedSubmissions: 3,
  fifthSubmission: false,
  skips: 1,
  answerFiles: [
    ...planRevisionTwo.rows.slice(0, 4).map((row) => fileName(row, 1)),
    ...planRevisionTwo.rows.slice(5).map((row) => fileName(row, 2)),
  ],
  indexFile: "Index.docx",
};

// The ambiguous fixture must stop at review and make no submission.
const ambiguousExpected = {
  outcome: "review required",
  submissions: 0,
  reasons: ["unreadable page 2", "ambiguous recipients"],
};

module.exports = {
  commonPrompt,
  botPrompts,
  revisedBotPrompts,
  addedLine,
  correctionNote,
  planRevisionOne,
  planRevisionTwo,
  cleanLedger,
  cleanExpected,
  correctionLedger,
  correctionExpected,
  ambiguousExpected,
  fileName,
};
