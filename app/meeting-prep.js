// TB-26. Prepare a meeting and follow up.
//
// Everything here is local and dependency free. The caller supplies a calendar
// export and a notes file it already has permission to read, and the pack is
// produced from those two texts alone. Nothing in this module opens a network
// socket, connects a calendar or mail account, calls a provider, reads the
// screen or sends desktop input.
//
// The work is two separate stages, so a person can read the result before
// anything happens:
//
//   1. `prepareMeeting()` reads the export and the notes and returns an agenda,
//      the open questions, the linked documents, the conflicting dates and the
//      attendees who were expected but are not on the invitation.
//   2. `draftFollowUps()` turns the action lines of the same notes into drafts
//      with an owner and a due date. A draft is text. Nothing is ever sent.
//
// An owner that is not on the invitation, a missing owner and a due date that
// cannot be read are reported rather than guessed. `createSender()` exists so
// a caller can see where sending would belong; it is disabled and throws.
const SENDER_DISABLED = "ESendingDisabled";

function fail(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

// --- dates -----------------------------------------------------------------

const MONTHS = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};

const pad = (number) => String(number).padStart(2, "0");

// Accepts `2026-03-06` and `6 Mar 2026`. Anything else is not guessed.
function normalizeDate(value) {
  const text = String(value ?? "").trim();
  let match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (match) return `${match[1]}-${match[2]}-${match[3]}`;
  match = /^(\d{1,2})\s+([A-Za-z]{3})[a-z]*\s+(\d{4})$/.exec(text);
  if (match && MONTHS[match[2].toLowerCase()])
    return `${match[3]}-${pad(MONTHS[match[2].toLowerCase()])}-${pad(Number(match[1]))}`;
  return undefined;
}

// `20260302T090000`, `20260302T090000Z` and `20260302` (an all-day date).
// Times are compared as written: no time zone is converted.
function parseStamp(value) {
  const text = String(value ?? "").trim();
  const match = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?)?Z?$/.exec(
    text,
  );
  if (!match) return undefined;
  const date = `${match[1]}-${match[2]}-${match[3]}`;
  if (match[4] === undefined)
    return { date, time: undefined, minutes: undefined, allDay: true };
  const minutes = Number(match[4]) * 60 + Number(match[5]);
  return { date, time: `${match[4]}:${match[5]}`, minutes, allDay: false };
}

// --- calendar export -------------------------------------------------------

// A calendar export folds long lines by starting the continuation with a
// space. Join those back before reading a property.
function unfold(text) {
  const lines = [];
  for (const line of String(text ?? "").split(/\r?\n/)) {
    if (/^[ \t]/.test(line) && lines.length)
      lines[lines.length - 1] += line.trim();
    else lines.push(line);
  }
  return lines;
}

// `NAME;PARAM=VALUE;PARAM=VALUE:VALUE` -> { name, params, value }
function property(line) {
  const at = line.indexOf(":");
  if (at < 0) return undefined;
  const parts = line.slice(0, at).split(";");
  const params = {};
  for (const part of parts.slice(1)) {
    const equals = part.indexOf("=");
    if (equals > 0)
      params[part.slice(0, equals).toUpperCase()] = part
        .slice(equals + 1)
        .replace(/^"|"$/g, "");
  }
  return { name: parts[0].toUpperCase(), params, value: line.slice(at + 1) };
}

// An attendee without a common name is still somebody: the part of the address
// before `@` is used, and `unnamed` says that is what happened.
function attendeeName(params, value) {
  if (params.CN) return { name: params.CN.trim(), unnamed: false };
  const address = String(value).replace(/^mailto:/i, "");
  return { name: address.split("@")[0] || address, unnamed: true };
}

// Returns { events, problems }. An event without a start or a summary is
// reported as a problem and left out, because an agenda cannot be built on it.
function parseCalendar(text) {
  const events = [];
  const problems = [];
  let current;
  for (const [index, line] of unfold(text).entries()) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (/^BEGIN:VEVENT$/i.test(trimmed)) {
      current = { uid: "", summary: "", attendees: [], documents: [], raw: {} };
      continue;
    }
    if (/^END:VEVENT$/i.test(trimmed)) {
      const start = parseStamp(current.raw.DTSTART);
      const end = parseStamp(current.raw.DTEND);
      const event = {
        uid: current.uid,
        summary: current.summary,
        location: current.raw.LOCATION || "",
        organizer: current.organizer || "",
        start,
        end,
        attendees: current.attendees,
        documents: current.documents,
      };
      if (!start) problems.push({ line: index + 1, reason: "no start date" });
      else if (!event.summary)
        problems.push({ line: index + 1, reason: "no summary" });
      else events.push(event);
      current = undefined;
      continue;
    }
    if (!current) continue;
    const item = property(trimmed);
    if (!item) continue;
    if (item.name === "UID") current.uid = item.value.trim();
    else if (item.name === "SUMMARY") current.summary = item.value.trim();
    else if (item.name === "LOCATION") current.raw.LOCATION = item.value.trim();
    else if (item.name === "DTSTART" || item.name === "DTEND")
      current.raw[item.name] = item.value.trim();
    else if (item.name === "ATTENDEE") {
      const { name, unnamed } = attendeeName(item.params, item.value);
      current.attendees.push({
        name,
        email: String(item.value)
          .replace(/^mailto:/i, "")
          .trim(),
        required:
          (item.params.ROLE || "REQ-PARTICIPANT").toUpperCase() !==
          "OPT-PARTICIPANT",
        unnamed,
      });
    } else if (item.name === "ORGANIZER") {
      const { name } = attendeeName(item.params, item.value);
      current.organizer = name;
    } else if (item.name === "ATTACH")
      current.documents.push({
        title: item.params.FILENAME || item.value.trim(),
        reference: item.value.trim(),
      });
  }
  return { events, problems };
}

// --- notes -----------------------------------------------------------------

const PREFIX =
  /^(meeting|attendees|topic|question|doc|action|discussion)\s*:\s*(.*)$/i;

// One line per note. Unknown lines are kept as discussion and never become an
// agenda item, a question or an action.
function parseNotes(text) {
  const notes = {
    subject: "",
    expectedAttendees: [],
    topics: [],
    questions: [],
    documents: [],
    actions: [],
    discussion: [],
  };
  for (const raw of String(text ?? "").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const match = PREFIX.exec(line);
    if (!match) {
      notes.discussion.push(line);
      continue;
    }
    const kind = match[1].toLowerCase();
    const rest = match[2].trim();
    if (kind === "meeting") notes.subject = rest;
    else if (kind === "attendees")
      notes.expectedAttendees = rest
        .split(",")
        .map((name) => name.trim())
        .filter(Boolean);
    else if (kind === "topic") notes.topics.push(rest);
    else if (kind === "question") notes.questions.push(rest);
    else if (kind === "doc") {
      const arrow = rest.lastIndexOf("->");
      notes.documents.push(
        arrow < 0
          ? { title: rest, reference: rest }
          : {
              title: rest.slice(0, arrow).trim(),
              reference: rest.slice(arrow + 2).trim(),
            },
      );
    } else if (kind === "action") notes.actions.push(parseAction(rest));
    else notes.discussion.push(rest);
  }
  return notes;
}

// `Do the thing | owner: Name | due: 2026-03-06`. Both fields are optional,
// and both are reported when they are missing or unreadable.
function parseAction(text) {
  const parts = text.split("|").map((part) => part.trim());
  const action = { text: parts[0], owner: "", due: "" };
  for (const part of parts.slice(1)) {
    const match = /^(owner|due)\s*:\s*(.*)$/i.exec(part);
    if (!match) continue;
    if (match[1].toLowerCase() === "owner") action.owner = match[2].trim();
    else action.due = match[2].trim();
  }
  return action;
}

// --- conflicts -------------------------------------------------------------

function overlapMinutes(a, b) {
  if (!a.start || !b.start || a.start.minutes === undefined) return 0;
  const aEnd = a.end?.minutes ?? a.start.minutes;
  const bEnd = b.end?.minutes ?? b.start.minutes;
  return Math.max(
    0,
    Math.min(aEnd, bEnd) - Math.max(a.start.minutes, b.start.minutes),
  );
}

const sameName = (a, b) => a.toLowerCase() === b.toLowerCase();

// Two kinds of trouble are reported, and neither is resolved here:
//   overlap     two events whose times cross.
//   rescheduled one meeting that appears on two different dates.
function findConflicts(events) {
  const conflicts = [];
  for (let i = 0; i < events.length; i++)
    for (let j = i + 1; j < events.length; j++) {
      const a = events[i];
      const b = events[j];
      const shared = a.attendees
        .map((person) => person.name)
        .filter((name) =>
          b.attendees.some((person) => sameName(person.name, name)),
        );
      if (a.start.date === b.start.date) {
        const minutes = overlapMinutes(a, b);
        if (minutes > 0)
          conflicts.push({
            kind: "overlap",
            a: a.uid,
            b: b.uid,
            date: a.start.date,
            minutes,
            shared,
          });
      } else if (sameName(a.summary, b.summary))
        conflicts.push({
          kind: "rescheduled",
          a: a.uid,
          b: b.uid,
          dates: [a.start.date, b.start.date],
          shared,
        });
    }
  return conflicts;
}

// --- prepare ---------------------------------------------------------------

// input: { calendar, notes, uid }
// `uid` picks the meeting; without it the first event with a summary is used.
function prepareMeeting(input = {}) {
  const { events, problems } = parseCalendar(input.calendar);
  const notes = parseNotes(input.notes);
  const event =
    (input.uid && events.find((item) => item.uid === input.uid)) || events[0];
  if (!event)
    return { event: undefined, problems, conflicts: findConflicts(events) };

  const invited = event.attendees.map((person) => person.name);
  const missingAttendees = notes.expectedAttendees.filter(
    (name) => !invited.some((invitedName) => sameName(invitedName, name)),
  );
  const unknownOwners = notes.actions
    .filter((action) => action.owner)
    .filter((action) => !invited.some((name) => sameName(name, action.owner)))
    .map((action) => action.owner);
  const ownerless = notes.actions.filter((action) => !action.owner);

  const agenda = notes.topics.map((topic) => ({
    text: topic,
    source: "notes",
  }));
  if (notes.actions.length)
    agenda.push({ text: "Decisions, owners and due dates", source: "actions" });

  const openQuestions = notes.questions.map((question) => ({
    text: question,
    source: "notes",
  }));
  for (const action of ownerless)
    openQuestions.push({ text: `Who owns: ${action.text}`, source: "owner" });
  for (const owner of unknownOwners)
    openQuestions.push({
      text: `Is ${owner} joining? They own: ${
        notes.actions.find((action) => sameName(action.owner, owner)).text
      }`,
      source: "owner",
    });

  const documents = notes.documents.slice();
  for (const document of event.documents)
    if (!documents.some((item) => item.reference === document.reference))
      documents.push(document);

  return {
    subject: notes.subject || event.summary,
    event,
    agenda,
    openQuestions,
    documents,
    attendees: event.attendees,
    missingAttendees,
    unknownOwners,
    conflicts: findConflicts(events),
    problems,
  };
}

// --- follow-ups ------------------------------------------------------------

// Every action becomes one draft. A draft is text with an owner and a due
// date, and `state` is always "draft": this module has no way to send it.
function draftFollowUps(input = {}) {
  const notes = parseNotes(input.notes);
  const event = input.event;
  const invited = event ? event.attendees : [];
  const subject =
    input.subject || notes.subject || event?.summary || "the meeting";
  const drafts = [];
  const unresolvedOwners = [];
  for (const action of notes.actions) {
    const person = action.owner
      ? invited.find((item) => sameName(item.name, action.owner))
      : undefined;
    const due = action.due ? normalizeDate(action.due) : undefined;
    const reason = !action.owner
      ? "missing-owner"
      : person
        ? undefined
        : "unknown-owner";
    if (reason)
      unresolvedOwners.push({
        action: action.text,
        owner: action.owner,
        reason,
      });
    const to = person ? [person.email] : [];
    drafts.push({
      id: `draft-${drafts.length + 1}`,
      action: action.text,
      subject: `Follow-up: ${action.text}`,
      to,
      owner: person ? person.name : undefined,
      due,
      needsOwner: Boolean(reason),
      needsDue: !due,
      state: "draft",
      sent: false,
      body: body(subject, action.text, person?.name, due),
    });
  }
  return { subject, drafts, unresolvedOwners };
}

function body(subject, action, owner, due) {
  return [
    `Hi ${owner || "(owner to be confirmed)"},`,
    "",
    `Following up from ${subject}: ${action}.`,
    "",
    `Due: ${due || "(date to be confirmed)"}.`,
    "",
    "This is a draft. Nothing has been sent.",
  ].join("\n");
}

// Sending belongs to a person with an account. This seam stays disabled so a
// caller can see where it would go without any path existing to use it.
function createSender() {
  return {
    enabled: false,
    send() {
      throw fail(
        SENDER_DISABLED,
        "Sending is disabled. Drafts leave this module as text only.",
      );
    },
  };
}

// --- text ------------------------------------------------------------------

function toMarkdown(pack, followUps) {
  const lines = [`# ${pack.subject}`, ""];
  if (pack.event)
    lines.push(
      `When: ${pack.event.start.date} ${
        pack.event.start.time
          ? `${pack.event.start.time} (local, as exported)`
          : "(all day)"
      }`,
      `Where: ${pack.event.location || "(not stated)"}`,
      "",
    );
  lines.push("## Agenda", "");
  for (const [index, item] of pack.agenda.entries())
    lines.push(`${index + 1}. ${item.text}`);
  lines.push("", "## Open questions", "");
  for (const question of pack.openQuestions) lines.push(`- ${question.text}`);
  lines.push("", "## Linked documents", "");
  for (const document of pack.documents)
    lines.push(`- ${document.title} (${document.reference})`);
  lines.push("", "## Conflicts", "");
  if (!pack.conflicts.length) lines.push("- none");
  for (const conflict of pack.conflicts)
    lines.push(
      conflict.kind === "overlap"
        ? `- ${conflict.a} and ${conflict.b} overlap by ${conflict.minutes} minutes on ${conflict.date}`
        : `- ${conflict.a} and ${conflict.b} are the same meeting on ${conflict.dates.join(" and ")}`,
    );
  lines.push("", "## Missing attendees", "");
  if (!pack.missingAttendees.length) lines.push("- none");
  for (const name of pack.missingAttendees) lines.push(`- ${name}`);
  if (followUps) {
    lines.push("", "## Draft follow-ups", "");
    for (const draft of followUps.drafts) {
      lines.push(`### ${draft.subject}`, "", draft.body, "");
      if (draft.needsOwner)
        lines.push("Needs an owner before it can be sent.", "");
      if (draft.needsDue)
        lines.push("Needs a due date before it can be sent.", "");
    }
  }
  return lines.join("\n").replace(/\n+$/, "\n");
}

module.exports = {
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
};
