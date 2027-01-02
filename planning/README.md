# TB development assignments

**Start here on `planning/tb-tasks`.** Open your worker page and follow its current priority. Check [live PRs](https://github.com/asifff113/The-Boss/pulls) before editing. The table is a work queue, not a live report of who is online.

[All 37 tasks and PRs](status.md) · [Merge rules](merge.md) · [Worker prompt](handoff.md) · [Research stages](37-stages.md) · [PDF research requirements](37.md)

## Current assignments

| Worker | Role | Next step |
|---|---|---|
| [Antigravity 1](workers/antigravity-1.md) | A | Combine [#16](https://github.com/asifff113/The-Boss/pull/16), [#19](https://github.com/asifff113/The-Boss/pull/19) and [#32](https://github.com/asifff113/The-Boss/pull/32) |
| [Antigravity 2](workers/antigravity-2.md) | B | Verify [#14](https://github.com/asifff113/The-Boss/pull/14) and [#15](https://github.com/asifff113/The-Boss/pull/15) together |
| [Puku AI](workers/puku-ai.md) | P | Verify [#18](https://github.com/asifff113/The-Boss/pull/18), then [#25](https://github.com/asifff113/The-Boss/pull/25) and [#49](https://github.com/asifff113/The-Boss/pull/49) |
| [Claude](workers/claude.md) | C | Fix [#35](https://github.com/asifff113/The-Boss/pull/35), then [#21](https://github.com/asifff113/The-Boss/pull/21) and [#26](https://github.com/asifff113/The-Boss/pull/26) |
| [ChatGPT 1](workers/chatgpt-1.md) | R1 | Review the combined CI candidate |
| [ChatGPT 2](workers/chatgpt-2.md) | R2 | [Current review checkpoint](r2-checkpoint.md) · [Transfer R2 to another AI](r2-handoff.md) |

**First merge candidate** — one combined TB-01 fix. Continue corrections and independent reviews in parallel. Hold new feature PRs until the combined fix lands and main passes. Only the active R2 holder coordinates merges. Asif may transfer that role to another AI. No release or installation is included.

Claude can pick up the [restart findings](TB-06-review-handoff.md), [task switching findings](TB-05-review-handoff.md) and [research state findings](TB-37B-review-handoff.md) directly here. Use the worker pages for current priorities and the table below for dependencies. GitHub PR numbers and TB task numbers are separate.

## Coordinate across machines

1. Read the brief on this branch. Follow [AGENTS.md](https://github.com/asifff113/The-Boss/blob/main/AGENTS.md) on current main. Check the open PRs, current owners and head SHAs. Work on one assigned slice at a time. Use an isolated branch based on updated main unless preparing a coordinated follow-up to an existing PR.
2. Use a visible draft PR for work in progress when authorized. Include the task ID in its title, for example `[TB-37A] Add fictional research cases`. Search for that ID before starting. If another worker owns it, switch to review or a different assigned slice. Do not edit someone else's branch.
3. Agree on the input and output contract before parallel changes. Reserve shared edits to `app/main.js`, IPC, persistence wiring and dependency manifests for one designated integrator at a time. If the model reaches a limit, leave a checkpoint with the exact branch, SHA, files, tests and next step.
4. Use Node 24, synthetic fixtures and the checks in the repository instructions. Real desktop input belongs only on disposable GitHub-hosted runners. Keep private documents, credentials, microphone data and paid services out of automated tests. Review untrusted changes before running them. Keep existing approvals and checks intact.
5. A second reviewer verifies each consequential change and compares failures with the base. Test reports must identify the SHA. Separate simulated results from genuine app runs. Do not treat missing, cancelled or skipped checks as passes. Follow the [merge rules](merge.md). The maintainer retains release and installation decisions.

## All assignments

The lead owns implementation coordination. Read the last column as a starting point or a dependency. “Independent” means a separate prototype can start without waiting for the core work. A listed PR may already have changed.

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
