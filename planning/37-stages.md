# TB-37 · Multi-service research delivery plan

[Full requirements and acceptance tests](37.md) · [Task index](README.md)

**Example outcome** — Select one PDF, approve a plan, and get five general reports plus three specialist bot reports, their requested original downloads and a linked Word index in one folder. A side conversation changes nothing. A correction affects only the chosen rows. A crash after a send must not cause a blind resend.

Pick one stage per assignment. The stage limits what to change. The full requirements define the end result. These are proposed module boundaries. Inspect existing code before introducing files.

| Stage | Lead | Requires | Scope and evidence |
| --- | --- | --- | --- |
| 37A | P | Ready | Create synthetic page text, a separate expected plan and expected service ledger under test/. No app changes. See below. |
| 37B | C | 37A and the recovery design from [06](06.md) | Define project ID, immutable row revision, dependency and transition rules for submitted, uncertain, collected and verified states. Test crash decisions, stale events and cancellation. Document the minimal contract for other workers. |
| 37C | B | 37B | Parse a synthetic PDF into a reviewable plan with exact source spans. Check scans, exclusions, placeholders and recipient boundaries. Preview makes zero submissions. Follow the design process for the editable table. |
| 37D | P | 37B | Produce genuine DOCX reports and a linked index in a disposable directory from fictional answers. Reopen and compare headings, tables, last paragraph, links and filenames. Export failure never causes another send. Review any proposed dependency before installation. |
| 37E | A | 37B and [06](06.md) | Build the sequential runner using a fake provider and an independent receipt ledger. Stop, correct, restart and reconcile without duplicates. Test ambiguous sends and waits beyond two hours with a fake clock. |
| 37F | C | 37C, 37D, 37E | Integrate one offline run with actual PDF intake, reviewed plan, eight simulated destinations and verified outputs. Include the seven-submission correction run, an unrelated task and a restart. Preserve unrelated task state. Mark every simulation clearly. |
| 37G | A | 37F | Pilot one explicitly approved provider and account. Verify destination, requested research mode, final response, original attachment and resume. Report assisted steps and unsupported capabilities. Add each remaining provider or bot in a separate change. |
| 37H | B | 37F and [03](03.md) | Add voice and typed corrections through the existing gate. Show changed rows before dispatch. Test unrelated work, side talk, Stop listening versus Pause research and late answers. |
| 37I | Independent reviewer | 37F and 37H for simulation, 37G per live destination | Verify outputs against the independent ledger on a disposable hosted desktop. Record elapsed time, head SHA, failures and interventions for the 90-minute soak. Report simulated, manual and verified live coverage separately. |

## 37A acceptance fixture

Use one English and Bangla brief split across numbered pages. Include a common prompt spanning two pages, a quoted example to exclude, a forbidden topic, and three bot-specific prompts in a table. Use fictional bot identifiers. Preserve exact prompt text including punctuation and newlines. Add a separate ambiguous or unreadable example whose expected result is review required.

- The baseline ledger in order has Qwen, Claude, ChatGPT, Gemini, Grok, then bots A, B and C. The first five receive only the common prompt. Each bot receives only its own assigned text. Record the requested mode per row.
- During the fourth job, request a change to the remaining prompts and skip the fifth. Expect four original submissions, no fifth submission, three revised bot prompts, one explicit skip and seven answer files. Preserve the old plan for comparison.
- Keep expected values independent from any implementation under test. Include stable IDs and source pages. Test counts, uniqueness, prompt boundaries and unchanged earlier rows. Show that a swapped bot, duplicate send and stale revision each fail validation. A fixture consistency test cannot establish that TB itself works.

## Ownership

Only the integration lead changes shared routing, persistence wiring and IPC during integration. Other workers return isolated modules or test patches against the agreed contract. Recheck the current base before integrating. Do not use real accounts for fixture tests or place credentials in CI.
