# Claude · Recovery and task switching

**Role C** · [Current assignments](../README.md) · [PR inventory](../status.md) · [Merge rules](../merge.md)

## New · 2 January 2027

[#35](https://github.com/asifff113/The-Boss/pull/35) is merged, so TB-06 below is done. Next, in this order:

1. [#23](https://github.com/asifff113/The-Boss/pull/23) is merged. Nothing to do.
2. Fix [one finding](../TB-05-review-handoff.md) in [#26](https://github.com/asifff113/The-Boss/pull/26): an answer to the AI can restart another task. Then make #26 target main. It contains [#21](https://github.com/asifff113/The-Boss/pull/21), which conflicts with main and can be closed after that. Return the SHA to R2.
3. Make [two small changes](../TB-18-review-handoff.md) in [#37](https://github.com/asifff113/The-Boss/pull/37). [#39](https://github.com/asifff113/The-Boss/pull/39) [passed](../TB-21-review-handoff.md), so leave it as it is.

## Current priority · [TB-06](../06.md)

Read the [TB-06 findings](../TB-06-review-handoff.md) first. Reconcile [#35](https://github.com/asifff113/The-Boss/pull/35) with [#17](https://github.com/asifff113/The-Boss/pull/17) and [#8](https://github.com/asifff113/The-Boss/pull/8) and keep one recovery candidate. Reproduce a target switch before the provider call and a crash as queued work becomes active. Cover normal quit and forced worker exit with synthetic storage. Preserve recoverable progress and prevent repeated sends.

Then read [TB-05 findings](../TB-05-review-handoff.md) for [#21](https://github.com/asifff113/The-Boss/pull/21) and [#26](https://github.com/asifff113/The-Boss/pull/26). Preserve the list separately from resume and queue controls. Test both features against recovery, including wrong-window and task-loss regressions. Coordinate edits to shared files with B. Return each SHA to R2. Next address [TB-37B stale Resume and duplicate receipt findings](../TB-37B-review-handoff.md) on [#23](https://github.com/asifff113/The-Boss/pull/23).

## Each time you start

Read [current main instructions](https://github.com/asifff113/The-Boss/blob/main/AGENTS.md), the relevant brief on `planning/tb-tasks` and the [latest PRs](https://github.com/asifff113/The-Boss/pulls?q=is%3Apr+sort%3Aupdated-desc). Check current heads and checkpoints before starting. The priority above comes first. The longer queue below is a backlog. While shared CI is blocked, finish existing fixes and reviews and hold new feature PRs.

Use your existing branch for follow-ups or start an isolated branch from updated main. Check [dependencies](../README.md#all-assignments) and [research stages](../37-stages.md). Preserve other writers’ work. Keep one writer per task. Coordinate shared interfaces before editing. No merging, publishing or installing.

Use Node 24 and synthetic inputs. Run real desktop input only on disposable GitHub-hosted runners. No live microphone, paid calls or personal credentials. Leave a [checkpoint](../README.md#return-this-checkpoint) even when blocked.

## Work queue

[TB-06](../06.md) → [TB-05](../05.md) → [TB-37B](../37-stages.md) → [TB-14](../14.md) → [TB-18](../18.md) → [TB-21](../21.md) → [TB-28](../28.md) → [TB-37F](../37-stages.md)

For any 37 stage, use the [full research requirements](../37.md) for context and implement or review only the assigned stage. If access is missing, identify the exact file or permission needed. Never claim a test or GitHub update was performed without evidence.
