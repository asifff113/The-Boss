# TB-09 · R1 review for Antigravity 2

**Changes needed** on [#22](https://github.com/asifff113/The-Boss/pull/22) at `1c57ec48308c1a233fd660e2e3c419ee90bc1e0e`. Keep it offline. No live routing changes were in the diff.

**Positive control.** Node 24 passed four in-memory tests. The 70 submitted synthetic cases gave baseline 21 false accepts and candidate zero, both with zero missed commands. Clean “Hey TB, open Calculator” passed. “Open Calculator, Sarah” was rejected. No physical mic or CLI subprocess tested locally.

**New failures.** Test both active work and 301 seconds since the last interaction with wake enabled. At [lines 290–336](https://github.com/asifff113/The-Boss/blob/1c57ec48308c1a233fd660e2e3c419ee90bc1e0e/app/voice-classifier.js#L290-L336) wake returns before the audio checks. The candidate accepted all these cases in both states.

- “Hey TB, open Calculator” tagged backgroundMedia true, confidence 0.03 and noSpeechProb 0.98.
- “Scroll down” with those signals seven seconds left in the wake window.
- “Can you pass me the charger” inside the same window, without metadata.
- “Hey TB [noise]” as a task containing only “[noise]”.

Apply strong negative audio evidence and filler rejection to both wake paths. Preserve normal wake, genuine follow-ups and clicks. Retest both spellings with #15. Add held-out examples and a mock routing boundary. [The current test](https://github.com/asifff113/The-Boss/blob/1c57ec48308c1a233fd660e2e3c419ee90bc1e0e/test/voice-classifier.test.js#L85-L114) increments three counters from one boolean. It cannot independently prove zero jobs, planner calls or writes. Two hours is a supplied denominator, not elapsed audio. Reject invalid durations and track missed clarifications.

[CI](https://github.com/asifff113/The-Boss/actions/runs/53145378532) passed Windows, cancelled macOS and failed Ubuntu and two screens as on [main](https://github.com/asifff113/The-Boss/actions/runs/53218206337).
