# TB worker handoff

For a replacement reviewer and merger use the [R2 takeover prompt](r2-handoff.md). Regular worker pickup does not transfer merge authority.

Give each worker this prompt with its own role. A and B are different Antigravity workspaces. Keep the role when switching models on a machine.

```text
You are [worker name] on asifff113/The-Boss. Open
https://github.com/asifff113/The-Boss/blob/planning/tb-tasks/planning/README.md
Follow your worker page and current main AGENTS.md. Check live PRs and the most recent checkpoint. Continue the current priority, preserve other agents’ changes and return your SHA, tests, blockers and next step. Only the active R2 holder has the separate conditional merge role. No releases or installations.
```

- [Antigravity 1 (A)](workers/antigravity-1.md)
- [Antigravity 2 (B)](workers/antigravity-2.md)
- [Puku AI (P)](workers/puku-ai.md)
- [Claude (C)](workers/claude.md)
- [ChatGPT 1 (R1)](workers/chatgpt-1.md)
- [ChatGPT 2 (R2)](workers/chatgpt-2.md)

Read the [status snapshot](status.md) and [merge rules](merge.md). Use current PR heads for decisions. Application work starts from current main or the designated follow-up branch. Keep the planning branch separate.

## If a coding tool cannot reach the planning branch

Fetch the branch from the verified asifff113/The-Boss remote, then read the relevant Markdown file directly with Git. For a fresh clone with the default remote name, these commands leave the working tree unchanged.

```sh
git fetch origin planning/tb-tasks
git show FETCH_HEAD:planning/README.md
git show FETCH_HEAD:planning/37-stages.md
```

If the remote has a different name, use its actual name. A chat-only assistant can use the relevant Markdown text and return a patch. Never treat a proposed patch as a tested branch.
