# Prepare a meeting and follow up (TB-26)

`app/meeting-prep.js` reads a calendar export and a notes file the caller already
has permission to read, and returns a meeting pack and draft follow-ups. It is a
pure, dependency-free module using Node built-ins only.

## What it does

- `prepareMeeting({ calendar, notes, uid })` returns the event, the agenda, the
  open questions, the linked documents, the conflicting dates, the attendees who
  were expected but are not on the invitation, the owners nobody can match to an
  invitation, and any line of the export that could not be read.
- `draftFollowUps({ notes, event, subject })` turns each `action:` line into one
  draft with an owner and a due date, and reports every owner it could not
  resolve.
- `parseCalendar(text)` reads a simple iCalendar export: folded lines are joined
  first, `UID`, `SUMMARY`, `LOCATION`, `DTSTART`, `DTEND`, `ORGANIZER`,
  `ATTENDEE` and `ATTACH` are read, and anything else is ignored.
- `parseNotes(text)` reads one note per line. `meeting:`, `attendees:`, `topic:`,
  `question:`, `doc:` and `action:` are understood; every other line stays as
  discussion and never becomes an agenda item, a question or an action.
- `findConflicts(events)` reports an `overlap` when two events on one date cross
  in time, and a `rescheduled` conflict when one meeting title appears on two
  different dates.
- `toMarkdown(pack, followUps)` writes the whole thing as text.

An action line is `Do the thing | owner: Name | due: 2026-03-06`. Both fields
are optional, and `6 Mar 2026` is accepted alongside `2026-03-06`.

## Safety rules

- **Drafts only.** Every draft has `state: "draft"` and `sent: false`, and its
  body ends with `This is a draft. Nothing has been sent.` No output of this
  module says or implies that an email was sent.
- **No accounts.** Nothing here connects a calendar, a mail account, a provider
  or a network socket. The caller supplies the text.
- **Sending is disabled.** `createSender()` returns a sender with
  `enabled: false` whose `send()` throws `ESendingDisabled`. It exists so a
  caller can see where sending would belong; there is no path that uses it.
- **Nothing is guessed.** A date that cannot be read stays unread, an owner who
  is not on the invitation is reported as unknown, and an action with no owner
  is reported rather than assigned. The invitation itself is never changed: a
  missing attendee is named in `missingAttendees`, not added to the event.
- **Times are as exported.** No time zone is converted, so two events are
  compared exactly as the export states them.

## What it deliberately does not do

- It does not send, schedule, invite, decline or update anything.
- It does not decide which of two conflicting meetings is the right one.
- It does not read a calendar application, a mail client or a screen.
- It does not infer an owner from a topic, a document or a discussion line.

## Tests

`node --test test/meeting-prep.test.js` uses the fictional export and notes in
`test/fixtures/meeting-prep/`. The expected values in
`test/fixtures/meeting-prep/expected.json` were written by hand from the fixture
text and are never produced by the code under test.
