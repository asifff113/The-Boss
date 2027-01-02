// TB-37A acceptance fixture: checks a plan or a service ledger against the
// synthetic brief. This is fixture tooling for the acceptance test only. It is
// not part of the app and it does not prove that TB works. The expected values
// in expected-plan.js are hand-written, so this file only compares them with
// the page text and with each other.

// The exact text a local extractor would return for the common prompt: the
// body of page 2 after its heading plus the opening lines of page 3 up to the
// next numbered section, joined with the newline that the page break stands
// for. The running header is not part of it.
const pageBody = (brief, page) =>
  brief.pages.find((entry) => entry.page === page).body;

const extractedCommonPrompt = (brief) => {
  const first = pageBody(brief, 2).split("\n").slice(1).join("\n");
  const lines = pageBody(brief, 3).split("\n");
  const stop = lines.findIndex((line) => /^\d+\. /.test(line));
  const second = (stop === -1 ? lines : lines.slice(0, stop)).join("\n");
  return `${first}\n${second}`;
};

const quotedExample = (brief) => {
  const line = pageBody(brief, 3)
    .split("\n")
    .find((text) => text.startsWith('"Example only:'));
  if (!line) throw new Error("the brief has no quoted example");
  return line.slice(1, -1);
};

const fail = (list, message) => list.push(message);

// A plan revision is only usable when it is a whole number from 1 upwards.
// Anything missing, null or not a number is not a revision at all.
const hasPlanRevision = (value) => Number.isInteger(value) && value >= 1;

// The plan revision a submission may be filed under is fixed by the row
// revision the plan approved. A row revision introduced by this plan revision
// is filed under this plan revision; a row the correction left unchanged stays
// under the earlier plan revision it was approved under. For the correction
// fixture this binds rows 1 to 4 to plan revision 1 and the revised bot rows
// to plan revision 2.
const approvedPlanRevision = (plan, row) =>
  row.revision === plan.revision ? plan.revision : row.revision;

const tableRows = (brief, page) =>
  pageBody(brief, page)
    .split("\n")
    .filter((line) => line.startsWith("|") && !line.includes("---"))
    .map((line) =>
      line
        .split("|")
        .slice(1, -1)
        .map((cell) => cell.trim()),
    );

// Checks the plan against the page text: exact prompt wording, source pages,
// order, requested mode, and that nothing excluded or forbidden is included.
function checkPlan(brief, plan) {
  const found = [];
  if (!hasPlanRevision(plan.revision)) fail(found, "plan has no plan revision");
  if (!Array.isArray(plan.rows)) {
    fail(found, "plan has no row list");
    return found;
  }
  if (plan.rows.length !== 8)
    fail(found, `expected 8 rows, got ${plan.rows.length}`);

  const order = plan.rows.map((row) => row.identifier);
  const expectedOrder = [
    "qwen",
    "claude",
    "chatgpt",
    "gemini",
    "grok",
    "bot-northwind",
    "bot-tidewater",
    "bot-lantern",
  ];
  if (order.join(",") !== expectedOrder.join(","))
    fail(found, `row order ${order.join(",")} is not the approved order`);

  const common = extractedCommonPrompt(brief);
  const example = quotedExample(brief);
  const services = tableRows(brief, 4).slice(1);
  const bots = tableRows(brief, 5).slice(1);
  const rowIds = new Set();
  const identifiers = new Set();

  for (const row of plan.rows) {
    if (!row.rowId || !row.promptId)
      fail(found, `row ${row.order} has no stable ID`);
    if (rowIds.has(row.rowId))
      fail(found, `${row.rowId} is used by more than one row`);
    rowIds.add(row.rowId);
    if (identifiers.has(row.identifier))
      fail(found, `${row.identifier} is used by more than one row`);
    identifiers.add(row.identifier);
    // A row revision must be a whole number from 1 upwards and can never be
    // newer than the plan revision that carries it.
    if (!hasPlanRevision(row.revision))
      fail(found, `${row.rowId} has no row revision`);
    else if (hasPlanRevision(plan.revision) && row.revision > plan.revision)
      fail(
        found,
        `${row.rowId} uses row revision ${row.revision}, but the plan is revision ${plan.revision}`,
      );
    if (row.prompt.includes(example))
      fail(found, `row ${row.rowId} includes the quoted example`);
    if (/real (people|companies|vessels)/i.test(row.prompt))
      fail(found, `row ${row.rowId} includes the forbidden topic`);

    if (row.kind === "service") {
      if (row.prompt !== common)
        fail(found, `row ${row.rowId} prompt is not the exact common prompt`);
      if (row.sourcePages.join(",") !== "2,3")
        fail(found, `row ${row.rowId} must cite pages 2 and 3`);
      const line = services.find((cells) => cells[1] === row.label);
      if (!line)
        fail(found, `row ${row.rowId} names a service outside the table`);
      else if (line[2] !== row.mode)
        fail(found, `row ${row.rowId} mode ${row.mode} is not ${line[2]}`);
    } else {
      const line = bots.find((cells) => cells[1] === row.identifier);
      if (!line) fail(found, `row ${row.rowId} names a bot outside the table`);
      else {
        if (line[3] !== row.prompt)
          fail(found, `row ${row.rowId} prompt is not the exact bot prompt`);
        if (line[2] !== row.mode)
          fail(found, `row ${row.rowId} mode ${row.mode} is not ${line[2]}`);
      }
      if (row.sourcePages.join(",") !== "5")
        fail(found, `row ${row.rowId} must cite page 5`);
      if (row.prompt.includes(common))
        fail(found, `row ${row.rowId} must not carry the common prompt`);
    }
  }

  const botTexts = plan.rows
    .filter((row) => row.kind === "bot")
    .map((row) => row.prompt);
  if (new Set(botTexts).size !== botTexts.length)
    fail(found, "two bots share one prompt text");
  return found;
}

// Checks a service ledger against one plan revision: counts, order, prompt
// boundaries, duplicates, skipped rows and stale revisions.
function checkLedger(plan, ledger) {
  const found = [];
  if (!Array.isArray(ledger.entries)) fail(found, "ledger has no entry list");
  if (!Array.isArray(plan.rows)) {
    fail(found, "plan has no row list");
    return { problems: found, submissions: 0, skips: 0 };
  }
  const rowsById = new Map(plan.rows.map((row) => [row.rowId, row]));
  if (rowsById.size !== plan.rows.length)
    fail(found, "the plan repeats a row ID");
  const seen = new Set();
  let submissions = 0;
  let skips = 0;

  if (!hasPlanRevision(plan.revision)) fail(found, "plan has no plan revision");
  if (ledger.planId !== plan.planId)
    fail(found, "ledger belongs to another plan");
  if (!hasPlanRevision(ledger.planRevision))
    fail(found, "ledger has no plan revision");
  else if (ledger.planRevision < plan.revision)
    fail(
      found,
      `ledger is for stale revision ${ledger.planRevision}, plan is revision ${plan.revision}`,
    );
  else if (ledger.planRevision > plan.revision)
    fail(
      found,
      `ledger uses plan revision ${ledger.planRevision}, plan is revision ${plan.revision}`,
    );

  let previousOrder = 0;
  const skipped = new Set();
  const answerFiles = new Set();
  for (const entry of Array.isArray(ledger.entries) ? ledger.entries : []) {
    if (!entry || typeof entry !== "object") {
      fail(found, "ledger contains an entry that is not a record");
      continue;
    }
    const row = rowsById.get(entry.rowId);
    if (!row) {
      fail(found, `${entry.rowId} is not in the plan`);
      continue;
    }
    if (entry.order !== row.order)
      fail(found, `${entry.rowId} is recorded at order ${entry.order}`);
    if (entry.order < previousOrder)
      fail(found, `${entry.rowId} is out of order`);
    previousOrder = entry.order;

    if (entry.type === "skip") {
      skips += 1;
      if (skipped.has(entry.rowId))
        fail(found, `${entry.rowId} is skipped more than once`);
      skipped.add(entry.rowId);
      if (row.status !== "skipped")
        fail(found, `${entry.rowId} is skipped without a skipped plan row`);
      // A skip is recorded under the plan revision that asked for it, so it
      // must name that revision and nothing else.
      if (!hasPlanRevision(entry.planRevision))
        fail(found, `${entry.rowId} skip record has no plan revision`);
      else if (entry.planRevision !== plan.revision)
        fail(
          found,
          `${entry.rowId} skip record uses plan revision ${entry.planRevision}, plan is revision ${plan.revision}`,
        );
      continue;
    }
    if (entry.type !== "submission") {
      fail(found, `${entry.rowId} has an unknown entry type ${entry.type}`);
      continue;
    }
    submissions += 1;
    if (row.status === "skipped")
      fail(found, `${entry.rowId} was submitted although the plan skips it`);

    const key = `${entry.rowId}@${entry.rowRevision}`;
    if (seen.has(key)) fail(found, `${key} is submitted more than once`);
    seen.add(key);

    if (!hasPlanRevision(entry.planRevision))
      fail(found, `${entry.rowId} submission has no plan revision`);
    else if (
      hasPlanRevision(plan.revision) &&
      entry.planRevision !== approvedPlanRevision(plan, row)
    )
      fail(
        found,
        `${entry.rowId} submission uses plan revision ${entry.planRevision}, but ${entry.rowId} was approved under plan revision ${approvedPlanRevision(plan, row)}`,
      );
    if (entry.rowRevision !== row.revision)
      fail(
        found,
        `${entry.rowId} submission uses stale revision ${entry.rowRevision}, plan has ${row.revision}`,
      );
    // A row that the correction did not change keeps the plan revision it was
    // approved under. A revision the plan has not reached cannot exist.
    if (entry.identifier !== row.identifier)
      fail(found, `${entry.rowId} was sent to ${entry.identifier}`);
    if (entry.prompt !== row.prompt)
      fail(found, `${entry.rowId} was sent a different prompt`);
    if (entry.promptId !== row.promptId)
      fail(found, `${entry.rowId} was sent prompt ${entry.promptId}`);
    if (entry.mode !== row.mode)
      fail(found, `${entry.rowId} was sent in mode ${entry.mode}`);

    // The answer file must name the row that produced it and the revision it
    // was produced under, so a stale answer cannot overwrite a revised one and
    // two rows cannot write over each other.
    const expectedFile = `${String(row.order).padStart(2, "0")}-${row.identifier}-r${entry.rowRevision}.docx`;
    if (entry.answerFile !== expectedFile)
      fail(
        found,
        `${entry.rowId} answer file ${entry.answerFile} is not ${expectedFile}`,
      );
    if (answerFiles.has(entry.answerFile))
      fail(
        found,
        `${entry.rowId} answer file ${entry.answerFile} is used more than once`,
      );
    answerFiles.add(entry.answerFile);
  }

  for (const row of plan.rows) {
    if (row.status === "skipped") {
      if (!skipped.has(row.rowId))
        fail(
          found,
          `${row.rowId} is skipped in the plan but has no skip record`,
        );
      continue;
    }
    if (!seen.has(`${row.rowId}@${row.revision}`))
      fail(found, `${row.rowId} has no submission`);
  }
  return { problems: found, submissions, skips };
}

// A plan that must stop at review cannot produce any submission.
function checkReviewRequired(brief, expected) {
  const found = [];
  const unreadable = brief.pages.filter((page) => page.unreadable);
  if (unreadable.length === 0) fail(found, "the brief has no unreadable page");
  if (expected.outcome !== "review required")
    fail(found, "the expected outcome is not review required");
  if (expected.submissions !== 0) fail(found, "a review outcome cannot submit");
  for (const page of unreadable) {
    if (
      !expected.reasons.some((reason) => reason.includes(`page ${page.page}`))
    )
      fail(found, `unreadable page ${page.page} is not reported`);
  }
  const body = brief.pages.map((page) => page.body).join("\n");
  if (!/whichever is free/.test(body))
    fail(found, "the brief has no ambiguous recipient");
  if (!expected.reasons.some((reason) => reason.includes("ambiguous")))
    fail(found, "the ambiguous recipient is not reported");
  return found;
}

module.exports = {
  extractedCommonPrompt,
  quotedExample,
  tableRows,
  checkPlan,
  checkLedger,
  checkReviewRequired,
};
