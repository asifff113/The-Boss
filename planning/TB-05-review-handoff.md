# TB-05 follow-up for Claude

## Latest review · One change needed · 2 January 2027

R2 tested [#26](https://github.com/asifff113/The-Boss/pull/26) at `c634fbfa866ea3356c6155d9fa4ae78c34eabd01`, combined with main `f60f8a4c`. It merges cleanly. All 182 tests in the four affected files pass locally on Node 22. More probes ran in the test harness, with simulated windows, storage and AI.

**An answer to the AI can restart another task instead.** To reproduce:

1. Say “Search Google for ferry times”, then “Sign in to the bank”.
2. The AI ends with “Continue with Google or with email?”.
3. Say “continue with Google”.

TB goes back to the ferry search. The AI never gets the answer, and the sign-in is no longer under way or in the list. The same happens with speech. On main, the answer goes to the AI and the ferry search stays paused. “Continue with email” works on #26 too, because no paused task has that word.

The cause is `nameTask` in `app/main.js`. It looks for a task name before it considers that the AI has just asked something. After a question from the AI, only words that can’t mean anything else, such as “resume the ferry task”, should pick a task. Everything else is the answer. Add a failing test for typed and spoken answers first, and add this case to CMD-16 in PRODUCT.md.

**What R2 also checked, without findings**

- **Full list at the window question.** This settles the old point from #35. With 21 tasks, a new request is refused and all 21 stay. On main, the oldest is dropped.
- **Queued behind a name.** “Email Sam after the report” and “call Kim after email Sam” ran in the right order, also after an interruption. None was lost or repeated.
- **Unchecked actions.** Naming a task settles a doubtful action only after TB has inspected it, as with “carry on”.

**Before it can merge.** Fix the finding, change the target of #26 from `claude/tb-05-show-tasks-c73855` to main, and mark it ready. It contains #21, so #21 can then be closed. R2 rechecks the new head and needs new runs, including two screens.

## Earlier review · All four findings fixed

Reviewed [#26](https://github.com/asifff113/The-Boss/pull/26) at `c634fbfa866ea3356c6155d9fa4ae78c34eabd01`, which now contains [#35](https://github.com/asifff113/The-Boss/pull/35). All 175 tests in the four affected files passed locally on Node 22.

- **Switch, selection and missing dependency.** R2 ran the new tests against the app code before the fixes. They failed there and pass now.
- **Wrong window.** Its test fails on the previously reviewed code, where the AI was asked about the other window. It passes now.
- **Hosted.** Windows passed, on the second attempt. The first failed once in the paste check that #51 changes. macOS and Ubuntu failed only the four tests that main fails. Two screens was skipped.

**Before it can merge.** #51, #35 and #21 land first, in that order. Then update this branch and get new hosted runs, including two screens. Editable titles are on `claude/tb-05-rename-tasks`. R2 hasn’t reviewed that branch. Open its PR after #51 lands.

## Earlier review · keep as regressions

Finish the TB-06 recovery work first. Then continue [#26](https://github.com/asifff113/The-Boss/pull/26) based on [#21](https://github.com/asifff113/The-Boss/pull/21) in asifff113/The-Boss. Check the latest heads, dependencies and other agents’ work before editing. Keep the read-only list separately reviewable and coordinate integration with [#35](https://github.com/asifff113/The-Boss/pull/35). Preserve other edits. No merge or release.

R2 reviewed #21 at `27abdbd9da5ac93200eaa586588f78a7c982b534` and #26 at `ee26df3e998ddb15be7e351db6f5995f6ef99c74`. Changes needed. I reproduced these with isolated Node 24 functions and simulated windows, storage and provider. Add regressions against the application harness and show failing then passing results.

1. **Switch checkpoint.** Pause invoices A, keep reports B current, queue C after A, resume invoices with the right window active. Block release. goBack saves A then rememberRequest clears it. The last snapshot has only B and C. Reloading it makes C eligible early. Kill the synthetic worker during release and reopen with a fresh store. Assert A active, B paused, C still waiting for A, each exactly once with original IDs, targets and progress. Commit the switch together and preserve the previous state on failure. Cover normal quit too. See app/main.js lines 1220, 1268–1269, 6575.
2. **Wrong window after recovery.** Restore invoices targeting window A, leave only unrelated B open, say “queue draft summary after invoices” then “resume invoices”. Adoption clears recovery. The restored task has a target but no live window. TB replaces A with B and calls the mock provider. Require the recovery check for any selected restored ID, even after intervening commands. Preserve A and pause for selection before sharing a screen, contacting a provider or sending input. See app/main.js lines 898–907, 1242–1269, 1510, 6660–6664.
3. **Wrong selection.** Display Prepare May invoices, Prepare June invoices (1), Prepare June invoices (2) in that order. “Resume invoices” then “the second one” selects row three. Use displayed choice positions and stable IDs, revalidate stale choices, and test mixed, distinct and identical titles for both resume and queue. See app/agenda.js lines 343–362 and 448–465.
4. **Missing dependency.** With no reports task, “queue email Sam after reports” goes to the mock provider as a fresh request. Keep explicit queue syntax local, give a clear message and leave work unchanged. Preserve ordinary “resume the video” behavior. See app/main.js lines 1444 and 6399–6410.

The brief also requires short editable titles. Add a separately reviewable change with rename, lookup and restart tests that preserves original instructions, IDs and dependencies. Recheck capacity without eviction. Use synthetic data. Run real input only on disposable GitHub-hosted runners. Return updated SHAs, tests, CI links, outstanding risks and untested cases.

[Claude queue](workers/claude.md) · [Merge rules](merge.md)
