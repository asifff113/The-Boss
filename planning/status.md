# TB progress snapshot

Snapshot from GitHub on 2 January 2027 UTC. [Main at 30771ef2](https://github.com/asifff113/The-Boss/tree/30771ef2f21d28e58d5e7457e6113aa3baf1e702) · [Published v0.9.48](https://github.com/asifff113/The-Boss/releases/tag/v0.9.48) · [Live PR list](https://github.com/asifff113/The-Boss/pulls) · [Assignments](https://github.com/asifff113/The-Boss/blob/planning/tb-tasks/planning/README.md)

**26 of 37 briefs have related open PRs. Zero of the current batch have merged.** Eleven have no visible PR. This counts coverage, including drafts, fixtures and prototypes. It does not measure completed engineering work. GitHub shows 39 open PRs including seven drafts, two dependency updates (#46, #47) and several overlapping proposals. Every open PR has at least one failing check. Earlier releases and 11 older merges predate this batch. Unpushed work and conversations on other machines are invisible here.

[Worker assignments](README.md) · [Merge order and verification](merge.md) · [Worker prompt](handoff.md)

## Complete task inventory

A dash means no public task PR was identified in this repository snapshot. A PR link indicates scope only. The inventory does not certify acceptance.

| Brief | Scope | Lead | PRs | Dependency or status |
|---|---|---|---|---|
| [01](01.md) | Shared CI | A | [#16](https://github.com/asifff113/The-Boss/pull/16), [#19](https://github.com/asifff113/The-Boss/pull/19), [#32](https://github.com/asifff113/The-Boss/pull/32) | Combined in [#51](https://github.com/asifff113/The-Boss/pull/51). **Merged** as `3c1b77dd` on 2 January 2027. Main passed all four jobs. |
| [02](02.md) | Workflow preview | B | [#13](https://github.com/asifff113/The-Boss/pull/13), [#20](https://github.com/asifff113/The-Boss/pull/20) | Compare #20 against conflicting #13. Keep one path. |
| [03](03.md) | Continuous voice and wake aliases | B | [#14](https://github.com/asifff113/The-Boss/pull/14), [#15](https://github.com/asifff113/The-Boss/pull/15) | Stacked. Verify first command and follow-ups. |
| [04](04.md) | Voice evaluation | P | [#24](https://github.com/asifff113/The-Boss/pull/24) | Synthetic cases. Personal microphone unverified. |
| [05](05.md) | Task list and named resume | C | [#21](https://github.com/asifff113/The-Boss/pull/21), [#26](https://github.com/asifff113/The-Boss/pull/26) | Both drafts. #26 needs [one change](TB-05-review-handoff.md) and contains #21. |
| [06](06.md) | Restart recovery | C | [#8](https://github.com/asifff113/The-Boss/pull/8), [#17](https://github.com/asifff113/The-Boss/pull/17), [#35](https://github.com/asifff113/The-Boss/pull/35) | **Merged** as `157d5782` on 2 January 2027. Main passed. #17 is included, and #8 can be closed. |
| [07](07.md) | Timing | P | [#25](https://github.com/asifff113/The-Boss/pull/25), [#49](https://github.com/asifff113/The-Boss/pull/49) | Stacked. Verify matched trials. |
| [08](08.md) | 90-minute endurance | A | — | Needs 05, 06, 15 |
| [09](09.md) | Directed speech | B | [#22](https://github.com/asifff113/The-Boss/pull/22) | Observation only |
| [10](10.md) | Pauses and corrections | B | [#33](https://github.com/asifff113/The-Boss/pull/33) | Needs 03, 04 |
| [11](11.md) | Interrupt spoken answers | B | [#44](https://github.com/asifff113/The-Boss/pull/44) | Prototype. Needs 09, 10 |
| [12](12.md) | Model capability tests | P | [#28](https://github.com/asifff113/The-Boss/pull/28) | Offline scorecard |
| [13](13.md) | Text-first desktop control | B | [#50](https://github.com/asifff113/The-Boss/pull/50) | Needs 12, 15 |
| [14](14.md) | Background tasks | C | — | Needs 05, 06, 15 |
| [15](15.md) | Verify results | A | [#43](https://github.com/asifff113/The-Boss/pull/43) | Review after CI and recovery design |
| [16](16.md) | Invoice spreadsheet | P | [#29](https://github.com/asifff113/The-Boss/pull/29) | Independent |
| [17](17.md) | Source comparison | P | [#30](https://github.com/asifff113/The-Boss/pull/30) | Independent |
| [18](18.md) | Project preferences | C | [#37](https://github.com/asifff113/The-Boss/pull/37) | Draft. Needs [two small changes](TB-18-review-handoff.md) |
| [19](19.md) | Fast commands | B | [#42](https://github.com/asifff113/The-Boss/pull/42) | Needs 04, 07 |
| [20](20.md) | Restore working setup | B | — | Needs 15, 27 |
| [21](21.md) | Waits and routines | C | [#39](https://github.com/asifff113/The-Boss/pull/39) | Draft. [Passed R2](TB-21-review-handoff.md) as a contract. Use in the app needs 05 |
| [22](22.md) | Teach and replay | B | — | Needs 02, 15 |
| [23](23.md) | Repair routine | B | — | Needs 02, 22 |
| [24](24.md) | Selection edits | P | [#31](https://github.com/asifff113/The-Boss/pull/31) | Independent |
| [25](25.md) | Folder organization | P | [#34](https://github.com/asifff113/The-Boss/pull/34) | Independent |
| [26](26.md) | Meeting packs | P | [#36](https://github.com/asifff113/The-Boss/pull/36) | Independent |
| [27](27.md) | Multi-monitor coverage | A | — | Needs 01, 15 |
| [28](28.md) | Model routing | C | — | Needs 07, 12, 13 |
| [29](29.md) | Parallel preparation | A | — | Needs 07, 15 |
| [30](30.md) | Search past work | P | [#40](https://github.com/asifff113/The-Boss/pull/40) | Needs 05, 18 |
| [31](31.md) | Installation diagnostics | P | [#41](https://github.com/asifff113/The-Boss/pull/41) | Independent |
| [32](32.md) | Teaching mode | B | — | Needs 02, 15 |
| [33](33.md) | Structured tools | A | [#48](https://github.com/asifff113/The-Boss/pull/48) | Read-only CI adapter |
| [34](34.md) | Laptop handoff | P | [#45](https://github.com/asifff113/The-Boss/pull/45) | Revision checks |
| [35](35.md) | Separate desktop | A | — | Needs 14 |
| [36](36.md) | Platform coverage | A | — | After 01 |
| [37](37.md) | PDF research | C | [#18](https://github.com/asifff113/The-Boss/pull/18), [#23](https://github.com/asifff113/The-Boss/pull/23), [#38](https://github.com/asifff113/The-Boss/pull/38), [#27](https://github.com/asifff113/The-Boss/pull/27) | A–D respectively. E–I have no visible PR. |

## R2 checkpoint

See the [latest ledger](r2-checkpoint.md) and [handover instructions](r2-handoff.md) for updated findings and the next review.

[TB-06 follow-up](TB-06-review-handoff.md) and [TB-05 follow-up](TB-05-review-handoff.md) are assigned to Claude. TB-05 needs changes. [#21 CI](https://github.com/asifff113/The-Boss/actions/runs/53145282275) and [#26 CI](https://github.com/asifff113/The-Boss/actions/runs/53148212664) passed Windows and showed the same four macOS and Ubuntu failures as the [base](https://github.com/asifff113/The-Boss/actions/runs/53133251567). The two-screen job failed on #21 and was skipped on #26. R2’s isolated probes used simulated storage, windows and provider calls. No live microphone, actual crash, real desktop or real email was involved.
