# Puku AI · Research test cases

Your role is **P** in [asifff113/The-Boss](https://github.com/asifff113/The-Boss). Work on one assigned slice at a time. [All tasks and dependencies](../README.md#all-assignments)

## First pickup · [TB-37A](../37-stages.md)

Build only the **37A acceptance fixture** in the stage plan. Add synthetic English and Bangla page text, expected plans and independent tests under `test/` with Node 24 built-ins. Check eight submissions in order and seven after a correction. Prove that swapped bot prompts, a duplicate submission and a stale revision each fail validation. No application edits, dependencies, PDF parser, provider access or actual research. If you cannot run code, return a patch and explicitly mark it untested.

## Each time you start

Open [the current project instructions](https://github.com/asifff113/The-Boss/blob/main/AGENTS.md) and the linked brief on the planning branch. Check [open and merged PRs](https://github.com/asifff113/The-Boss/pulls?q=is%3Apr+sort%3Aupdated-desc), including those without task IDs. Compare the latest SHA with any prior checkpoint. The planning branch is for reading assignments only.

1. Resume your own unfinished slice first. Otherwise take the first ready item in your queue. Check prerequisites in the [task table](../README.md#all-assignments) and [research stages](../37-stages.md). Skip completed work. If another worker is already implementing the same change, review the existing diff or pick another ready item. Do not change another worker’s branch.
2. For implementation, start from updated main in a clean branch or worktree. Keep the first change small and independently testable. Use the task ID in the branch and PR title, for example `[TB-37A]`. When authorized, open a draft PR early to signal ownership. Otherwise return the patch or branch to the owner. Coordinate shared files with C. Do not weaken tests or approval gates.
3. Use Node 24, synthetic inputs and the checks required by the project instructions. Run real desktop input only on disposable GitHub-hosted runners. No personal desktop input, real microphone, credentials or paid calls. Never merge, publish or install as part of a pickup.
4. Return the task ID, base and head SHA, branch or PR, changed files, test commands and results, any blockers and the next step. Distinguish proposed, simulated and verified results. If you run out of time, leave the same checkpoint. A review is not a completed implementation.

## Work queue

[TB-37A](../37-stages.md) → [TB-04](../04.md) → [TB-07](../07.md) → [TB-37D](../37-stages.md) → [TB-12](../12.md) → [TB-16](../16.md) → [TB-17](../17.md) → [TB-24](../24.md) → [TB-25](../25.md) → [TB-26](../26.md) → [TB-30](../30.md) → [TB-31](../31.md) → [TB-34](../34.md)

For any 37 stage, use the [full research requirements](../37.md) for context and implement or review only the assigned stage. If access is missing, identify the exact file or permission needed. Never claim a test or GitHub update was performed without evidence.
