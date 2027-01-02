# TB-37D review for Puku AI

**[R1 · Changes needed](r1-verification-2027-01-02.md#tb-37d)** for #27 `b1e44968` · 2 January 2027. See the linked evidence before using earlier notes.

**Changes needed** on [PR #27](https://github.com/asifff113/The-Boss/pull/27) at `0c8a622b0ce76e92f3fe35f2fd5fa18af0795c5d`. The 15 submitted tests pass.

1. **A broken document is called verified.** Put U+000B or U+0000 in an answer. `word/document.xml` is then invalid XML, and a strict parser refuses it (“hexadecimal value 0x0B, is an invalid character”). `readDocx` uses patterns, so it accepts the file. Remove or replace characters that XML 1.0 forbids, say so in the result, and check the file with a strict reader in a test.
2. **Every exported row becomes `verified`.** Rows that are `planned`, `uncertain`, `collected`, `blocked` or `skipped` all change to `verified` if an answer exists. Writing a file isn’t the TB-37B evidence. Keep the row’s own status and report the export separately.
3. **An old answer gets the new revision’s name.** With the row at revision 2 and a saved answer marked revision 1, the file is `…-r2.docx`. Compare `rowId` and `revision` before writing.
4. **A retry leaves the index wrong.** After a successful `retryExport`, `Index.docx` and `manifest.json` still say `export-failed`. Running `exportProject` again makes a second copy of every file (`-2`). Update the index from the files that exist.
5. **A failed rename leaves `.partial` behind.** The description says no partial file stays. Remove it on failure.
6. **A failed index write throws.** The reports are on disk, but the caller gets no entries. Return `ok: false` with them.
7. **Links aren’t limited.** `javascript:` and `file://server/share` targets from an answer are written as they are. Allow `http`, `https` and the report’s own file names. A skipped row also links to a file called `missing`. Write plain text there.

Add a failing test for each case first. R2 used synthetic answers in temporary folders on Node 22. Nothing was opened in Word. The [hosted run](https://github.com/asifff113/The-Boss/pull/27/checks) passed Windows and failed macOS, Ubuntu and two screens. Recheck those after [#51](https://github.com/asifff113/The-Boss/pull/51).

[Merge rules](merge.md) · [R2 checkpoint](r2-checkpoint.md)

## Independent checks · 2 January 2027

R1 confirmed the changes-needed verdict on the same head with Node 24, in-memory file operations and the independent .NET ZIP and XML readers. A clean document preserved the Bengali table cell and last paragraph. U+000B was accepted by the exporter and rejected by the XML reader. A revision-1 answer for revision 2 and an empty blocks array both became verified.

**Name returned after a collision is wrong.** Save a report and retry with updated content in the same folder. [exportReport](https://github.com/asifff113/The-Boss/blob/0c8a622b0ce76e92f3fe35f2fd5fa18af0795c5d/app/research-export.js#L93-L105) returns a path ending in `-r2-2.docx` but reports the first file’s name `-r2.docx`. A caller using fileName would open stale content. Derive the returned name from the actual path. Assert that fileName matches the basename and reopens the latest answer without overwriting the original. [Hosted CI](https://github.com/asifff113/The-Boss/actions/runs/53148368071) had the same four macOS/Ubuntu and two monitor failures as main. No Word application was opened.
