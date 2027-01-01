# Claude · Recovery design review

Your role is **C** in [asifff113/The-Boss](https://github.com/asifff113/The-Boss). Work on one assigned slice at a time. [All tasks and dependencies](../README.md#all-assignments)

## First pickup · [TB-06](../06.md)

Start with a read-only review of [PR #8](https://github.com/asifff113/The-Boss/pull/8) against current main. Identify the highest-risk crash point for lost work or duplicate submission. Give file and line evidence, one small failing test design and the minimum fields needed for [05](../05.md) and [37B](../37-stages.md). Separate observed behavior from hypotheses. Return a review under 400 words. No edits for this first pass. Treat implementation of 06 as separate follow-up work.

## Each time you start

Open [the current project instructions](https://github.com/asifff113/The-Boss/blob/main/AGENTS.md) and the linked brief on the planning branch. Check [open and merged PRs](https://github.com/asifff113/The-Boss/pulls?q=is%3Apr+sort%3Aupdated-desc), including those without task IDs. Compare the latest SHA with any prior checkpoint. The planning branch is for reading assignments only.

1. Resume your own unfinished slice first. Otherwise take the first ready item in your queue. Check prerequisites in the [task table](../README.md#all-assignments) and [research stages](../37-stages.md). Skip completed work. If another worker is already implementing the same change, review the existing diff or pick another ready item. Do not change another worker’s branch.
2. For implementation, start from updated main in a clean branch or worktree. Keep the first change small and independently testable. Use the task ID in the branch and PR title, for example `[TB-06]`. When authorized, open a draft PR early to signal ownership. Otherwise return the patch or branch to the owner. Coordinate shared files with C. Do not weaken tests or approval gates.
3. Use Node 24, synthetic inputs and the checks required by the project instructions. Run real desktop input only on disposable GitHub-hosted runners. No personal desktop input, real microphone, credentials or paid calls. Never merge, publish or install as part of a pickup.
4. Return the task ID, base and head SHA, branch or PR, changed files, test commands and results, any blockers and the next step. Distinguish proposed, simulated and verified results. If you run out of time, leave the same checkpoint. A review is not a completed implementation.

## Work queue

[TB-06](../06.md) → [TB-05](../05.md) → [TB-37B](../37-stages.md) → [TB-14](../14.md) → [TB-18](../18.md) → [TB-21](../21.md) → [TB-28](../28.md) → [TB-37F](../37-stages.md)

For any 37 stage, use the [full research requirements](../37.md) for context and implement or review only the assigned stage. If access is missing, identify the exact file or permission needed. Never claim a test or GitHub update was performed without evidence.
