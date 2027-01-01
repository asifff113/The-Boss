# TB development assignments

## Pick up one assignment

Give each worker its own link below. Use the same role when switching models on a machine. The two Antigravity workers need different numbers. Reviewers inspect changes without editing the implementation. The pages hold the assignment order. Check [live PRs](https://github.com/asifff113/The-Boss/pulls) and the latest checkpoint for progress.

| Worker | Open this page | First task |
| --- | --- | --- |
| Antigravity 1 | [A · Shared CI](workers/antigravity-1.md) | TB-01 |
| Antigravity 2 | [B · Continuous voice](workers/antigravity-2.md) | TB-03 |
| Puku AI | [P · Research test cases](workers/puku-ai.md) | TB-37A |
| Claude | [C · Recovery design review](workers/claude.md) | TB-06 review |
| ChatGPT 1 | [R1 · Independent workflow review](workers/chatgpt-1.md) | TB-02 review |
| ChatGPT 2 | [R2 · Independent research verification](workers/chatgpt-2.md) | TB-37A review |

Read planning files on `planning/tb-tasks`. Start implementation from current `main` in a separate branch. Keep one writer per assignment. Use [the full task table](#all-assignments) to check prerequisites. TB-37 is split across [nine stages](37-stages.md). Never assign the entire research feature to several workers at once.

**[Copy the first assignments](handoff.md)** · [Research project stages](37-stages.md) · [Full PDF research requirements](37.md) · [Open pull requests](https://github.com/asifff113/The-Boss/pulls)

The 37 numbered briefs are proposed work. The baseline is [TB 0.9.48 at a60ed52](https://github.com/asifff113/The-Boss/tree/a60ed529bd83658ae7c4b745998601900c0e7c8b). Verify current behavior and PR status before changing anything. The task numbers are stable identifiers, separate from GitHub issue and PR numbers.

## Start here

| Role | First assignment | Deliverable |
| --- | --- | --- |
| A · CI and execution | [01](01.md) | Reproduce and correct one failure shared with main. Start with app or browser commands. |
| B · Desktop and voice | [03](03.md) | Review the existing wake alias PR. Report gaps without duplicating the implementation. |
| P · Fixtures and isolated features | [37A](37-stages.md) | Produce a synthetic research fixture and independent expected results with no provider calls. |
| C · Integration and recovery | [06](06.md) | Review the restart PR for ambiguous sends and define the minimal recovery contract. |
| Independent review | [Review prompt](handoff.md) | Review the exact submitted SHA against the acceptance test. |

The first four assignments have separate scopes. For the next batch, B can finish [02](02.md) after checking the preview author's status. P can take [04](04.md) and [07](07.md) one at a time. C coordinates [05](05.md) and [37B](37-stages.md) after the recovery design. Keep the first real provider separate from the offline end-to-end demo.

## Coordinate across machines

1. Read the brief on this branch. Follow [AGENTS.md](https://github.com/asifff113/The-Boss/blob/main/AGENTS.md) on current main. Check the open PRs, current owners and head SHAs. Work on one assigned slice at a time. Use an isolated branch based on updated main unless preparing a coordinated follow-up to an existing PR.
2. Use a visible draft PR for work in progress when authorized. Include the task ID in its title, for example `[TB-37A] Add fictional research cases`. Search for that ID before starting. If another worker owns it, switch to review or a different assigned slice. Do not edit someone else's branch.
3. Agree on the input and output contract before parallel changes. Reserve shared edits to `app/main.js`, IPC, persistence wiring and dependency manifests for one designated integrator at a time. If the model reaches a limit, leave a checkpoint with the exact branch, SHA, files, tests and next step.
4. Use Node 24, synthetic fixtures and the checks in the repository instructions. Real desktop input belongs only on disposable GitHub-hosted runners. Keep private documents, credentials, microphone data and paid services out of automated tests. Review untrusted changes before running them. Keep existing approvals and checks intact.
5. A second reviewer verifies each consequential change and compares failures with the base. Test reports must identify the SHA. Separate simulated results from genuine app runs. Do not treat missing, cancelled or skipped checks as passes. The maintainer controls merge, release and installation.

## All assignments

The lead is a suggested role. Read the last column as a starting point or a dependency. “Independent” means a separate prototype can start without waiting for the core work. A listed PR may already have changed.

| Task | Goal | Lead | Start or check first |
| --- | --- | --- | --- |
| [01](01.md) | Repair shared CI | A | Start |
| [02](02.md) | Finish preview before merge | B | [Check PR #13](https://github.com/asifff113/The-Boss/pull/13) |
| [03](03.md) | One microphone, both wake spellings | B | [Check PR #14](https://github.com/asifff113/The-Boss/pull/14) |
| [04](04.md) | Measure your real voice problem | P | Start |
| [05](05.md) | Resume a task by name | C | After [06](06.md) design |
| [06](06.md) | Recover verified progress after a crash | C | [Check PR #8](https://github.com/asifff113/The-Boss/pull/8) |
| [07](07.md) | Time the entire request | P | Start |
| [08](08.md) | Work for 90 minutes with evidence | A | [05](05.md) [06](06.md) [15](15.md) |
| [09](09.md) | Tell directed speech from side talk | B | [03](03.md) [04](04.md) |
| [10](10.md) | Handle pauses and corrections | B | [03](03.md) [04](04.md) |
| [11](11.md) | Interrupt a spoken answer naturally | B | [09](09.md) [10](10.md) |
| [12](12.md) | Test model capabilities during setup | P | After [07](07.md) design |
| [13](13.md) | Let text models use the desktop | B | [12](12.md) [15](15.md) |
| [14](14.md) | Work in the background without taking the mouse | C | [05](05.md) [06](06.md) [15](15.md) |
| [15](15.md) | Prove the result instead of guessing | A | After [06](06.md) design |
| [16](16.md) | Turn invoices into a spreadsheet | P | Independent |
| [17](17.md) | Compare sources and write a report | P | Independent |
| [18](18.md) | Remember project preferences | C | [05](05.md) [06](06.md) |
| [19](19.md) | Make common requests feel instant | B | [04](04.md) [07](07.md) |
| [20](20.md) | Restore a working setup | B | [15](15.md) [27](27.md) |
| [21](21.md) | Wait for events and run routines | C | [05](05.md) [06](06.md) |
| [22](22.md) | Teach once, replay many times | B | [02](02.md) [15](15.md) |
| [23](23.md) | Repair a broken routine | B | [02](02.md) [22](22.md) |
| [24](24.md) | Edit selected content with a preview | P | Independent |
| [25](25.md) | Organize a folder reversibly | P | Independent |
| [26](26.md) | Prepare a meeting and follow up | P | Independent |
| [27](27.md) | See across monitors and app types | A | [01](01.md) [15](15.md) |
| [28](28.md) | Choose models by measured results | C | [07](07.md) [12](12.md) [13](13.md) |
| [29](29.md) | Overlap safe preparation with planning | A | [07](07.md) [15](15.md) |
| [30](30.md) | Search past work without recording everything | P | [05](05.md) [18](18.md) |
| [31](31.md) | Diagnose this installation | P | Independent |
| [32](32.md) | Teach me instead of doing it | B | [02](02.md) [15](15.md) |
| [33](33.md) | Connect apps through structured tools | A | [01](01.md) |
| [34](34.md) | Delegate work to another laptop | P | Independent |
| [35](35.md) | Give a task a separate desktop | A | [14](14.md) |
| [36](36.md) | Expand platform coverage with evidence | A | [01](01.md) |
| [37](37.md) | Run a PDF research brief across five AIs and custom bots | C | [Start 37A](37-stages.md) |

## Return this checkpoint

```text
Task and scope
Base SHA, branch, head SHA and PR link
Files changed and any shared interfaces
Tests run, exact results and hosted job links
What remains unverified or blocked
Next smallest step and who owns it
```

Send the next reviewer the brief, diff and evidence. Share full logs only if needed to reproduce a failure.
