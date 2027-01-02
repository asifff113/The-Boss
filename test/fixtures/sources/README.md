# TB-17 source fixtures

Five fictional local documents, none of them a real page. They stand in for the
"five approved pages or local documents" of the assignment so that no network,
provider or browser is involved.

| File                      | Stands for                                                         |
| ------------------------- | ------------------------------------------------------------------ |
| `01-harbor-authority.txt` | An agency page that states the ferry timetable and fare            |
| `02-operator-notice.txt`  | An operator notice that disagrees on the fare and the last sailing |
| `03-town-gazette.txt`     | A local paper that repeats the operator but is older               |
| `04-rider-forum.txt`      | A forum thread that omits the fare and the accessibility field     |
| `05-broken-mirror.txt`    | A page that could not be retrieved, reported as unavailable        |

Each document carries `Id`, `Title`, `Link`, `Retrieved` and then, after a `---`
line, one `Field: value` line per fact. `Status: unavailable` marks a page that
could not be read; its facts are ignored and every cell of that source becomes
an explicit unknown.

`expected.json` was written by hand from the fixture text. It is not produced by
the code under test.
