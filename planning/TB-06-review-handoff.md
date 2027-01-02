# TB-06 · Follow-up for Claude

## Latest review · Full list fixed

Reviewed [#35](https://github.com/asifff113/The-Boss/pull/35) at `f3db2529`. With 20 paused tasks, a recovered task that waits for a window or a check now stays the current one. Nothing is dropped after quit, crash, Dismiss, choosing a window, the read-only check or the round limit. All 60 recovery tests passed locally on Node 22. Hosted Ubuntu on Node 24 failed only the four tests that main fails. Two screens failed too. Windows and macOS were still running.

**Still open, and already so on main.** With a full list, a new request such as “Write a poem about rain” at the window question drops the oldest task (21 before, “Check shelf 0” lost). RUN-7 says none is forgotten. Decide with [#26](https://github.com/asifff113/The-Boss/pull/26) whether TB should refuse or ask first. This doesn’t block #35. It remains a draft and must include or replace [#17](https://github.com/asifff113/The-Boss/pull/17).

## Previous review · Fixed at f3db2529

Reviewed [#35](https://github.com/asifff113/The-Boss/pull/35) at `b445fc3b5ef206d9798dcec70a7abc1dfede98da`. [Ubuntu CI](https://github.com/asifff113/The-Boss/actions/runs/53223309562/job/164818912052) passed the new target-switch and queue-start regressions. Four unrelated failures match [main](https://github.com/asifff113/The-Boss/actions/runs/53218206337). This is partial evidence. Recheck all jobs before acceptance.

**A full agenda loses its oldest job.** Seed 20 paused jobs p0–p19 plus one active recovered task with verified progress and an approved window. Switch to another foreground window during release. [askForTarget](https://github.com/asifff113/The-Boss/blob/b445fc3b5ef206d9798dcec70a7abc1dfede98da/app/main.js#L1208-L1227) clears active and pauses that task. [Agenda.pause](https://github.com/asifff113/The-Boss/blob/b445fc3b5ef206d9798dcec70a7abc1dfede98da/app/agenda.js#L226-L231) slices to 20. The next saved state loses p0. An isolated Node 24 probe using the actual methods, mock windows and an in-memory save captured 21 IDs before and 20 after. The 19-paused control retained all 20. The approved target was preserved in both cases.

Add a synthetic worker test with normal quit and forced exit at reselection. Preserve every ID, progress, pending effects and order exactly once, retaining the active slot when paused storage is full. Check Dismiss drops only the selected task. Cover the parallel read-only path at line 1187. Coordinate the capacity handling with #26. Do not merely remove the slice because storage also bounds paused jobs. No live input on personal machines.

## Earlier findings · retain as regressions

Continue [PR #35](https://github.com/asifff113/The-Boss/pull/35) in asifff113/The-Boss. R2 reviewed `6b7a5962aeae2528ed4a520d08a9ae7bfcf90592`, which contains [#17](https://github.com/asifff113/The-Boss/pull/17) and carries forward recovery work from [#8](https://github.com/asifff113/The-Boss/pull/8). Check the current head, coordinate with the branch owner and preserve other edits. Reproduce both findings before fixing them.

1. **Window changed before the provider request.** Resume a saved Windows task targeting A. Switch to B during release or the awaited guard.point. In the isolated reproduction, rememberTaskWindow saved B, the provider was asked and the later target check accepted B. Pin the approved identity through all waits. Recheck before screen sharing, provider contact and input. On mismatch pause with A preserved and require explicit reselection. Test ordinary and read-only recovery, plus the existing after-provider switch case. See app/main.js lines 1188–1199 and 6455–6538.
2. **Queued task disappears.** Restore a checkpoint with only one queued task. Choose Carry on, block release, kill the worker before its first provider call and relaunch. A fresh TaskStore currently reads empty at that point. Checkpoint queue removal and active task together, preserving the previous record on failure. Cover both startup and ordinary queue advancement, including a second queued item. Assert each item is present exactly once. See app/main.js lines 1061–1069, 1224 and 1406–1409.

Use synthetic process tests and Node 24. Run real input only on disposable GitHub-hosted runners. Return red/green evidence, exact SHA and hosted job links. No merge or release.

[Claude queue](workers/claude.md) · [Merge rules](merge.md)
