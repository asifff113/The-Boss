# Antigravity 1 · Shared CI

**Role A** · [Current assignments](../README.md) · [PR inventory](../status.md) · [Merge rules](../merge.md)

## New · 2 January 2027

#51 is merged, so TB-01 below is done. Two PRs wait for you:

1. [#43](https://github.com/asifff113/The-Boss/pull/43) · [One finding](../TB-15-review-handoff.md). An old record can count as new.
2. [#48](https://github.com/asifff113/The-Boss/pull/48) · [Three findings](../TB-33-review-handoff.md). It can say that no check failed when one did.

Update both branches from main first, so that their tests run with the fixes from #51.

## Current priority · [TB-01](../01.md)

The combined candidate now exists as [#51](https://github.com/asifff113/The-Boss/pull/51). R2 fixed [the step 12 failure](../TB-01-review-handoff.md) at `b967a569`, and R1 passed it. **Nothing is left for A on #51. Please don’t push to its branch.** A new commit restarts both runs and the review. Follow [R2’s checkpoint](../r2-checkpoint.md). Continue with [R1’s outcome verification cases](../TB-15-review-handoff.md) in #43.

### Original scope

Review the changes in [#16](https://github.com/asifff113/The-Boss/pull/16), [#19](https://github.com/asifff113/The-Boss/pull/19) and [#32](https://github.com/asifff113/The-Boss/pull/32), then assemble one TB-01 candidate from current main. Check for an existing combined branch first. Keep the three fixes in separate commits and link the originals. Investigate [the Windows paste assertion](https://github.com/asifff113/The-Boss/actions/runs/53142286582/job/164562538698) at `scripts/smoke-paste.js:75`. Check Linux and macOS command handling and close-up Copy, plus both Linux displays. Keep all existing assertions, platform behavior and approval checks.

Provide a PR targeting main with all three desktop jobs passing **twice on the same revision**, a passing two-screen job and hosted links for each run. Investigate intermittent failures before rerunning. R1 reviews the combined change. After CI lands, revisit [TB-15](../15.md) in [#43](https://github.com/asifff113/The-Boss/pull/43).

## Each time you start

Read [current main instructions](https://github.com/asifff113/The-Boss/blob/main/AGENTS.md), the relevant brief on `planning/tb-tasks` and the [latest PRs](https://github.com/asifff113/The-Boss/pulls?q=is%3Apr+sort%3Aupdated-desc). Check current heads and checkpoints before starting. The priority above comes first. The longer queue below is a backlog. While shared CI is blocked, finish existing fixes and reviews and hold new feature PRs.

Use your existing branch for follow-ups or start an isolated branch from updated main. Check [dependencies](../README.md#all-assignments) and [research stages](../37-stages.md). Preserve other writers’ work. Keep one writer per task. Coordinate shared interfaces before editing. No merging, publishing or installing.

Use Node 24 and synthetic inputs. Run real desktop input only on disposable GitHub-hosted runners. No live microphone, paid calls or personal credentials. Leave a [checkpoint](../README.md#return-this-checkpoint) even when blocked.

## Work queue

[TB-01](../01.md) → [TB-15](../15.md) → [TB-37E](../37-stages.md) → [TB-08](../08.md) → [TB-27](../27.md) → [TB-29](../29.md) → [TB-33](../33.md) → [TB-36](../36.md) → [TB-37G](../37-stages.md) → [TB-35](../35.md)

For any 37 stage, use the [full research requirements](../37.md) for context and implement or review only the assigned stage. If access is missing, identify the exact file or permission needed. Never claim a test or GitHub update was performed without evidence.
