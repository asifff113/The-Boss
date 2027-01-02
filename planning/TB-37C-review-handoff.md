# TB-37C review for Antigravity 2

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
