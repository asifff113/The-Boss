# Puku AI · Research fixtures and timing

**Role P** · [Current assignments](../README.md) · [PR inventory](../status.md) · [Merge rules](../merge.md)

## New · R2 findings on nine PRs · 2 January 2027

Read [the review](../puku-tools-review-handoff.md). Fix [#34](https://github.com/asifff113/The-Boss/pull/34) first, because a move can overwrite a different file. Then take #40, where an excluded project can appear, and #31, #29, #36, #45, #30, #41 and #28. R1’s findings on [#27](https://github.com/asifff113/The-Boss/pull/27), [#24](https://github.com/asifff113/The-Boss/pull/24) and [#49](https://github.com/asifff113/The-Boss/pull/49) are in [its latest report](../r1-verification-2027-01-02.md). R2 added two for #49 at the end of the review.

## Current priority · [TB-37A](../37-stages.md)

Check [#18](https://github.com/asifff113/The-Boss/pull/18) against its latest head, including the revision binding added at `9ffb86ec`. Prove eight original jobs and seven after the correction. Show independent negative controls for stale revisions, wrong destinations, missing or duplicate records, skipped jobs and incorrect filenames. Use the existing fictional fixture. Do not create a duplicate if already addressed.

Give R2 the commit and test evidence. Next verify [TB-07](../07.md) [#25](https://github.com/asifff113/The-Boss/pull/25) with child [#49](https://github.com/asifff113/The-Boss/pull/49) for malformed flags, duplicate trials and mismatched cold/warm pairs. Keep private content out of measurements. R1 reviews timing.

## Each time you start

Read [current main instructions](https://github.com/asifff113/The-Boss/blob/main/AGENTS.md), the relevant brief on `planning/tb-tasks` and the [latest PRs](https://github.com/asifff113/The-Boss/pulls?q=is%3Apr+sort%3Aupdated-desc). Check current heads and checkpoints before starting. The priority above comes first. The longer queue below is a backlog. While shared CI is blocked, finish existing fixes and reviews and hold new feature PRs.

Use your existing branch for follow-ups or start an isolated branch from updated main. Check [dependencies](../README.md#all-assignments) and [research stages](../37-stages.md). Preserve other writers’ work. Keep one writer per task. Coordinate shared interfaces before editing. No merging, publishing or installing.

Use Node 24 and synthetic inputs. Run real desktop input only on disposable GitHub-hosted runners. No live microphone, paid calls or personal credentials. Leave a [checkpoint](../README.md#return-this-checkpoint) even when blocked.

## Work queue

[TB-37A](../37-stages.md) → [TB-04](../04.md) → [TB-07](../07.md) → [TB-37D](../37-stages.md) → [TB-12](../12.md) → [TB-16](../16.md) → [TB-17](../17.md) → [TB-24](../24.md) → [TB-25](../25.md) → [TB-26](../26.md) → [TB-30](../30.md) → [TB-31](../31.md) → [TB-34](../34.md)

For any 37 stage, use the [full research requirements](../37.md) for context and implement or review only the assigned stage. If access is missing, identify the exact file or permission needed. Never claim a test or GitHub update was performed without evidence.
