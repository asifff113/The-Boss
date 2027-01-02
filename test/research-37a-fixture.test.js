// TB-37A acceptance fixture tests. They check the synthetic brief, the
// hand-written expected plan and the expected service ledgers against each
// other. They use Node built-ins only and make no network, provider or
// desktop calls. A passing run shows that the fixture is consistent and that
// its validation rejects the wrong plans. It does not show that TB works.
const test = require("node:test");
const assert = require("node:assert/strict");
const brief = require("./fixtures/research-37a/brief-pages");
const ambiguous = require("./fixtures/research-37a/ambiguous-pages");
const expected = require("./fixtures/research-37a/expected-plan");
const {
  extractedCommonPrompt,
  quotedExample,
  tableRows,
  checkPlan,
  checkLedger,
  checkReviewRequired,
} = require("./fixtures/research-37a/validate");

const clone = (value) => structuredClone(value);

test("the synthetic brief has the pieces the stage plan requires", () => {
  assert.equal(brief.pages.length, brief.totalPages);
  assert.deepEqual(
    brief.pages.map((page) => page.page),
    [1, 2, 3, 4, 5, 6],
  );
  const text = brief.pages.map((page) => page.body).join("\n");
  // English and Bangla text.
  assert.match(text, /Compare three fictional ferry electrification options/);
  assert.match(text, /গবেষণার লক্ষ্য/);
  // A repeated running header that an extractor must not treat as content.
  const headers = new Set(brief.pages.map((page) => page.header));
  assert.equal(headers.size, brief.totalPages);
  for (const page of brief.pages)
    assert.equal(page.header, brief.header(page.page));
  // A prompt that crosses a page break, a quoted example and a forbidden topic.
  assert.match(
    text,
    /State one recommendation and list the two strongest risks\./,
  );
  assert.match(text, /"Example only: summarise last year/);
  assert.match(
    text,
    /Do not name real people, real companies or real vessels\./,
  );
  // A destination table with five services and a table with three bot prompts.
  assert.equal(tableRows(brief, 4).length, 6);
  assert.equal(tableRows(brief, 5).length, 4);
});

test("the common prompt is the exact text across pages 2 and 3", () => {
  assert.equal(extractedCommonPrompt(brief), expected.commonPrompt);
  assert.ok(expected.commonPrompt.includes("\n"));
  assert.ok(!expected.commonPrompt.includes("3. Common prompt"));
  assert.ok(!expected.commonPrompt.includes("Quoted example"));
  assert.equal(
    quotedExample(brief),
    "Example only: summarise last year's fictional ferry report in three lines.",
  );
  for (const row of expected.planRevisionOne.rows.filter(
    (r) => r.kind === "service",
  ))
    assert.equal(row.prompt, extractedCommonPrompt(brief));
});

test("the approved plan is eight rows in order with separate bot prompts", () => {
  assert.deepEqual(checkPlan(brief, expected.planRevisionOne), []);
  const rows = expected.planRevisionOne.rows;
  assert.deepEqual(
    rows.map((row) => row.label),
    ["Qwen", "Claude", "ChatGPT", "Gemini", "Grok", "Bot A", "Bot B", "Bot C"],
  );
  assert.deepEqual(
    rows.map((row) => row.mode),
    [
      "Deep Research",
      "Deep Research",
      "Deep Research",
      "Deep Research",
      "Search",
      "Deep Research",
      "Search",
      "Chat",
    ],
  );
  const services = rows.filter((row) => row.kind === "service");
  assert.equal(services.length, 5);
  for (const row of services) assert.equal(row.prompt, expected.commonPrompt);
  const bots = rows.filter((row) => row.kind === "bot");
  assert.equal(new Set(bots.map((row) => row.prompt)).size, 3);
  for (const row of bots) assert.notEqual(row.prompt, expected.commonPrompt);
  assert.equal(new Set(rows.map((row) => row.rowId)).size, 8);
  assert.equal(new Set(rows.map((row) => row.promptId)).size, 4);
});

test("the clean run expects eight submissions, no skip and eight answer files", () => {
  const result = checkLedger(expected.planRevisionOne, expected.cleanLedger);
  assert.deepEqual(result.problems, []);
  assert.equal(result.submissions, expected.cleanExpected.submissions);
  assert.equal(result.submissions, 8);
  assert.equal(result.skips, expected.cleanExpected.skips);
  assert.equal(result.skips, 0);
  assert.deepEqual(
    expected.cleanLedger.entries.map((entry) => entry.answerFile),
    expected.cleanExpected.answerFiles,
  );
  assert.equal(new Set(expected.cleanExpected.answerFiles).size, 8);
  assert.equal(expected.cleanExpected.indexFile, "Index.docx");
  assert.deepEqual(
    expected.cleanLedger.entries.map((entry) => entry.identifier),
    [
      "qwen",
      "claude",
      "chatgpt",
      "gemini",
      "grok",
      "bot-northwind",
      "bot-tidewater",
      "bot-lantern",
    ],
  );
});

test("the correction run keeps four submissions, skips the fifth and revises three", () => {
  const result = checkLedger(
    expected.planRevisionTwo,
    expected.correctionLedger,
  );
  assert.deepEqual(result.problems, []);
  assert.equal(result.submissions, 7);
  assert.equal(result.skips, 1);
  assert.equal(expected.correctionExpected.originalSubmissions, 4);
  assert.equal(expected.correctionExpected.revisedSubmissions, 3);
  assert.equal(expected.correctionExpected.fifthSubmission, false);
  assert.equal(expected.correctionExpected.answerFiles.length, 7);

  const entries = expected.correctionLedger.entries;
  // No fifth submission and one explicit skip for it.
  assert.equal(entries.filter((entry) => entry.rowId === "row-5").length, 1);
  const skip = entries.find((entry) => entry.type === "skip");
  assert.equal(skip.rowId, "row-5");
  assert.equal(skip.order, 5);
  // The first four submissions are byte-identical to the clean run.
  const clean = expected.cleanLedger.entries;
  for (let index = 0; index < 4; index += 1)
    assert.deepEqual(entries[index], clean[index]);
  // The three bot submissions use revision 2 text that only adds the line.
  const revised = entries.filter((entry) => entry.rowRevision === 2);
  assert.equal(revised.length, 3);
  for (const entry of revised) {
    assert.equal(entry.planRevision, 2);
    const original = expected.planRevisionOne.rows.find(
      (row) => row.rowId === entry.rowId,
    );
    assert.equal(entry.prompt, `${original.prompt}\n${expected.addedLine}`);
    assert.equal(
      entry.prompt.split("\n").length,
      original.prompt.split("\n").length + 1,
    );
  }
  // The old plan is kept for comparison and the new plan supersedes it.
  assert.equal(
    expected.planRevisionTwo.supersedes,
    expected.planRevisionOne.revision,
  );
  assert.equal(expected.planRevisionOne.revision, 1);
  assert.equal(expected.planRevisionTwo.revision, 2);
  // No stale result overwrites a revised one: answer files carry the revision.
  assert.equal(new Set(expected.correctionExpected.answerFiles).size, 7);
});

test("a swapped bot prompt fails validation", () => {
  const plan = clone(expected.planRevisionOne);
  const [botA, botB] = [plan.rows[5], plan.rows[6]];
  [botA.prompt, botB.prompt] = [botB.prompt, botA.prompt];
  const problems = checkPlan(brief, plan);
  assert.ok(problems.some((problem) => /Bot A|row-6/.test(problem)));
  assert.ok(problems.some((problem) => /Bot B|row-7/.test(problem)));

  const ledger = clone(expected.cleanLedger);
  [ledger.entries[5].prompt, ledger.entries[6].prompt] = [
    ledger.entries[6].prompt,
    ledger.entries[5].prompt,
  ];
  const result = checkLedger(expected.planRevisionOne, ledger);
  assert.ok(
    result.problems.some((problem) => /different prompt/.test(problem)),
  );

  const sent = clone(expected.cleanLedger);
  sent.entries[5].identifier = "bot-tidewater";
  const wrongDestination = checkLedger(expected.planRevisionOne, sent);
  assert.ok(
    wrongDestination.problems.some((problem) => /sent to/.test(problem)),
  );

  // A bot that receives the common prompt breaks the prompt boundary.
  const shared = clone(expected.planRevisionOne);
  shared.rows[5].prompt = expected.commonPrompt;
  const boundary = checkPlan(brief, shared);
  assert.ok(
    boundary.some((problem) =>
      /must not carry the common prompt/.test(problem),
    ),
  );
});

test("a duplicate submission fails validation", () => {
  const ledger = clone(expected.cleanLedger);
  ledger.entries.splice(6, 0, clone(ledger.entries[5]));
  const result = checkLedger(expected.planRevisionOne, ledger);
  assert.ok(
    result.problems.some((problem) => /submitted more than once/.test(problem)),
  );

  // The correction run must not resend a completed row under the new plan.
  const corrected = clone(expected.correctionLedger);
  corrected.entries.push(clone(corrected.entries[0]));
  const again = checkLedger(expected.planRevisionTwo, corrected);
  assert.ok(
    again.problems.some((problem) =>
      /more than once|out of order/.test(problem),
    ),
  );
});

test("a stale revision fails validation", () => {
  // The revision 1 ledger is stale once the plan moves to revision 2.
  const stale = checkLedger(expected.planRevisionTwo, expected.cleanLedger);
  assert.ok(
    stale.problems.some((problem) => /stale revision|older plan/.test(problem)),
  );

  // A bot submission that still carries revision 1 text is rejected.
  const ledger = clone(expected.correctionLedger);
  const bot = ledger.entries.find((entry) => entry.rowId === "row-6");
  bot.prompt = expected.botPrompts["prompt-bot-a"];
  bot.rowRevision = 1;
  const result = checkLedger(expected.planRevisionTwo, ledger);
  assert.ok(result.problems.some((problem) => /stale revision/.test(problem)));
  assert.ok(
    result.problems.some((problem) => /different prompt/.test(problem)),
  );

  // A submission that claims a plan revision the plan never reached is rejected.
  const futurePlan = clone(expected.correctionLedger);
  futurePlan.entries[5].planRevision = 3;
  const future = checkLedger(expected.planRevisionTwo, futurePlan);
  assert.ok(future.problems.some((problem) => /plan revision 3/.test(problem)));
});

test("a changed prompt, a wrong mode or a skipped row that is sent fails validation", () => {
  const reworded = clone(expected.planRevisionOne);
  reworded.rows[0].prompt = reworded.rows[0].prompt.replace(
    "two strongest",
    "three strongest",
  );
  assert.ok(
    checkPlan(brief, reworded).some((problem) =>
      /exact common prompt/.test(problem),
    ),
  );

  const wrongMode = clone(expected.planRevisionOne);
  wrongMode.rows[4].mode = "Deep Research";
  assert.ok(
    checkPlan(brief, wrongMode).some((problem) => /mode/.test(problem)),
  );

  const sentAnyway = clone(expected.correctionLedger);
  const skipIndex = sentAnyway.entries.findIndex(
    (entry) => entry.type === "skip",
  );
  sentAnyway.entries.splice(skipIndex, 1, {
    type: "submission",
    planRevision: 2,
    rowId: "row-5",
    order: 5,
    rowRevision: 1,
    identifier: "grok",
    promptId: "prompt-common",
    prompt: expected.commonPrompt,
    mode: "Search",
    answerFile: expected.fileName(expected.planRevisionOne.rows[4], 1),
  });
  const result = checkLedger(expected.planRevisionTwo, sentAnyway);
  assert.ok(
    result.problems.some((problem) =>
      /submitted although the plan skips it/.test(problem),
    ),
  );

  const missing = clone(expected.cleanLedger);
  missing.entries.splice(3, 1);
  assert.ok(
    checkLedger(expected.planRevisionOne, missing).problems.some((problem) =>
      /has no submission/.test(problem),
    ),
  );

  const outOfOrder = clone(expected.cleanLedger);
  [outOfOrder.entries[1], outOfOrder.entries[2]] = [
    outOfOrder.entries[2],
    outOfOrder.entries[1],
  ];
  assert.ok(
    checkLedger(expected.planRevisionOne, outOfOrder).problems.some((problem) =>
      /out of order/.test(problem),
    ),
  );
});

test("the second brief stops at review and submits nothing", () => {
  assert.deepEqual(
    checkReviewRequired(ambiguous, expected.ambiguousExpected),
    [],
  );
  assert.equal(expected.ambiguousExpected.outcome, "review required");
  assert.equal(expected.ambiguousExpected.submissions, 0);
  const unreadable = ambiguous.pages.filter((page) => page.unreadable);
  assert.deepEqual(
    unreadable.map((page) => page.page),
    [2],
  );
  assert.equal(unreadable[0].body, "");
  assert.ok(
    expected.ambiguousExpected.reasons.some((reason) =>
      reason.includes("page 2"),
    ),
  );
  assert.ok(
    expected.ambiguousExpected.reasons.some((reason) =>
      reason.includes("ambiguous"),
    ),
  );
  // A review outcome that claimed a submission would be rejected.
  const claiming = { ...expected.ambiguousExpected, submissions: 1 };
  assert.ok(checkReviewRequired(ambiguous, claiming).length > 0);
});

test("the fixture uses no provider, account or app module", () => {
  const sources = [
    require("./fixtures/research-37a/brief-pages"),
    require("./fixtures/research-37a/ambiguous-pages"),
    require("./fixtures/research-37a/expected-plan"),
  ];
  for (const source of sources) assert.equal(typeof source, "object");
  const text = JSON.stringify(sources);
  for (const forbidden of ["api_key", "Bearer", "@gmail", "password", "token"])
    assert.ok(!text.includes(forbidden), `fixture mentions ${forbidden}`);
});

test("a stale plan revision fails validation", () => {
  // The ledger still names revision 1 while the plan is at revision 2.
  const ledger = clone(expected.correctionLedger);
  ledger.planRevision = 1;
  const result = checkLedger(expected.planRevisionTwo, ledger);
  assert.ok(
    result.problems.some((problem) =>
      /ledger is for stale revision 1/.test(problem),
    ),
  );
});

test("a missing plan revision fails validation", () => {
  const ledger = clone(expected.cleanLedger);
  delete ledger.planRevision;
  assert.ok(
    checkLedger(expected.planRevisionOne, ledger).problems.some((problem) =>
      /ledger has no plan revision/.test(problem),
    ),
  );

  const entry = clone(expected.cleanLedger);
  delete entry.entries[0].planRevision;
  assert.ok(
    checkLedger(expected.planRevisionOne, entry).problems.some((problem) =>
      /row-1 submission has no plan revision/.test(problem),
    ),
  );

  const plan = clone(expected.planRevisionOne);
  delete plan.revision;
  assert.ok(
    checkLedger(plan, expected.cleanLedger).problems.some((problem) =>
      /plan has no plan revision/.test(problem),
    ),
  );
});

test("an outdated answer filename fails validation", () => {
  // A revised bot row whose answer file still carries the revision 1 name.
  const ledger = clone(expected.correctionLedger);
  const bot = ledger.entries.find((entry) => entry.rowId === "row-6");
  bot.answerFile = expected.fileName(expected.planRevisionOne.rows[5], 1);
  const result = checkLedger(expected.planRevisionTwo, ledger);
  assert.ok(
    result.problems.some((problem) =>
      /row-6 answer file 06-bot-northwind-r1\.docx is not 06-bot-northwind-r2\.docx/.test(
        problem,
      ),
    ),
  );
});

test("a duplicate answer filename fails validation", () => {
  const ledger = clone(expected.cleanLedger);
  ledger.entries[1].answerFile = ledger.entries[0].answerFile;
  const result = checkLedger(expected.planRevisionOne, ledger);
  assert.ok(
    result.problems.some((problem) =>
      /row-2 answer file 01-qwen-r1\.docx is used more than once/.test(problem),
    ),
  );
});

test("a missing skip record fails validation", () => {
  // The plan skips row-5 but the ledger records nothing for it.
  const ledger = clone(expected.correctionLedger);
  const index = ledger.entries.findIndex((entry) => entry.type === "skip");
  ledger.entries.splice(index, 1);
  const result = checkLedger(expected.planRevisionTwo, ledger);
  assert.ok(
    result.problems.some((problem) =>
      /row-5 is skipped in the plan but has no skip record/.test(problem),
    ),
  );
});

test("a duplicate skip record fails validation", () => {
  const ledger = clone(expected.correctionLedger);
  const skip = clone(ledger.entries.find((entry) => entry.type === "skip"));
  ledger.entries.push(skip);
  const result = checkLedger(expected.planRevisionTwo, ledger);
  assert.ok(
    result.problems.some((problem) =>
      /row-5 is skipped more than once/.test(problem),
    ),
  );
  assert.equal(result.skips, 2);
});

test("a revised bot submission must use plan revision 2", () => {
  // Row 6 was revised by the correction, so its submission cannot be filed
  // under the plan revision the correction superseded.
  const ledger = clone(expected.correctionLedger);
  const bot = ledger.entries.find((entry) => entry.rowId === "row-6");
  bot.planRevision = 1;
  const result = checkLedger(expected.planRevisionTwo, ledger);
  assert.ok(
    result.problems.some((problem) =>
      /row-6 submission uses plan revision 1, but row-6 was approved under plan revision 2/.test(
        problem,
      ),
    ),
    `expected a plan revision binding problem, got ${JSON.stringify(result.problems)}`,
  );
});

test("an original submission must retain plan revision 1", () => {
  // Rows 1 to 4 were not changed by the correction, so they stay under the
  // plan revision they were approved under.
  const ledger = clone(expected.correctionLedger);
  const original = ledger.entries.find((entry) => entry.rowId === "row-1");
  original.planRevision = 2;
  const result = checkLedger(expected.planRevisionTwo, ledger);
  assert.ok(
    result.problems.some((problem) =>
      /row-1 submission uses plan revision 2, but row-1 was approved under plan revision 1/.test(
        problem,
      ),
    ),
    `expected a plan revision binding problem, got ${JSON.stringify(result.problems)}`,
  );
});

test("a skip record must use plan revision 2", () => {
  const ledger = clone(expected.correctionLedger);
  const skip = ledger.entries.find((entry) => entry.type === "skip");
  skip.planRevision = 1;
  const result = checkLedger(expected.planRevisionTwo, ledger);
  assert.ok(
    result.problems.some((problem) =>
      /row-5 skip record uses plan revision 1, plan is revision 2/.test(
        problem,
      ),
    ),
    `expected a skip plan revision problem, got ${JSON.stringify(result.problems)}`,
  );
});

test("a skip record must not use a plan revision the plan never reached", () => {
  const ledger = clone(expected.correctionLedger);
  const skip = ledger.entries.find((entry) => entry.type === "skip");
  skip.planRevision = 3;
  const result = checkLedger(expected.planRevisionTwo, ledger);
  assert.ok(
    result.problems.some((problem) =>
      /row-5 skip record uses plan revision 3, plan is revision 2/.test(
        problem,
      ),
    ),
    `expected a skip plan revision problem, got ${JSON.stringify(result.problems)}`,
  );
});

test("a skip record without a plan revision fails validation", () => {
  const ledger = clone(expected.correctionLedger);
  const skip = ledger.entries.find((entry) => entry.type === "skip");
  delete skip.planRevision;
  const result = checkLedger(expected.planRevisionTwo, ledger);
  assert.ok(
    result.problems.some((problem) =>
      /row-5 skip record has no plan revision/.test(problem),
    ),
    `expected a missing skip plan revision problem, got ${JSON.stringify(result.problems)}`,
  );
});

test("a plan that repeats a row ID fails validation", () => {
  const plan = clone(expected.planRevisionOne);
  plan.rows[7].rowId = "row-6";
  assert.ok(
    checkPlan(brief, plan).some((problem) =>
      /row-6 is used by more than one row/.test(problem),
    ),
  );
  assert.ok(
    checkLedger(plan, expected.cleanLedger).problems.some((problem) =>
      /the plan repeats a row ID/.test(problem),
    ),
  );
});

test("a plan that repeats a destination fails validation", () => {
  const plan = clone(expected.planRevisionOne);
  plan.rows[7].identifier = "bot-northwind";
  assert.ok(
    checkPlan(brief, plan).some((problem) =>
      /bot-northwind is used by more than one row/.test(problem),
    ),
  );
});

test("a plan revision must be present on the plan itself", () => {
  const plan = clone(expected.planRevisionOne);
  delete plan.revision;
  assert.ok(
    checkPlan(brief, plan).some((problem) =>
      /plan has no plan revision/.test(problem),
    ),
  );
});

test("a row revision must be a whole number from one upwards", () => {
  const missing = clone(expected.planRevisionOne);
  delete missing.rows[0].revision;
  assert.ok(
    checkPlan(brief, missing).some((problem) =>
      /row-1 has no row revision/.test(problem),
    ),
  );

  const zero = clone(expected.planRevisionOne);
  zero.rows[0].revision = 0;
  assert.ok(
    checkPlan(brief, zero).some((problem) =>
      /row-1 has no row revision/.test(problem),
    ),
  );

  const fractional = clone(expected.planRevisionOne);
  fractional.rows[0].revision = 1.5;
  assert.ok(
    checkPlan(brief, fractional).some((problem) =>
      /row-1 has no row revision/.test(problem),
    ),
  );
});

test("a row revision newer than the plan fails validation", () => {
  const plan = clone(expected.planRevisionOne);
  plan.rows[0].revision = 2;
  assert.ok(
    checkPlan(brief, plan).some((problem) =>
      /row-1 uses row revision 2, but the plan is revision 1/.test(problem),
    ),
  );
});

test("a ledger with no entry list or a broken entry fails validation", () => {
  const noList = { planId: "tb37a-plan", planRevision: 1 };
  assert.ok(
    checkLedger(expected.planRevisionOne, noList).problems.some((problem) =>
      /ledger has no entry list/.test(problem),
    ),
  );

  const broken = clone(expected.cleanLedger);
  broken.entries.push(null);
  const result = checkLedger(expected.planRevisionOne, broken);
  assert.ok(
    result.problems.some((problem) =>
      /ledger contains an entry that is not a record/.test(problem),
    ),
  );
  assert.equal(result.submissions, 8);
});

test("a plan with no row list fails validation", () => {
  assert.ok(
    checkPlan(brief, { revision: 1 }).some((problem) =>
      /plan has no row list/.test(problem),
    ),
  );
  const ledger = checkLedger({ revision: 1 }, expected.cleanLedger);
  assert.ok(
    ledger.problems.some((problem) => /plan has no row list/.test(problem)),
  );
  assert.equal(ledger.submissions, 0);
});
