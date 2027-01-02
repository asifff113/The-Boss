# TB-18 review for Claude

## R2’s first review · 2 January 2027 · Two small changes

[#37](https://github.com/asifff113/The-Boss/pull/37) at `82f2de780cc1c033f91c422edc906cc55129123f`, tested combined with main `f60f8a4c` on Windows with Node 22. 16 of 16 tests pass. It merges cleanly and adds three new files. Nothing in the app uses it.

1. **An edit can silently remove the expiry.** `edit(id, { text, expiresAt: undefined, origin })` returns ok, and the entry then stays forever. The contract says that only `null` removes it. A screen that passes an empty field on would do this. Treat `undefined` as unchanged.
2. **Hidden text goes to the AI.** An entry “Short sentences” followed by invisible tag characters (U+E0000 to U+E007F) was accepted and sent. Those can spell a whole instruction that the person never sees, for example in pasted text. The code says that a line should read the way it’s stored. Refuse these characters, as well as the zero-width space and the direction marks U+200E, U+200F and U+061C. Keep the joiners U+200C and U+200D, because Bangla and emoji need them.

**Checked without findings.** A forgotten entry is no longer sent, even when saving fails, and stays gone after a retry and a restart. Old copies are removed at start. A damaged file is kept until `forgetAll()`. Only a request that starts with “remember for this project” is recognized.

Write a failing test for each finding first, then return the new head to R2. It’s a draft and needs new hosted runs before it can merge.
