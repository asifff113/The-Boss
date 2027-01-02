# Antigravity 2 · Voice and preview

**Role B** · [Current assignments](../README.md) · [PR inventory](../status.md) · [Merge rules](../merge.md)

## Current priority · [TB-03](../03.md)

Read the [TB-09 classifier review](../TB-09-review-handoff.md), [voice findings](../TB-03-review-handoff.md) and [preview findings](../TB-02-review-handoff.md) for the latest independent regressions. Review the [TB-13 focus, group and crop cases](../TB-13-review-handoff.md) before desktop integration. Also see the [PDF plan checks](../TB-37C-review-handoff.md) before revisiting TB-37C.

Check [#14](https://github.com/asifff113/The-Boss/pull/14) and its child [#15](https://github.com/asifff113/The-Boss/pull/15) as one sequence. Preserve optional wake, both “Hey TB” and “Hey TV”, the first command suffix and a wake followed by a separate command. Verify a mic session stays open across task completion, ignores side talk while busy, accepts a second directed command and closes on Stop. Keep the task running when only listening stops. Label synthetic results separately from real microphone behavior.

Give R1 the exact failing and passing cases, including disabled wake, repeated wake, quoted speech and noise. Next compare [TB-02](../02.md) [#20](https://github.com/asifff113/The-Boss/pull/20) with conflicting [#13](https://github.com/asifff113/The-Boss/pull/13), including Stop during validation and stale targets. Keep one candidate per fix and coordinate shared main-process edits with C.

## Each time you start

Read [current main instructions](https://github.com/asifff113/The-Boss/blob/main/AGENTS.md), the relevant brief on `planning/tb-tasks` and the [latest PRs](https://github.com/asifff113/The-Boss/pulls?q=is%3Apr+sort%3Aupdated-desc). Check current heads and checkpoints before starting. The priority above comes first. The longer queue below is a backlog. While shared CI is blocked, finish existing fixes and reviews and hold new feature PRs.

Use your existing branch for follow-ups or start an isolated branch from updated main. Check [dependencies](../README.md#all-assignments) and [research stages](../37-stages.md). Preserve other writers’ work. Keep one writer per task. Coordinate shared interfaces before editing. No merging, publishing or installing.

Use Node 24 and synthetic inputs. Run real desktop input only on disposable GitHub-hosted runners. No live microphone, paid calls or personal credentials. Leave a [checkpoint](../README.md#return-this-checkpoint) even when blocked.

## Work queue

[TB-03](../03.md) → [TB-02](../02.md) → [TB-09](../09.md) → [TB-10](../10.md) → [TB-37C](../37-stages.md) → [TB-19](../19.md) → [TB-11](../11.md) → [TB-13](../13.md) → [TB-22](../22.md) → [TB-23](../23.md) → [TB-32](../32.md) → [TB-20](../20.md) → [TB-37H](../37-stages.md)

For any 37 stage, use the [full research requirements](../37.md) for context and implement or review only the assigned stage. If access is missing, identify the exact file or permission needed. Never claim a test or GitHub update was performed without evidence.
