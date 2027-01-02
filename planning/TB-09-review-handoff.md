# TB-09 · R1 review for Antigravity 2

**[R1 · Changes needed](r1-verification-2027-01-02.md#tb-09)** for #22 `1e0e89cc` · 2 January 2027. See the linked evidence before using earlier notes.

## R2 check of 1e0e89cc · One change needed

Checked [#22](https://github.com/asifff113/The-Boss/pull/22) at `1e0e89ccab9c08bdb6e57e83c74079dae95051fa`. 7 of 7 tests pass. All the requests in the section below are accepted now, and errands such as “Can you bring me the charger” ask for confirmation. It is still offline only.

**Questions to TB are dropped.** In the eight seconds after “Hey TB”, every sentence that starts with “did you”, “have you”, “are you”, “do you” or “were you” is rejected as `side-talk`. That includes “Did you send the email to Priya”, “Have you finished the report”, “Do you see the error on my screen” and “Are you still working”. The person just addressed TB. Accept these when they fit TB or its task, and ask for confirmation when unsure. Add them to the held-out cases, next to “Did you have lunch”. R1 hasn’t reviewed this head. R2 ran synthetic cases on Node 22 with no real window, input or microphone.

## R2 check of the correction · Changes needed

Checked [#22](https://github.com/asifff113/The-Boss/pull/22) at `912e028b485846d92f5f5502a0cc31f191a822d1`. 7 of 7 tests pass. All of R1’s cases below are rejected now, in both states. It is still offline only.

**The new check for the eight seconds after “Hey TB” looks for a word from a fixed list.** That fails both ways. R2 saw the same results with a task running and after 301 idle seconds.

- **Real requests are ignored.** After a bare “Hey TB”, these are rejected as `side-talk`: “Can you email Priya the report”, “Could you schedule a meeting for Friday”, “Can you compare these two files”, “Would you dim the screen”, “Can you calculate 15 percent of 80”, “Could you highlight the first row”, “Can you reopen that tab”. The head R1 reviewed had no such check. “Hey TB, can you email Priya the report” in one breath is accepted, and so is “Compare these two files” in the window.
- **Talk to other people is accepted.** “Can you bring me the charger”, “Could you take the dog out”, “Can you turn the oven off”, “Can you pick up the kids” and “Did you read that book mom gave you” all run. They contain “bring”, “take”, “turn”, “pick” and “read”. Only “pass me” and “hand me” are stopped.

The person just addressed TB, so a polite question is likely meant for it. Don’t reject one only because its verb isn’t listed. For a sentence that could be for someone else, ask for voice confirmation, as the other ambiguous requests do. Don’t just add more words to the list. Add both groups above to the held-out examples, and report missed commands for this window on their own.

R2 ran synthetic cases on Node 22 with no real window, input or microphone. R1 still needs to review this head.

**Changes needed** on [#22](https://github.com/asifff113/The-Boss/pull/22) at `1c57ec48308c1a233fd660e2e3c419ee90bc1e0e`. Keep it offline. No live routing changes were in the diff.

**Positive control.** Node 24 passed four in-memory tests. The 70 submitted synthetic cases gave baseline 21 false accepts and candidate zero, both with zero missed commands. Clean “Hey TB, open Calculator” passed. “Open Calculator, Sarah” was rejected. No physical mic or CLI subprocess tested locally.

**New failures.** Test both active work and 301 seconds since the last interaction with wake enabled. At [lines 290–336](https://github.com/asifff113/The-Boss/blob/1c57ec48308c1a233fd660e2e3c419ee90bc1e0e/app/voice-classifier.js#L290-L336) wake returns before the audio checks. The candidate accepted all these cases in both states.

- “Hey TB, open Calculator” tagged backgroundMedia true, confidence 0.03 and noSpeechProb 0.98.
- “Scroll down” with those signals seven seconds left in the wake window.
- “Can you pass me the charger” inside the same window, without metadata.
- “Hey TB [noise]” as a task containing only “[noise]”.

Apply strong negative audio evidence and filler rejection to both wake paths. Preserve normal wake, genuine follow-ups and clicks. Retest both spellings with #15. Add held-out examples and a mock routing boundary. [The current test](https://github.com/asifff113/The-Boss/blob/1c57ec48308c1a233fd660e2e3c419ee90bc1e0e/test/voice-classifier.test.js#L85-L114) increments three counters from one boolean. It cannot independently prove zero jobs, planner calls or writes. Two hours is a supplied denominator, not elapsed audio. Reject invalid durations and track missed clarifications.

[CI](https://github.com/asifff113/The-Boss/actions/runs/53145378532) passed Windows, cancelled macOS and failed Ubuntu and two screens as on [main](https://github.com/asifff113/The-Boss/actions/runs/53218206337).
