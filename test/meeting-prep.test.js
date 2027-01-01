// TB-26. Every name, address and date here is fictional. The module reads two
// texts the caller already has and returns a meeting pack and draft follow-ups.
// No test connects a calendar, a mail account, a provider or a network socket,
// and none of them sends anything.
//
// The expected values live in test/fixtures/meeting-prep/expected.json and were
// written by hand from the fixture text, never produced by the code under test.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const {
  SENDER_DISABLED,
  createSender,
  draftFollowUps,
  findConflicts,
  normalizeDate,
  parseCalendar,
  parseNotes,
  parseStamp,
  prepareMeeting,
  toMarkdown,
} = require("../app/meeting-prep");

const FIXTURES = path.join(__dirname, "fixtures", "meeting-prep");
const CALENDAR = fs.readFileSync(path.join(FIXTURES, "calendar.ics"), "utf8");
const NOTES = fs.readFileSync(path.join(FIXTURES, "notes.txt"), "utf8");
const EXPECTED = JSON.parse(
  fs.readFileSync(path.join(FIXTURES, "expected.json"), "utf8"),
);

const pick = (draft) => ({
  id: draft.id,
  action: draft.action,
  subject: draft.subject,
  to: draft.to,
  owner: draft.owner ?? null,
  due: draft.due ?? null,
  needsOwner: draft.needsOwner,
  needsDue: draft.needsDue,
  state: draft.state,
  sent: draft.sent,
});

function pack() {
  const prepared = prepareMeeting({ calendar: CALENDAR, notes: NOTES });
  return {
    prepared,
    followUps: draftFollowUps({
      notes: NOTES,
      event: prepared.event,
      subject: prepared.subject,
    }),
  };
}

test("the export is read into events, attendees and attached documents", () => {
  const { events, problems } = parseCalendar(CALENDAR);
  assert.equal(events.length, 4);
  assert.deepEqual(
    events.map((event) => event.uid),
    ["ev-design-1", "ev-budget-1", "ev-design-2", "ev-allday"],
  );
  assert.deepEqual(
    problems.map((problem) => problem.reason).sort(),
    EXPECTED.problems.map((problem) => problem.reason).sort(),
  );

  const event = events[0];
  const expected = EXPECTED.event;
  assert.equal(event.summary, expected.summary);
  assert.equal(event.location, expected.location);
  assert.equal(event.organizer, expected.organizer);
  assert.equal(event.start.date, expected.date);
  assert.equal(event.start.time, expected.time);
  assert.equal(event.start.allDay, expected.allDay);
  assert.deepEqual(event.attendees, expected.attendees);
  assert.deepEqual(event.documents, [
    { title: "brief.pdf", reference: "docs/brief.pdf" },
  ]);
});

test("a folded line is joined before it is read", () => {
  const { events } = parseCalendar(
    [
      "BEGIN:VEVENT",
      "UID:x",
      "SUMMARY:Folded",
      "DTSTART:20260306T090000",
      "ATTENDEE;CN=Long Name:mailto:long@example.inval",
      " id",
      "END:VEVENT",
    ].join("\n"),
  );
  assert.equal(events[0].attendees[0].email, "long@example.invalid");
  assert.equal(events[0].attendees[0].name, "Long Name");
});

test("a person without a common name is named from the address and flagged", () => {
  const { events } = parseCalendar(CALENDAR);
  const unnamed = events[0].attendees.filter((person) => person.unnamed);
  assert.deepEqual(
    unnamed.map((person) => person.name),
    ["sam.li"],
  );
  // The folded line still keeps the name the export gave it.
  assert.equal(events[0].attendees[1].name, "Ben Okafor");
  assert.equal(events[0].attendees[2].required, false);
});

test("stamps are read as written, and an all-day date has no time", () => {
  assert.deepEqual(parseStamp("20260306T090000"), {
    date: "2026-03-06",
    time: "09:00",
    minutes: 540,
    allDay: false,
  });
  assert.deepEqual(parseStamp("20260306T090000Z"), {
    date: "2026-03-06",
    time: "09:00",
    minutes: 540,
    allDay: false,
  });
  assert.deepEqual(parseStamp("20260306"), {
    date: "2026-03-06",
    time: undefined,
    minutes: undefined,
    allDay: true,
  });
  assert.equal(parseStamp("6 March 2026"), undefined);
  assert.equal(parseStamp(""), undefined);
  assert.equal(normalizeDate("2026-03-06"), "2026-03-06");
  assert.equal(normalizeDate("6 Mar 2026"), "2026-03-06");
  assert.equal(normalizeDate("next Friday"), undefined);
});

test("conflicting dates are reported, never resolved", () => {
  const { events } = parseCalendar(CALENDAR);
  assert.deepEqual(findConflicts(events), EXPECTED.conflicts);
  const overlap = EXPECTED.conflicts.find((item) => item.kind === "overlap");
  assert.equal(overlap.minutes, 30);
  assert.deepEqual(overlap.shared, ["Ana Ruiz"]);
});

test("two events that only touch are not a conflict", () => {
  const calendar = [
    "BEGIN:VEVENT",
    "UID:a",
    "SUMMARY:One",
    "DTSTART:20260306T090000",
    "DTEND:20260306T100000",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:b",
    "SUMMARY:Two",
    "DTSTART:20260306T100000",
    "DTEND:20260306T110000",
    "END:VEVENT",
  ].join("\n");
  assert.deepEqual(findConflicts(parseCalendar(calendar).events), []);
});

test("the pack has an agenda, open questions and linked documents", () => {
  const { prepared } = pack();
  assert.equal(prepared.subject, EXPECTED.subject);
  assert.deepEqual(
    prepared.agenda.map((item) => item.text),
    EXPECTED.agenda,
  );
  assert.deepEqual(
    prepared.openQuestions.map((item) => item.text),
    EXPECTED.openQuestions,
  );
  assert.deepEqual(prepared.documents, EXPECTED.documents);
});

test("missing attendees are named, not added to the invitation", () => {
  const { prepared } = pack();
  assert.deepEqual(prepared.missingAttendees, EXPECTED.missingAttendees);
  assert.deepEqual(prepared.unknownOwners, EXPECTED.unknownOwners);
  // The invitation is the export's, unchanged.
  assert.equal(
    prepared.event.attendees.some((person) => person.name === "Cara Singh"),
    false,
  );
});

test("a uid picks the meeting, and an unknown one falls back to the first", () => {
  const second = prepareMeeting({
    calendar: CALENDAR,
    notes: NOTES,
    uid: "ev-budget-1",
  });
  assert.equal(second.event.uid, "ev-budget-1");
  const missing = prepareMeeting({
    calendar: CALENDAR,
    notes: NOTES,
    uid: "no-such-uid",
  });
  assert.equal(missing.event.uid, "ev-design-1");
  const empty = prepareMeeting({});
  assert.equal(empty.event, undefined);
});

test("unknown owners are identified and left without an address", () => {
  const { followUps } = pack();
  assert.deepEqual(followUps.drafts.map(pick), EXPECTED.drafts);
  assert.deepEqual(followUps.unresolvedOwners, EXPECTED.unresolvedOwners);
});

test("drafts never claim that anything was sent", () => {
  const { followUps } = pack();
  for (const draft of followUps.drafts) {
    assert.equal(draft.state, "draft");
    assert.equal(draft.sent, false);
    assert.match(draft.body, /This is a draft\. Nothing has been sent\./);
  }
  const text = JSON.stringify(followUps);
  assert.equal(/"sent":true/.test(text), false);
});

test("a draft that cannot be addressed says what it still needs", () => {
  const { followUps } = pack();
  const [budget, venue, timeline, notes] = followUps.drafts;
  assert.deepEqual(budget.to, ["ana.ruiz@example.invalid"]);
  assert.equal(budget.needsOwner, false);
  assert.equal(budget.needsDue, false);
  assert.equal(venue.needsOwner, true);
  assert.deepEqual(venue.to, []);
  assert.equal(timeline.needsOwner, true);
  assert.equal(timeline.needsDue, false);
  assert.equal(notes.needsOwner, true);
  assert.equal(notes.needsDue, true);
  assert.match(notes.body, /date to be confirmed/);
  assert.match(timeline.body, /owner to be confirmed/);
});

test("notes that name nothing produce no draft and no question", () => {
  const notes = parseNotes("meeting: Empty\nsome free text\n");
  assert.deepEqual(notes.actions, []);
  assert.deepEqual(notes.topics, []);
  assert.deepEqual(notes.discussion, ["some free text"]);
  const prepared = prepareMeeting({
    calendar: CALENDAR,
    notes: "meeting: Empty\n",
    uid: "ev-design-1",
  });
  assert.deepEqual(prepared.agenda, []);
  assert.deepEqual(prepared.openQuestions, []);
  assert.deepEqual(prepared.missingAttendees, []);
  const followUps = draftFollowUps({ notes: "meeting: Empty\n" });
  assert.deepEqual(followUps.drafts, []);
  assert.deepEqual(followUps.unresolvedOwners, []);
});

test("sending is a disabled seam that refuses", () => {
  const sender = createSender();
  assert.equal(sender.enabled, false);
  assert.throws(
    () => sender.send({ to: ["nobody@example.invalid"] }),
    (error) => {
      assert.equal(error.code, SENDER_DISABLED);
      assert.match(error.message, /disabled/i);
      return true;
    },
  );
});

test("the markdown pack carries every report the test asks for", () => {
  const { prepared, followUps } = pack();
  const text = toMarkdown(prepared, followUps);
  assert.match(text, /^# Design review$/m);
  assert.match(text, /When: 2026-03-06 09:00 \(local, as exported\)/);
  assert.match(text, /Where: Room 2/);
  assert.match(text, /1\. What changed since the last review/);
  assert.match(text, /## Open questions/);
  assert.match(text, /- Who owns: Update the timeline/);
  assert.match(text, /- Agenda 2026 \(docs\/agenda-2026\.md\)/);
  assert.match(text, /overlap by 30 minutes on 2026-03-06/);
  assert.match(text, /same meeting on 2026-03-06 and 2026-03-09/);
  assert.match(text, /## Missing attendees\n\n- Cara Singh/);
  assert.match(text, /### Follow-up: Draft the budget/);
  assert.match(text, /Needs an owner before it can be sent\./);
  assert.match(text, /Needs a due date before it can be sent\./);
});
