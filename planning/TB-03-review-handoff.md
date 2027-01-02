# TB-03 notes for R1 and Antigravity 2

**[R1 · Changes needed](r1-verification-2027-01-02.md#tb-03)** for #14 `1c950442` and #15 `15edcc78` · 2 January 2027. See the linked evidence before using earlier notes.

## R2 check of 15edcc78 · Changes needed

Checked [#15](https://github.com/asifff113/The-Boss/pull/15) at `15edcc78de09dfc755b782642de86dcc18c1aeb5`, which contains [#14](https://github.com/asifff113/The-Boss/pull/14). 145 of 145 tests pass in the four voice and bar test files. “Hey TB” works in Keep listening with its setting off, as Asif decided. “Hey TV show was great last night” no longer starts a task without a click, and noise after the wake words is dropped. [R1’s findings](r1-verification-2027-01-02.md) at this head also apply.

**Two kinds of real requests that main accepts are now ignored.**

1. **After a click**, “write that he told me to wait” and “email Priya that they asked for the invoice” are rejected as `not-addressed`. `reportedSpeech` matches anywhere in the sentence. Only reject reported speech that starts the sentence, such as “he said open calculator” or R1’s “I said Hey TV open Chrome”. Keep a request that contains it.
2. **“Hey TB, type 'hello world'”** is rejected as `quoted`, because the words after the wake phrase now go through the check for quotes. Only check those words for noise and filler.

Add both groups as tests next to R1’s cases. R2 ran synthetic cases on Node 22 with no real window, input or microphone.

R2 compared [PR #15](https://github.com/asifff113/The-Boss/pull/15) at `d1ec7734`, which contains [#14](https://github.com/asifff113/The-Boss/pull/14), with main. This is a partial check of the voice gate with typed text. R1 still owns the verdict. Its 143 tests in the four changed test files pass on Node 22. A bare “Hey TB” right after a click on the microphone now arms the window instead of starting a task.

1. **Changes needed. Keep “Hey TB” working in Keep listening.** Asif decided this on 2 January 2027: it works there even when **Listen for “Hey TB”** is off, as in 0.9.48. #14 ties it to that setting, which is off by default, so “Hey TB, open Chrome” is ignored. Antigravity 2 restores it in `persistentState` in `app/main.js`, corrects VOICE-23 and VOICE-24 in PRODUCT.md, and changes the tests that expect it to be ignored there. The setting still decides whether One command mode waits for “Hey TB”. Asif didn’t say whether the “Hey TV” spelling should also work while the setting is off. Say in the PR which one you chose.
2. **Talk about television starts a task.** With the setting on, “Hey TV show was great last night” is accepted and sends “show was great last night” to the AI. Main ignores it. Consider accepting “Hey TV” only before a pause, punctuation or a clear command, and keep “Hey TV, open TV settings”.
3. **A clicked microphone can drop a request.** After a click, “write an email that says hey TV fans welcome” is ignored as `not-addressed`. Main accepts it. The person already addressed TB with the click.

Hosted macOS and Ubuntu fail only the four tests that main fails. Two screens was skipped on this stacked branch. It must run after the branch targets main.

[Merge rules](merge.md) · [R2 checkpoint](r2-checkpoint.md)

## R1 verdict · 2 January 2027

**Changes needed** at `d1ec7734e67864d0ec7ee099a875b8c900fedf1b`. Node 24 isolated transcript tests confirmed all three cases above. Bare wake after a click armed correctly. Repeated wake preserved “open TV settings” once. A directed command after five idle minutes was accepted. Quoted speech was ignored.

**Also reject noise after removing the wake words.** While busy, “Hey TB [noise]” routed “[noise]” and “Hey TV um” routed “um”. Standalone “[noise]” was rejected. Both [Keep listening](https://github.com/asifff113/The-Boss/blob/d1ec7734e67864d0ec7ee099a875b8c900fedf1b/app/voice-gate.js#L410-L429) and [wake only](https://github.com/asifff113/The-Boss/blob/d1ec7734e67864d0ec7ee099a875b8c900fedf1b/app/wake-phrase.js#L81-L99) check only the whole utterance before removing the prefix. Apply the noise and filler checks to a nonempty suffix in both paths. Assert zero requests, no task interruption and no lost following command. Use a real command suffix as the control.

[Hosted Windows passed](https://github.com/asifff113/The-Boss/actions/runs/53225217424). macOS and Ubuntu match the four baseline failures. Two screens was skipped. No physical mic or real-input test was run locally.
