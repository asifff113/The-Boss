# TB review and merge process

[Assignments](README.md) · [PR snapshot](status.md) · [Live PRs](https://github.com/asifff113/The-Boss/pulls) · [Hosted runs](https://github.com/asifff113/The-Boss/actions)

## Who merges

Asif has delegated conditional merging of the current TB roadmap work to **the active R2 holder**, initially ChatGPT 2. Asif can [transfer the full role](r2-handoff.md) to any chosen AI. Only one R2 session may merge at a time. Check the [remote holder and generation](r2-checkpoint.md) before acting. R1 and R2 independently review changes by other authors. Antigravity 1 assembles the CI fix. Claude coordinates shared application state. Implementation assignments end at review. R2 performs the separate merge step when all checks below pass. No second owner confirmation is needed for an eligible change.

This delegation covers the roadmap candidates and their coordinated fixes. It excludes unrelated dependency PRs, the planning branch, access changes, publishing, signing and installation. No unattended bot is configured by this document.

## Before each merge

1. Check the live PR against current main. Identify the task, author, base and full head SHA. Require an open, non-draft, conflict-free candidate targeting main with satisfied dependencies. Resolve overlapping proposals and blocking reviews first.
2. Review the actual diff independently of the implementer. Record a passing verdict for the exact revision with test evidence. R1 covers CI, preview, voice and timing first. R2 covers recovery, task selection and research first. For other roadmap PRs R2 reviews before deciding. Respect repository review requirements and protections. Never self-approve or use admin overrides.
3. Verify the task acceptance test and all applicable hosted jobs on the reviewed revision against the current base. Missing, cancelled, skipped, stale or failing evidence cannot count as a pass. If a required real-input test was skipped on a stacked branch, run it on a disposable GitHub-hosted runner after retargeting. No live personal desktop input. A shared base failure still blocks a merge.
4. Confirm the holder is still your session, then check for new commits, review changes and base movement again immediately before merging. If changed, refresh the candidate and evidence. Use GitHub’s normal merge flow with the expected head SHA guard. Keep dependent branches intact. Merge one candidate at a time.
5. Record the PR link, head and merge SHAs, checks and remaining risks. Verify the resulting main CI before the next merge. If it fails, stop the queue and send the failure back to the owner of that change. Do not bypass gates or discard another writer’s work.

## Order

1. **Shared CI first.** A combines [#16](https://github.com/asifff113/The-Boss/pull/16), [#19](https://github.com/asifff113/The-Boss/pull/19) and [#32](https://github.com/asifff113/The-Boss/pull/32). [#16 Ubuntu](https://github.com/asifff113/The-Boss/actions/runs/53142286582/job/164562538789) left the Copy failure. [#19 Ubuntu](https://github.com/asifff113/The-Boss/actions/runs/53144136859/job/164568369393) left three app/browser failures. [#32](https://github.com/asifff113/The-Boss/actions/runs/53152745777) passed Windows and two screens while macOS and Ubuntu failed. Address [Windows paste](https://github.com/asifff113/The-Boss/actions/runs/53142286582/job/164562538698). [TB-01](01.md) requires two green desktop runs on the same revision. Verify two screens too. Do not merge duplicate originals.
2. **Voice, recovery and tasks.** Prioritize #14 then #15, the reconciled #35 covering #17 and relevant #8 work, #21 then #26, and #20 after comparing #13. Keep the [recovery](TB-06-review-handoff.md) and [selection](TB-05-review-handoff.md) regressions in the integrated tests. After each parent lands, retarget the child to main, check that only unique work remains and retest.
3. **Independent work.** After CI, other reviewed changes may proceed as dependencies allow. Timing goes #25 then #49. Follow the [research stages](37-stages.md) from #18 to #23, then #38, #27 and the fake runner before offline integration. Keep provider pilots, voice correction and endurance verification separate. Track [TB-08](08.md) independently.

If no PR qualifies, return the precise failing checks or missing evidence and the next responsible worker. Do not merge based on this snapshot alone.
