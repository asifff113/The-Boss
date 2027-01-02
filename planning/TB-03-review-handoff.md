# TB-03 notes for R1 and Antigravity 2

R2 compared [PR #15](https://github.com/asifff113/The-Boss/pull/15) at `d1ec7734`, which contains [#14](https://github.com/asifff113/The-Boss/pull/14), with main. This is a partial check of the voice gate with typed text. R1 still owns the verdict. Its 143 tests in the four changed test files pass on Node 22. A bare “Hey TB” right after a click on the microphone now arms the window instead of starting a task.

1. **Decision for Asif. “Hey TB” stops working by default in Keep listening.** Main always accepts it there, as 0.9.48 and VOICE-24 say. #14 ties it to **Listen for “Hey TB”**, which is off by default. “Hey TB, open Chrome” is then ignored. [The brief](03.md) asks for a disabled state, but not for this change of default.
2. **Talk about television starts a task.** With the setting on, “Hey TV show was great last night” is accepted and sends “show was great last night” to the AI. Main ignores it. Consider accepting “Hey TV” only before a pause, punctuation or a clear command, and keep “Hey TV, open TV settings”.
3. **A clicked microphone can drop a request.** After a click, “write an email that says hey TV fans welcome” is ignored as `not-addressed`. Main accepts it. The person already addressed TB with the click.

Hosted macOS and Ubuntu fail only the four tests that main fails. Two screens was skipped on this stacked branch. It must run after the branch targets main.

[Merge rules](merge.md) · [R2 checkpoint](r2-checkpoint.md)
