[← TB](../README.md) · [Code](../app/project-preferences.js) · [Tests](../test/project-preferences.test.js)

# Project preferences

**This is a contract for contributors, not a feature.** TB can’t remember anything for a project yet. Nothing in the app uses this module. It settles what may be stored, who may add it and what forgetting means, before anyone builds the screen for it.

## What it keeps

A project has a name and up to 30 entries of up to 300 characters. An entry is one line about an `app`, a `folder`, a `style`, a `term` or anything else (`note`). TB keeps up to 20 projects. A full list refuses more. It never drops or cuts an entry.

| Memory | Lasts | Where |
| --- | --- | --- |
| The conversation | Up to 30 minutes, with one AI and model | Memory only |
| Unfinished tasks | Until done, stopped or dismissed | `tasks.json` |
| Project preferences | Until deleted or expired, with any AI | `project-preferences.json` |

The three never mix. A list with task progress or any other extra field is refused as a whole.

The file uses the system’s encryption, as `tasks.json` does. Without it, nothing is saved. Names and entries never go to a log or an error.

## Who may add an entry

Each entry keeps its `origin`: `typed`, `voice-command` or `settings`. Anything else is refused, including overheard speech, the AI’s own words, a page or a file. The module can’t check what it’s told, so the caller must set `origin` from where the words really came in, and never from their content.

`rememberCommand(text)` recognizes “remember for this project: …” and “remember for this project that …”, from the start of a request only.

Text that looks like a key or password is refused. That catches slips, not every secret.

## Use it

| Call | Effect |
| --- | --- |
| `load()` | Reads the file. Call it first. Until then, and after `unreadable`, every change is refused and nothing is sent |
| `addProject(name)`, `use(projectId)` | Adds or chooses a project. TB never guesses one. `use(null)` means none |
| `remember({ projectId, text, kind, origin, expiresAt })` | Adds an entry. Without `expiresAt` it stays until deleted |
| `edit(entryId, { text, kind, expiresAt, origin })` | Changes an entry. `expiresAt: null` removes the expiry |
| `forget(entryId)`, `forgetProject(projectId)`, `forgetAll()` | Deletes |
| `retry()` | Saves a deletion that couldn’t be saved |
| `list()` | A copy for the list that the person sees and edits |
| `forRequest()` | The text for the next request, or `""` |

Changes return `{ ok: true }` or `{ ok: false, reason }`.

## Forgetting

- **It counts at once.** If saving fails, `forRequest()` already leaves the entry out. The call returns `ok: false` and `unsaved` stays true, because the file still has the entry and a restart would bring it back. Tell the person and offer to try again.
- **Copies go too.** A save that was cut off can leave a temporary copy. Every save and every start removes those. If one can’t be removed, a deletion says `copy_left`.
- **An expired entry** isn’t sent from that moment. It leaves the file at the next change.
- **A damaged file** is never half used or written over. Only `forgetAll()` gets past it.

Deleting a file doesn’t wipe the disk or backups, and an AI service may keep what it was already sent.

## Before the app uses it

1. **Keep it out of the conversation.** Build `forRequest()` again for each request and never save it with the questions and answers. Otherwise a forgotten entry comes back with them. After forgetting, also end the current conversation, because an answer may repeat the entry.
2. **It’s not permission.** An entry never approves an action, opens a folder or changes a review. Its text goes to the AI as quoted data.
3. **It goes to whichever AI is connected,** as custom instructions do. A new connection gets the chosen project’s entries with its first request. The person must be able to see that before it happens.
4. **Draw the list first.** It’s a new screen, so it starts in `design/prototype.html`, with what happens on “no” and when saving fails.
5. Add the file to PRODUCT.md and SECURITY.md, and delete it with TB’s other data.
