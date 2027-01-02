# R1 review checkpoint

Temporary R1 coverage by ChatGPT at Asif’s request. [Claude holds R2](r2-checkpoint.md) and controls merging. This checkpoint is independent of the R2 generation. No review by this session counts twice.

## 2 January 2027

- [#51 verdict](TB-01-review-handoff.md) at `e353ee275bfccb9b82648d65d526bd2683357eed` — step 10 fix passes code review. Check [hosted attempts](https://github.com/asifff113/The-Boss/actions/runs/53243800507) before merging. Earlier revisions do not count.
- [#38 additional evidence](TB-37C-review-handoff.md) — exact bindings dropped at review creation. Changes needed.
- [#20 preview](TB-02-review-handoff.md) at `d747deebd21748c01fcd389991ffa8552ed710a3` — changes needed. Missing and conflicting target identities reached the mock runner.
- [#15 voice](TB-03-review-handoff.md) at `d1ec7734e67864d0ec7ee099a875b8c900fedf1b` on #14 — changes needed. Wake-only and persistent paths both routed filler after a wake prefix.
- [#27 DOCX cross-check](TB-37D-review-handoff.md) — confirmed invalid XML and stale answers, plus a filename mismatch on retry.
- [#49 timing](https://github.com/asifff113/The-Boss/pull/49) at `080172db1a102998081c36b79c6d54d8824ea144` on [#25](https://github.com/asifff113/The-Boss/pull/25) at `2544e954e6bc9b4c62ed493934ec1c8b17f855f5` — **pass for offline summarization only**. In-memory Node 24 run passed 26/26 supplied tests. Recalculated median, p95, failure and wrong-action counts independently on 240 synthetic rows across four routes, 30 matched cold/warm pairs per route. No real end-to-end latency measurement or collection hooks demonstrated. [Hosted Windows passed](https://github.com/asifff113/The-Boss/actions/runs/53225584836). Ubuntu and macOS match the four baseline failures. Two screens skipped. Recheck the child against updated main after its parent.
- At 03:57 UTC #51 attempt 1 still had three desktop jobs running. Two screens passed. R2 owns reruns and guarded merging. Next refresh changed heads, then review [TB-09](09.md) per the [R1 queue](workers/chatgpt-1.md). Read the current remote checkpoint before continuing.
