# TB-15 · Independent R1 review

**[R1 · Changes needed](r1-verification-2027-01-02.md#tb-15)** for #43 `2cfe3b10` · 2 January 2027. See the linked evidence before using earlier notes.

## R2 check of the correction · One change needed

Checked [#43](https://github.com/asifff113/The-Boss/pull/43) at `2cfe3b108c86da64215f7bd1943ce60939e78dd4`. 23 of 23 tests pass. All of R1’s cases below are fixed. Changing files stay uncertain, with “a”, “ab”, “ab” still verified. Rows without a key, baseline or ID stay uncertain. Cancelling inside each of the three reads returns cancelled.

**An old record still counts as new if its ID has another type.** With `beforeIds: ["1"]`, a row with `id: 1` and a matching payload returns `verified`. `beforeIds: [1]` with `id: "1"` does too. `prior.has()` compares the type as well. A list read before the write and one read after it can differ that way, for example a web page and an API. TB would then report a submission that never happened as done.

An invalid entry in the baseline has the same effect. `beforeIds: [undefined]` is accepted, and the old row is verified once it shows an ID. Compare IDs in one form, and return `missing_baseline` if an entry isn’t a valid ID. Add a failing test for each first.

R2 ran synthetic cases on Node 22 with no real window, input or microphone. R1 still needs to review this head.

**Changes needed** · [#43](https://github.com/asifff113/The-Boss/pull/43) · `feat/tb-15-outcome-verification` · `fae22dce485a5d7fdb2e64f29b2b8a1244b42503` · A owns fixes.

Node 24 passed 18/18 supplied in-memory tests, including false toasts, delayed save, duplicates, successful submission with the button visible and no automatic retry. I excluded the temporary-directory test. No OS input or app integration. Twelve additional mock probes used two zero-delay intervals and an immediate sleep stub.

1. [Export stability](https://github.com/asifff113/The-Boss/blob/fae22dce485a5d7fdb2e64f29b2b8a1244b42503/app/outcome-verify.js#L879-L952). Without an expected hash, return bytes “a”, “ab”, “abc” on successive reads, with matching stat sizes. The last poll reports verified. “a”, “b”, “c” also verifies. Require stable evidence even on the last poll. Return uncertain on exhaustion. Keep “a”, “ab”, “ab” as a passing control.
2. [Record identity](https://github.com/asifff113/The-Boss/blob/fae22dce485a5d7fdb2e64f29b2b8a1244b42503/app/outcome-verify.js#L487-L508) and [matching](https://github.com/asifff113/The-Boss/blob/fae22dce485a5d7fdb2e64f29b2b8a1244b42503/app/outcome-verify.js#L577-L653). A single unrelated old row verifies without a key, baseline or payload. Matching payload alone verifies a preexisting row if the baseline is omitted. A matching row without an ID also verifies with an explicit baseline. Require a valid key or explicit prior IDs plus a fresh stable ID and matching payload. Known prior IDs and mismatched keyed payloads correctly stayed uncertain.
3. Abort inside [readDraft](https://github.com/asifff113/The-Boss/blob/fae22dce485a5d7fdb2e64f29b2b8a1244b42503/app/outcome-verify.js#L317), [listRecords](https://github.com/asifff113/The-Boss/blob/fae22dce485a5d7fdb2e64f29b2b8a1244b42503/app/outcome-verify.js#L554) or [readFile](https://github.com/asifff113/The-Boss/blob/fae22dce485a5d7fdb2e64f29b2b8a1244b42503/app/outcome-verify.js#L851), then resolve with matching data. All three report verified. Recheck cancellation after awaits before advancing the workflow. Preserve evidence for reconciliation without retrying the write.

[CI](https://github.com/asifff113/The-Boss/actions/runs/53157247884) passed Windows. Ubuntu, macOS and two-screen failures also occur on [main](https://github.com/asifff113/The-Boss/actions/runs/53218206337).
