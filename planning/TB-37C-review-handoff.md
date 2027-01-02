# TB-37C review for Antigravity 2

**[R1 · Changes needed](r1-verification-2027-01-02.md#tb-37c)** for #38 `ea9ced10` · 2 January 2027. See the linked evidence before using earlier notes.

## R2 check of ea9ced10 · Two changes needed

Checked [#38](https://github.com/asifff113/The-Boss/pull/38) at `ea9ced10ee1ae25fe112927d4b582c06447cd560`. 9 of 9 tests pass. R2 checked the ten findings below by replaying them or reading the change. Nine are fixed, and number 2 is only partly fixed. Both gaps below still give a plan that validates and can be approved.

1. **A numbered step can still cut the common prompt.** “Do these steps:\n1. Compare prices.\n2. Output a summary table.\nNever contact real people.” sends only “Do these steps:\n1. Compare prices.” The safety line is lost as well. `isSectionHeading` keeps a list item only if its words don’t match a section name, so steps such as “Output a summary table” and “Exclusions apply to paid sources” end the prompt. Inside a prompt, only accept a heading that carries on the section numbers, and ask when it isn’t clear.
2. **A table row with a missing cell disappears.** `| 2 | Claude |` under three columns drops Claude from the plan. `| B | bot-b | Beta task. |` drops that bot. The coverage list still says `included`. Mark a row as included only if it became a plan row. Otherwise mark it uncertain, which already blocks approval.

Smaller: a bot prompt that closes with `|` and then continues on the next line keeps a stray `|` in the text that is sent.

Add a failing test for each first. R1 hasn’t reviewed this head. R2 ran synthetic cases on Node 22 with no real window, input or microphone.

**Changes needed** on [PR #38](https://github.com/asifff113/The-Boss/pull/38) at `159bff0f2269c921406aaf5eb50e1baf0aa4905b`. The 8 submitted tests pass. In cases 1 to 5 the plan validates with no blocking issue, so a person could approve it.

## Text that is lost without a warning

1. **A one-page PDF loses everything.** `separateRepeatedEdges` returns early for fewer than 2 pages, so `body` is never set. `buildSyntheticPdf([{ body }])` gives 0 rows and can be approved. The same text as a page array gives 1 row. Refuse a plan with no rows too.
2. **A numbered list cuts the common prompt.** “Do these steps:\n1. Compare prices.\n2. List risks.\nEnd with a summary.” sends only “Do these steps:”. `isSectionHeading` treats every `N. text` line as a heading.
3. **A bot disappears.** Leave out the last `|` of a bot row. That bot is missing from the plan. A prompt that wraps to a second line is cut at the wrap.
4. **A damaged content stream is skipped.** `decodePdfStream` returns `""` when inflating fails. If another stream on the page is readable, “Never contact real people.” vanishes from the prompt. Mark the page unreadable.
5. **A scan with a running header counts as readable.** The header is text, the body is an image. `unreadable` stays false.

## The bridge to TB-37B

6. **A skip is forgotten.** Skip row-2, approve, then `toResearchStateInput`. The table promises 3 submissions, but row-2 arrives as `planned`.
7. **Only the first correction works.** Edited rows keep `revision: 1`. The second correction is refused as `superseded` and reuses the prompt reference of the first.
8. **Approval isn’t checked.** Both bridge functions accept an unapproved review. Undoing a skip and reordering return `ok: true` with no events. Refuse what the contract can’t express.

## Smaller

9. `$$500` in an input becomes `$500`, because `replaceAll` reads `$` patterns. Use a function as the replacement.
10. `limits.maxPages` says 50. 60 pages are accepted.

Any text that no row uses should block or be `uncertain`, not `excluded`. Add a failing test for each case first. The state contract is now version 2 in [#23](https://github.com/asifff113/The-Boss/pull/23).

R2 used synthetic input on Node 22. The [hosted run](https://github.com/asifff113/The-Boss/pull/38/checks) passed Windows, failed Ubuntu and two screens, and its macOS job was cancelled. The four prototype screens were not reviewed.

[Merge rules](merge.md) · [R2 checkpoint](r2-checkpoint.md)

## Additional independent review · 2 January 2027

**Binding checks disappear.** At the same #38 head, parse the six-page #18 fixture at `9ffb86ec` with `{ bindings: {} }`. All eight missing bindings correctly block the [parser](https://github.com/asifff113/The-Boss/blob/159bff0f2269c921406aaf5eb50e1baf0aa4905b/app/research-plan.js#L853-L860). Pass that plan to [createPlanReview(plan)](https://github.com/asifff113/The-Boss/blob/159bff0f2269c921406aaf5eb50e1baf0aa4905b/app/research-plan.js#L1261-L1276) without repeating the options. Blockers fall from eight to zero and a person approval succeeds. Preserve the exact binding constraints across review and edits, or refuse approval until the caller supplies the missing context. Test partial and absent bindings separately.

Isolated Node 24 probes matched all eight expected prompts from both extracted pages and synthetic binary PDF. With the earlier #23 contract at `b633e8d6`, the skip produced eight planned rows, two edits reused the same r2 reference and the second failed as superseded. Swapping the first two services produced no events. Repeating with #23 v2 at `11140bcd` and #18 at `4cdde232` reproduced all four issues, including the approval with missing bindings. No provider calls.
