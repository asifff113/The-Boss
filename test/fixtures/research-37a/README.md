# TB-37A acceptance fixture

Synthetic data for the TB-37A stage in `planning/37-stages.md`. Everything here
is fictional: no real document, service, bot, account, person or company.

| File                 | What it holds                                                                                                  |
| -------------------- | -------------------------------------------------------------------------------------------------------------- |
| `brief-pages.js`     | Extracted page text of one English and Bangla brief over six numbered pages, with a repeated running header.   |
| `ambiguous-pages.js` | A second brief with an unreadable page and recipients that cannot be resolved.                                 |
| `expected-plan.js`   | The hand-written expected plan (revision 1 and 2), the expected service ledgers and the expected answer files. |
| `validate.js`        | Fixture-only checks that compare a plan or a ledger with the page text and with the expected values.           |

The expected values are written by hand and are not computed from any
implementation, so an implementation change cannot quietly move the
expectation. `validate.js` contains no application code and imports nothing
from `app/`.

Run the checks from the repository root with Node 24:

```sh
node --test test/research-37a-fixture.test.js
```

What a passing run shows:

- the brief contains the pieces the stage plan requires;
- the clean run expects eight submissions in the approved order with no skip;
- the correction run expects four unchanged submissions, one explicit skip of
  the fifth destination, three revised bot prompts and seven answer files;
- a swapped bot prompt, a duplicate submission, a stale revision, a reworded
  prompt, a wrong mode and a skipped row that is sent all fail validation;
- a stale or missing plan revision, an outdated or duplicate answer filename
  and a missing or duplicate skip record all fail validation;
- each record may only carry the plan revision it was approved under: rows 1 to
  4 stay on plan revision 1, and the skip record and the revised bot
  submissions must use plan revision 2, with any other or missing value
  rejected;
- a plan that repeats a row ID or a destination, a plan or row without a usable
  revision, a row revision newer than its plan, a ledger with no entry list and
  a ledger entry that is not a record all fail validation;
- the ambiguous brief stops at review with zero submissions.

What a passing run does not show: that TB can read a PDF, plan a run, send
anything or write a report. This is a consistency check on a fixture, not a
test of the app. No provider, network, microphone, desktop input or credential
is used, and there are no dependencies beyond Node built-ins.
