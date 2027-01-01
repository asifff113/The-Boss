# First assignments

Use the [task index](README.md) and assign one block per worker. A task ID such as TB-03 is a roadmap number. GitHub PR numbers are separate. Look up the current branch and PR state before acting. Each block below describes one assignment only.

## A · Shared CI

```text
Work on TB-01 in asifff113/The-Boss. Read planning/01.md from planning/tb-tasks and AGENTS.md from latest main. Start a fresh branch from main. Compare the main run with the run for PR #14. Reproduce one shared app or browser command failure on Node 24 with fake inputs. Find the root cause and fix that family only, add regression tests, and leave other failures clearly recorded. No weakening checks. Leave feature branches alone. Real OS input only on disposable GitHub-hosted runners. Return the diff, exact SHA, tests and remaining failures. No merging, publishing or installing.
```

## B · Wake alias

```text
Review TB-03 in asifff113/The-Boss. Read planning/03.md from planning/tb-tasks and AGENTS.md from latest main. Inspect PR #14 at its current SHA. If another author is active, return a focused review and test cases only. Otherwise prepare an isolated follow-up for any confirmed gaps. Check both wake spellings, disabled wake, first utterance, two-turn wake, quoted speech, side talk, repeated wake and preserving the command suffix. Use synthetic tests. No real mic, personal desktop input, changes to common CI, duplicate feature PR, merge or release. Report the exact SHA and evidence.
```

## P · Research fixture

```text
Work on TB-37A only in asifff113/The-Boss. Read planning/37-stages.md from planning/tb-tasks and AGENTS.md from latest main. Create only a fictional brief as extracted page text, the expected eight-job plan, correction scenario and independent consistency tests under test/. Use Node 24 built-ins, English and Bangla examples, no dependencies, app changes, external calls or real accounts. Provide files as a patch if repository access is unavailable. Return changed paths, the exact test command, results and limitations. This is a test fixture, not a working research feature. No merging, publishing or installing.
```

## C · Recovery review

```text
Review only TB-06 in asifff113/The-Boss. Read planning/06.md and planning/37-stages.md from planning/tb-tasks and inspect the latest PR #8 diff against current main. Identify the highest-risk point for losing or repeating a submission. Show the code path with file and line references, the smallest failing test to write, and the minimum recovery fields needed by TB-05 and TB-37. Separate observed behavior from hypotheses. Stay under 400 words. No edits or live testing.
```

## Independent verification

```text
Review just the assigned task, the exact proposed diff and the test evidence at the supplied SHA. Compare with the task's acceptance test and base branch failures. Check for missing negative tests, weakened assertions, duplicated writes, cancellation races, stale data and accidental scope expansion where relevant. Return pass, changes needed or insufficient evidence. Give a file and line, a concrete failure case and the smallest fix for each blocker. Do not implement, merge or release. Keep the review under 300 words.
```

## If a coding tool cannot reach the planning branch

Fetch the branch from the verified asifff113/The-Boss remote, then read the relevant Markdown file directly with Git. For a fresh clone with the default remote name, these commands leave the working tree unchanged.

```sh
git fetch origin planning/tb-tasks
git show FETCH_HEAD:planning/README.md
git show FETCH_HEAD:planning/37-stages.md
```

If the remote has a different name, use its actual name. A chat-only assistant can use the relevant Markdown text and return a patch. Never treat a proposed patch as a tested branch.
