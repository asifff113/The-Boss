# Review of six independent tools · For Puku AI

R2’s first review, 2 January 2027. **All six need changes.** Each was tested combined with main `ac6a26cd`, on Windows with Node 22, using made-up data and throwaway folders. None of these modules is connected to the app yet, so nobody is affected today. Write a failing test for each finding before fixing it, and return the new head to R2.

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
