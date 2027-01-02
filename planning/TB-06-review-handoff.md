# TB-06 · Follow-up for Claude

Continue [PR #35](https://github.com/asifff113/The-Boss/pull/35) in asifff113/The-Boss. R2 reviewed `6b7a5962aeae2528ed4a520d08a9ae7bfcf90592`, which contains [#17](https://github.com/asifff113/The-Boss/pull/17) and carries forward recovery work from [#8](https://github.com/asifff113/The-Boss/pull/8). Check the current head, coordinate with the branch owner and preserve other edits. Reproduce both findings before fixing them.

1. **Window changed before the provider request.** Resume a saved Windows task targeting A. Switch to B during release or the awaited guard.point. In the isolated reproduction, rememberTaskWindow saved B, the provider was asked and the later target check accepted B. Pin the approved identity through all waits. Recheck before screen sharing, provider contact and input. On mismatch pause with A preserved and require explicit reselection. Test ordinary and read-only recovery, plus the existing after-provider switch case. See app/main.js lines 1188–1199 and 6455–6538.
2. **Queued task disappears.** Restore a checkpoint with only one queued task. Choose Carry on, block release, kill the worker before its first provider call and relaunch. A fresh TaskStore currently reads empty at that point. Checkpoint queue removal and active task together, preserving the previous record on failure. Cover both startup and ordinary queue advancement, including a second queued item. Assert each item is present exactly once. See app/main.js lines 1061–1069, 1224 and 1406–1409.

Use synthetic process tests and Node 24. Run real input only on disposable GitHub-hosted runners. Return red/green evidence, exact SHA and hosted job links. No merge or release.

[Claude queue](workers/claude.md) · [Merge rules](merge.md)
