# Review of nine independent tools · For Puku AI

R2’s first review, 2 January 2027. **All nine need changes.** The last three were added the same day. Each was tested combined with main `ac6a26cd`, on Windows with Node 22, using made-up data and throwaway folders. None of these modules is connected to the app yet, so nobody is affected today. Write a failing test for each finding before fixing it, and return the new head to R2.

Start with **#34**, which can destroy a file.

## TB-25 · Folder organizer · [#34](https://github.com/asifff113/The-Boss/pull/34)

Head `a9e5605a276825ba572079eda1cbd00a8e6581a0`. 17 of 17 tests pass.

1. **A move can overwrite a different file.** `sameFile` compares `ino` from a plain `statSync`. Windows file numbers go past what a JavaScript number holds, so two files can look like one. On a drive whose slots had been reused 90 times, files `26740122788211352` and `26740122788211353` matched. `move("f1", "f2")` succeeded, and the content of `f2` was gone. Use `statSync(path, { bigint: true })`, and also require that the two names differ only in case.
2. **A failed move leaves a second copy.** While another program has the file open without sharing deletion, the copy works and deleting the original fails. The journal says `failed`, `EBUSY`, and both files stay. Undo and resume ignore the extra copy. A crash between the two steps does the same, and the next run then reports `EExists` forever. Remove the copy on failure, or record it. A plain rename within the folder would avoid most of this and also keep the creation date, which is lost now.
3. **The journal is lost when a run is interrupted.** `apply` returns it only at the end. One bad operation throws after earlier files have moved, so nothing can undo them. Check the whole batch first, and hand each record to the caller before and after its move.
4. **Names are damaged.** `.env` becomes `env` and `.gitignore` becomes `gitignore`. A name of 209 characters loses its `.pdf`. “ con.txt” is renamed to the reserved `con.txt`, because only the old name is checked.
5. **A file that changed after approval is still moved.** `apply` has the approved fingerprint but never compares it.

## TB-24 · Edit a selection · [#31](https://github.com/asifff113/The-Boss/pull/31)

Head `4a0372183920a253f9652130ed4bfe8c37c180f9`. 11 of 11 tests pass.

1. **Whole lines run into the next paragraph.** Select “Milk\nEggs\n” before “Next paragraph” and make a checklist. The result ends in `- [ ] EggsNext paragraph`. Tables do the same. Keep the line break at the end of the selection.
2. **Values land under the wrong column.** `"\tJan\tFeb\nNorth\t5\t"` becomes a table with North under Jan and 5 under Feb, because empty cells at both ends are dropped. Keep empty cells for tabs, or refuse.
3. **A checklist can’t be made twice.** `- [x] Paid rent` becomes `- [ ] [x] Paid rent`. Windows line endings inside the selection are also changed, so a document ends up with both kinds.
4. **Rewrite and translate can’t use a real AI.** An async function is refused with “returned no text”. Support a promise, or state that the caller must wait for the text first.

Smaller: the diff of 6,000 words took 1.5 seconds and about 600 MB. Set a limit.

## TB-16 · Invoices to CSV · [#29](https://github.com/asifff113/The-Boss/pull/29)

Head `91991915cad144dd6b4bc6399b645ac34cc2bfae`. 11 of 11 tests pass.

1. **€12,50 becomes 1250.00 with status `ok`.** Commas are always removed. `$1,2,3` becomes 123.00. Accept a comma only between groups of three digits. Otherwise mark the amount unresolved.
2. **Doubtful rows say `ok`.** “Total: $100.00” with “Amount due: $40.00” gives 100.00 and `ok`. “Currency: CAD” with `$100.00` gives USD and `ok`. `$100.00` with “Currency: EUR” gives EUR and `ok`. Only the `uncertain` column shows it. Give these rows a status that asks for a check.
3. **Impossible dates pass.** `2026-13-45` and “31 Feb 2026” are `ok`.
4. **A vendor can run a formula.** A vendor called `=HYPERLINK(…)` is written as it is, and a spreadsheet will run it. Neutralize text cells that start with `=`, `+`, `-` or `@`.

## TB-26 · Meeting pack · [#36](https://github.com/asifff113/The-Boss/pull/36)

Head `e72473a202c8012ca4d202ce4174ba851f9cadc5`. 15 of 15 tests pass.

1. **The wrong meeting is prepared without a word.** If `uid` isn’t in the calendar, the first event is used and `problems` is empty. Return no event and say why.
2. **The time can be wrong.** `20260306T140000Z` is UTC but is shown as “14:00 (local, as exported)”. 09:00 in New York and 09:00 in Dhaka are reported as a 60 minute overlap. Show the zone, and don’t compare times from different zones.
3. **An alarm renames the meeting.** A reminder inside the event replaces its name with “Alarm notification” and adds its address as an attendee. Skip nested blocks.
4. **A cancelled meeting looks normal.** `STATUS:CANCELLED` is ignored.
5. **A draft can go to the wrong person.** With two attendees called Sam Lee, the first one gets it and `needsOwner` is false. Ask instead. A due date of `2026-02-31` is also accepted.

Smaller: a line folded at a space loses the space, so “design review” becomes “designreview”.

## TB-17 · Source comparison · [#30](https://github.com/asifff113/The-Boss/pull/30)

Head `9882a8521570e0a94d547d9889d15ba0db88ed95`. 12 of 12 tests pass.

1. **Old facts get a new date.** Refresh only the Fare row from a source read in June. The report then lists that source as “retrieved 2026-06-01”, but its Hours cell is still from March. The data has the right date for each cell, and the report doesn’t show it. Show the date per cell, or list each retrieval.
2. **A source that contradicts itself looks certain.** “Fare: 10” and “Fare: 99” in one document give 99. Conflicts is empty and the report never mentions 10. The note exists in the data, so show it and count it as a conflict.
3. **An unavailable page can supply facts.** “Status: unavailable (404)” counts as available. Accept only known values, and treat anything else as unavailable.

## TB-31 · Installation diagnosis · [#41](https://github.com/asifff113/The-Boss/pull/41)

Head `50fa289b6997a1393ec9a190088da814018f9b6a`. 14 of 14 tests pass.

1. **Private text can reach the report.** The docs promise that paths and tokens can’t. A model called `C:/Users/jane.doe/models/private.gguf` or `sk-live-0123456789abcdef` is printed in full. Version `1.0.0-jane.doe` is too. Use a list of known model names, or number them as the devices are.
2. **Missing information counts as fine.** Without `helpers` and `models`, those rows disappear and `summary.ok` is true. Report them as unknown.
3. **Kept settings are reported as lost.** A setting that holds a list, such as `["en","bn"]`, is compared by identity and always counts as lost.

## TB-30 · Past work index · [#40](https://github.com/asifff113/The-Boss/pull/40)

Head `3df547a1baaad95a15d07b684d28f3de8e6829d2`. 24 of 24 tests pass.

1. **An excluded project can still appear.** Excluding “Clinic” doesn’t stop “clinic”. The entry is stored and found, because search ignores case and exclusion doesn’t. This breaks the acceptance test. Compare names in one normalized form everywhere.
2. **An edited file is reported as missing.** If a file at the same path has new content, its state is `missing`. Check the path as well, and call it changed.
3. **A copy takes over.** If the original is in place and a copy with the same content is listed first, the entry moves to the copy’s path. Keep the original path while it exists.
4. **Bangla search finds the wrong words.** Vowel signs split a word, so “কাল” finds “কি লাগবে”. Include combining marks (`\p{M}`) in words.

C still has to review retention and deletion.

## TB-34 · Handoff package · [#45](https://github.com/asifff113/The-Boss/pull/45)

Head `7d2acc60edd6498f3fd3e00de4cf61ceca021070`. 25 of 25 tests pass.

1. **Bad results are verified.** Each of these returned `verified`: head commit “banana”, a head equal to the base although files changed, a test with 0 passed and 0 failed, and a test listed as failed and then again as passed.
2. **A conflicting edit can hide.** One agent changes `app/a.js` and another changes `./app/a.js` differently. Both pass. `../../other/a.js` is also accepted. Normalize paths and refuse any outside the project.
3. **An agent can’t correct its work.** If it returns the same file again with a fix, it conflicts with its own first version and stays rejected.
4. **Two kinds of key get through.** Strings shaped like GitHub’s `github_pat_` tokens and Google’s `AIza` keys aren’t found.
5. **A line break breaks the package.** A context item with two lines is accepted, but the other machine reads a different revision and refuses it.

## TB-12 · Model capability scorecard · [#28](https://github.com/asifff113/The-Boss/pull/28)

Head `53f74fc75d614320d2d70a52865855b330d56cee`. 11 of 11 tests pass.

1. **A real probe can’t be connected.** `runChecks` doesn’t wait for async answers, so a probe that calls a model returns `wrong-type`.
2. **An answer to another question counts.** Asked about `imageInput`, a probe that returns a passed `text` row is accepted as `text`. Require the same check.
3. **The reason can hold anything.** The module says that a scorecard can’t leak content, but `reason` keeps any text. Use a fixed list of reasons.
4. **Results can contradict each other.** With image input rejected and small targets passed, small targets show as `tested`. A model whose text check failed gets the grade `unknown`, although that was measured.

## TB-07 · Timing summary · [#25](https://github.com/asifff113/The-Boss/pull/25) with [#49](https://github.com/asifff113/The-Boss/pull/49)

Heads `2544e954e6bc9b4c62ed493934ec1c8b17f855f5` and `080172db1a102998081c36b79c6d54d8824ea144`. The tests of both pass. #49 contains #25 and fixes missing trial pairs and unclear `wrongAction` values. [R1’s findings](r1-verification-2027-01-02.md) on malformed input still apply. R2 adds two that remain in #49:

1. **An unknown cost counts as free.** A model request without `costUsd` is added as 0. The task asks for the cost, so report how many rows have none, or refuse them for model requests.
2. **An impossible order is accepted.** A first feedback at 1,000 ms with a final result at 100 ms counts as valid. Refuse rows whose final result comes before another phase.

A summary also says `complete` when every run failed or 1,000 other rows were rejected. That only means enough pairs. Rename it or say so. Merge both as one PR, #49, once it targets main.
