const test = require("node:test");
const assert = require("node:assert/strict");
const {
  Agenda,
  Task,
  corrects,
  goBackTo,
  inspectUncertain,
  taskCommand,
} = require("../app/agenda");

test("a long task can roll over after 90 minutes only with fresh verified progress", () => {
  const task = new Task("Organize the test files", "local");
  task.begin(0);
  assert.equal(task.canContinue(60_000), false);
  task.verify("click", undefined, 20_000);
  assert.equal(task.canContinue(60_000), false);
  task.verify("type", undefined, 50_000);
  assert.equal(task.canContinue(60_000), true);

  const ninetyMinutes = 90 * 60_000;
  task.begin(ninetyMinutes - 60_000);
  assert.equal(task.canContinue(ninetyMinutes), false);
  task.verify("click", undefined, ninetyMinutes - 30_000);
  task.verify("scroll", undefined, ninetyMinutes - 20_000);
  assert.equal(task.canContinue(ninetyMinutes), true);
  assert.equal(task.canContinue(ninetyMinutes + 3 * 60_000), false);

  const send = task.dispatch("press", "send");
  assert.equal(task.canContinue(ninetyMinutes), false);
  task.verify("press", send, ninetyMinutes);
  assert.equal(task.canContinue(ninetyMinutes), true);
  task.begin(ninetyMinutes + 1);
  task.verify("click", undefined, 120 * 60_000 - 2000);
  task.verify("type", undefined, 120 * 60_000 - 1000);
  assert.equal(task.canContinue(120 * 60_000), false);
});

test("only whole sentences about the work itself manage it", () => {
  for (const [text, following] of [
    ["After that, open Calculator.", "open Calculator"],
    ["and then close the window", "close the window"],
    ["When you’re done, scroll down please", "scroll down"],
    ["once that's finished then play music", "play music"],
    ["Next, open downloads", "open downloads"],
  ])
    assert.deepEqual(taskCommand(text), { kind: "after", text: following });
  for (const text of [
    "Carry on.",
    "continue",
    "Okay, keep going!",
    "Go back to the previous task",
    "Finish your previous task.",
    "continue the previous steps",
  ])
    assert.deepEqual(taskCommand(text), { kind: "resume" }, text);
  for (const text of ["Pause.", "pause this task", "Pause the current task"])
    assert.deepEqual(taskCommand(text), { kind: "pause" }, text);
  for (const text of [
    "Scratch that",
    "Never mind.",
    "nevermind",
    "Don’t finish the previous task",
  ])
    assert.deepEqual(taskCommand(text), { kind: "drop" }, text);
  for (const text of [
    "Next song",
    "Finish the report",
    "Pause the video",
    "Continue to the next page",
    "Go back to the first page",
    "Forget it all and open Notes",
    "Open the file after that one",
    "after that",
    "",
    undefined,
  ])
    assert.equal(taskCommand(text), undefined, text);
});

test("a correction belongs to the work under way", () => {
  for (const text of [
    "No, make it green",
    "Actually the other one",
    "I meant Tuesday",
    "Make it bigger",
    "Also add milk",
    "Use the blue one instead",
  ])
    assert(corrects(text), text);
  for (const text of [
    "Open Calculator",
    "What time is it?",
    "Note this down",
    "Play some music",
    "Also open Calculator",
    "And start screen recording",
  ])
    assert(!corrects(text), text);
});

test("paused work comes back latest first, once, however long it takes", () => {
  const agenda = new Agenda();
  const house = new Task("Draw a house");
  const letter = new Task("Write a letter");
  assert.equal(agenda.resume(), undefined);
  agenda.pause(house);
  agenda.pause(letter);
  agenda.pause(house);
  assert.equal(agenda.resume(letter), undefined);
  assert.equal(agenda.resume(), house);
  assert.equal(agenda.last, letter);
  assert.equal(agenda.resume(), letter);
  assert.equal(agenda.last, undefined);
  assert.equal(agenda.resume(), undefined);
});

test("paused work is offered once, and stays there", () => {
  const agenda = new Agenda();
  const house = new Task("Draw a house");
  assert.equal(agenda.offer(), undefined);
  agenda.pause(house);
  assert.equal(agenda.offer(), house);
  assert.equal(agenda.offer(), undefined);
  assert.equal(agenda.last, house);
  // Pausing it again is news.
  agenda.pause(house);
  assert.equal(agenda.offer(), house);
});

test("queued work runs in order, and Stop forgets everything", () => {
  const agenda = new Agenda();
  for (let i = 1; i < 9; i++) {
    agenda.queue("next " + i);
    agenda.pause(new Task("paused " + i));
  }
  assert.equal(agenda.paused.length, 8);
  assert.equal(agenda.next.length, 8);
  const first = agenda.upcoming;
  assert.equal(agenda.following(first).text, "next 1");
  assert.equal(agenda.following(first), undefined);
  assert.equal(agenda.following(agenda.upcoming).text, "next 2");
  agenda.clear();
  assert.equal(agenda.upcoming, undefined);
  assert.equal(agenda.last, undefined);
});

test("task progress keeps observed and unconfirmed actions distinct across pauses", () => {
  const agenda = new Agenda();
  const task = new Task("Send the draft", "connection");
  task.verify("type");
  const send = task.dispatch("click", "send");
  agenda.pause(task);
  agenda.note("Open Calculator");
  assert.equal(agenda.resume(), task);
  const uncertain = goBackTo(task.text, task);
  assert.match(
    uncertain,
    /type \/ visible change; click \/ send \/ result unconfirmed/,
  );
  assert.match(
    uncertain,
    /An earlier sensitive action may have reached the app/,
  );
  assert.match(uncertain, /Never resend/);
  task.verify("click", send);
  assert.equal(task.unverified, 0);
  assert.match(goBackTo(task.text, task), /click \/ send \/ visible change/);
});

test("ageing out recent observations does not authorise repeating an uncertain action", () => {
  const task = new Task("Send the draft");
  task.dispatch("press", "send");
  for (let i = 0; i < 50; i++) task.verify("scroll");
  assert.equal(task.steps.length, 12);
  assert(task.steps.every(({ action }) => action === "scroll"));
  assert.equal(task.unverified, 1);
  assert.equal(task.pending.length, 1);
  assert.match(
    goBackTo(task.text, task),
    /Unconfirmed sensitive actions: press \/ send \/ result unconfirmed/,
  );
  assert.match(
    goBackTo(task.text, task),
    /An earlier sensitive action may have reached the app/,
  );
});

test("rehydrated task counts prior elapsed time without reusing old monotonic clocks", () => {
  const first = new Task("Long task", "local");
  first.begin(10_000);
  first.verify("click", undefined, 20_000);
  first.verify("type", undefined, 30_000);
  const saved = first.toJSON(110 * 60_000 + 10_000);
  assert.equal(saved.elapsedMs, 110 * 60_000);

  const restored = Task.fromJSON(saved);
  assert.equal(restored.recovered, true);
  assert.equal(restored.lastVerified, undefined);
  assert.equal(restored.canContinue(100), false);
  restored.begin(100);
  restored.verify("click", undefined, 200);
  restored.verify("type", undefined, 300);
  assert.equal(restored.canContinue(400), true);
  // 110 min prior + 10 min in the new process reaches the 2h limit.
  assert.equal(restored.canContinue(10 * 60_000 + 100), false);
});

test("a visible change keeps a sensitive action uncertain only after a restart", () => {
  const task = new Task("Send the draft", "local");
  task.verify("click", task.dispatch("click", "send"));
  assert.equal(task.unverified, 0);
  assert.equal(task.pending.length, 0);
  assert.equal(task.needsCheck, false);
  // Later steps can push the send out of the recent history.
  for (let i = 0; i < 20; i++) task.verify("scroll");

  const restored = Task.fromJSON(JSON.parse(JSON.stringify(task)));
  assert.equal(restored.needsCheck, true);
  assert.match(
    inspectUncertain(restored.text, restored),
    /Unconfirmed actions: click \/ send \/ visible change/,
  );

  // Progress alone never settles it, and ordinary steps need no check.
  restored.verify("scroll");
  assert.equal(restored.needsCheck, true);
  const ordinary = new Task("Scroll down", "local");
  ordinary.verify("scroll");
  assert.equal(Task.fromJSON(ordinary.toJSON()).needsCheck, false);
});

test("the person settles restored actions, and a new one is uncertain again", () => {
  const task = new Task("Send both drafts", "local");
  task.verify("click", task.dispatch("click", "send"));
  task.dispatch("press", "send");
  const restored = Task.fromJSON(JSON.parse(JSON.stringify(task)));

  // Nobody has seen the result of a check yet.
  assert.equal(restored.settle(), false);
  assert.equal(restored.needsCheck, true);
  restored.inspected = true;
  assert.equal(restored.settle(), true);
  assert.equal(restored.needsCheck, false);
  assert.equal(restored.unverified, 0);
  assert.match(
    goBackTo(restored.text, restored),
    /click \/ send \/ checked by the person; press \/ send \/ checked by the person/,
  );
  assert.equal(Task.fromJSON(restored.toJSON()).needsCheck, false);

  restored.dispatch("click", "send");
  assert.equal(restored.inspected, false);
  assert.equal(restored.needsCheck, true);
  assert.equal(Task.fromJSON(restored.toJSON()).needsCheck, true);
});

test("a failed save puts a visibly changed action back to unconfirmed", () => {
  const task = new Task("Send the draft", "local");
  const send = task.dispatch("click", "send");
  const before = task.snapshot();
  task.verify("click", send);
  assert.equal(task.sent.length, 1);
  task.restore(before);
  assert.equal(task.sent.length, 0);
  assert.equal(task.pending.length, 1);
  assert.equal(task.unverified, 1);
});

test("rollbackDispatch removes an unsent pending record cleanly", () => {
  const task = new Task("Send mail", "local");
  const pending = task.dispatch("click", "send");
  assert.equal(task.pending.length, 1);
  assert.equal(task.unverified, 1);
  task.rollbackDispatch(pending);
  assert.equal(task.pending.length, 0);
  assert.equal(task.unverified, 0);
  assert.equal(task.steps.length, 0);
});

const { listTasks, taskTitle } = require("../app/agenda");
const { translate } = require("../app/i18n");

const listed = (agenda, options = {}) =>
  listTasks(
    { paused: agenda.paused, next: agenda.next, ...options },
    translate,
  );
// The titles in the order the list shows them.
const titles = (list) =>
  [...list.matchAll(/^- \*\*(.+?)\*\* · /gm)].map((match) => match[1]);

test("asking for the task list is a whole sentence of its own", () => {
  for (const text of [
    "show tasks",
    "Show my tasks.",
    "show me my tasks",
    "Show all my tasks",
    "show the task list",
    "list tasks",
    "List my tasks, please",
    "what tasks are waiting",
    "What tasks are waiting?",
    "which tasks are paused?",
    "what tasks are queued, please?",
    "Okay, show tasks",
    "Hey TB, show my tasks",
    "Hey TB. What tasks are waiting?",
    "can you show my tasks",
    "After that, show tasks",
  ])
    assert.deepEqual(taskCommand(text), { kind: "list" }, text);
  for (const text of [
    "Show tasks in Jira",
    "show my tasks in the planner",
    "show all tasks",
    "show the tasks panel",
    "show task manager",
    "list tasks for Monday",
    "what tasks are waiting for review on GitHub",
    "what are my tasks",
    "open tasks",
    "tasks",
    "show tasks and close the window",
  ])
    assert.equal(taskCommand(text), undefined, text);
});

test("a task title is short, one line and taken from the request", () => {
  assert.equal(taskTitle("send the report."), "Send the report");
  assert.equal(taskTitle("open https://example.org/a"), "Open example.org/a");
  assert.equal(
    taskTitle("Hey TB, can you open\n- the **budget** file?"),
    "Open - the budget file",
  );
  const long = taskTitle(
    "Go through every invoice in the folder and add the totals to the sheet",
  );
  assert.equal(long, "Go through every invoice in the folder and add…");
  assert(taskTitle("x".repeat(500)).length <= 48);
  assert.equal(taskTitle("📁".repeat(60)), "📁".repeat(47) + "…");
});

test("queued work has an ID of its own", () => {
  const agenda = new Agenda();
  agenda.queue("one");
  agenda.queue("one");
  const [first, second] = agenda.next.map((item) => item.id);
  assert.match(first, /^[0-9a-f-]{36}$/);
  assert.notEqual(first, second);
  assert.equal(agenda.following(agenda.upcoming).id, first);
});

test("the list has the current task, then paused latest first, then the queue", () => {
  const agenda = new Agenda();
  agenda.pause(new Task("Draw a house"));
  agenda.pause(new Task("Write a letter"));
  agenda.queue("open Calculator");
  agenda.queue("play music");
  const active = new Task("Sort the photos");
  active.verify("click");
  active.verify("type");
  const list = listed(agenda, { active, running: true });
  assert.deepEqual(titles(list), [
    "Sort the photos",
    "Write a letter",
    "Draw a house",
    "Open Calculator",
    "Play music",
  ]);
  assert.match(list, /Sort the photos\*\* · Working · 2 visible changes/);
  assert.match(list, /Write a letter\*\* · Paused · No visible changes yet/);
  assert.match(list, /Open Calculator\*\* · Queued · Not started/);
  assert.match(list, /Paused\*\* · 2 of 20/);
  assert.match(list, /Queued\*\* · 2 of 20/);
  // The queue runs before anything paused comes back.
  assert.match(list, /Write a letter.*after the queued tasks/);
  assert.match(list, /Draw a house.*after “Write a letter”/);
  assert.match(list, /Open Calculator.*when the current task is done/);
  assert.match(list, /Play music.*after “Open Calculator”/);
  assert.doesNotMatch(list, /confirm/i);
});

test("what happens next says when TB waits for the person", () => {
  const agenda = new Agenda();
  const send = new Task("Send the draft", "one");
  send.dispatch("click", "send");
  agenda.pause(send);
  assert.match(
    listed(agenda, { connection: "one" }),
    /A sensitive action needs checking.*asks before going back/,
  );
  assert.match(
    listed(agenda, { connection: "two" }),
    /Switch back to the AI or model it started with/,
  );
  const current = new Task("Organize files", "one");
  const idle = listed(agenda, { active: current, connection: "one" });
  assert.match(idle, /Organize files\*\* · Paused/);
  assert.match(idle, /Organize files.*Say “carry on”/);
  agenda.queue("open Calculator");
  assert.match(
    listed(new Agenda(), { next: agenda.next }),
    /after the next request TB finishes/,
  );
});

test("saved tasks are listed as waiting for an answer", () => {
  const agenda = new Agenda();
  agenda.pause(new Task("Draw a house"));
  agenda.queue("play music");
  const list = listed(agenda, {
    active: new Task("Sort the photos"),
    saved: true,
  });
  assert.match(list, /Saved before TB closed/);
  assert.match(list, /Sort the photos\*\* · Saved.*“Carry on” starts here/);
  assert.match(list, /Draw a house\*\* · Saved/);
  assert.match(list, /play music/i);
  assert.match(
    listed(new Agenda(), {
      active: new Task("Sort the photos", "one"),
      saved: true,
      connection: "two",
    }),
    /Switch back to the AI or model it started with/,
  );
});

test("two tasks with one title are told apart", () => {
  const agenda = new Agenda();
  agenda.pause(new Task("Send the report"));
  agenda.pause(new Task("send the report."));
  agenda.queue("Send the report");
  assert.deepEqual(titles(listed(agenda)), [
    "Send the report (1)",
    "Send the report (2)",
    "Send the report (3)",
  ]);
});

test("an empty list and a full one both show the room there is", () => {
  const agenda = new Agenda();
  assert.equal(
    listed(agenda),
    "TB has no unfinished tasks. It can keep 20 paused and 20 queued.",
  );
  for (let i = 1; i <= 20; i++) {
    agenda.pause(new Task("Paused " + i));
    agenda.queue("Queued " + i);
  }
  const list = listed(agenda);
  assert.match(list, /Paused\*\* · 20 of 20/);
  assert.match(list, /Queued\*\* · 20 of 20/);
  assert.equal(titles(list).length, 40);
  assert.equal(titles(list)[0], "Paused 20");
  assert.equal(titles(list)[20], "Queued 1");
});

test("listing changes nothing", () => {
  const agenda = new Agenda();
  const task = new Task("Draw a house");
  agenda.pause(task);
  agenda.queue("play music");
  const active = new Task("Sort the photos");
  const snapshot = () =>
    JSON.stringify([
      agenda.paused.map((item) => item.toJSON(0)),
      agenda.next,
      active.toJSON(0),
    ]);
  const before = snapshot();
  listed(agenda, { active, running: true });
  assert.equal(snapshot(), before);
  assert.equal(agenda.offer(), task);
});

const {
  findTasks,
  namedTask,
  pickTask,
  titledTasks,
} = require("../app/agenda");

test("resuming and queueing by name are whole sentences", () => {
  for (const [text, name, explicit, back] of [
    ["Resume invoices", "invoices", false, false],
    ["resume the invoices task.", "invoices", true, false],
    ["carry on with the invoices task", "invoices", true, false],
    ["continue with my invoices", "invoices", false, false],
    ["go back to invoices", "invoices", false, true],
    [
      "Hey TB, can you return to the invoices task, please",
      "invoices",
      true,
      true,
    ],
    ["get back to the task about the invoices", "invoices", true, true],
    ["resume the video", "video", false, false],
    ["continue with the next page", "next page", false, false],
  ])
    assert.deepEqual(
      namedTask(text),
      { kind: "resume", name, explicit, back },
      text,
    );
  for (const [text, request, name, explicit] of [
    ["Queue email Sam after reports", "email Sam", "reports", false],
    [
      "queue open Calculator after the invoices task",
      "open Calculator",
      "invoices",
      true,
    ],
    [
      "queue note the after-sales call after reports.",
      "note the after-sales call",
      "reports",
      false,
    ],
    ["After the invoices task, email Sam", "email Sam", "invoices", true],
    [
      "When the report task is done, play some music",
      "play some music",
      "report",
      true,
    ],
    ["queue this after reports", undefined, "reports", false],
    ["queue email Sam after me", "email Sam", "me", true],
  ])
    assert.deepEqual(
      namedTask(text),
      { kind: "queue", text: request, name, explicit },
      text,
    );
  for (const text of [
    "carry on",
    "continue",
    "resume",
    "resume it",
    "go back to that",
    "resume the last task",
    "continue with the previous task",
    "go back to what you were doing",
    "finish the report",
    "show tasks",
    "after that, open Calculator",
    "after lunch, open Spotify",
    "look after the dog",
    "queue the next song",
    "invoices",
    "",
    undefined,
  ])
    assert.equal(namedTask(text), undefined, String(text));
});

const held = (...texts) => {
  const agenda = new Agenda();
  for (const text of texts) agenda.pause(new Task(text));
  return agenda;
};
const found = (entries, name) =>
  findTasks(entries, name).map((entry) => entry.title);

test("a task is found by whole words, and never by a guess", () => {
  const entries = titledTasks(
    held(
      "Tidy the photo folder",
      "Write the weekly report",
      "Send the invoices to Sam",
    ),
  );
  for (const name of [
    "invoices",
    "invoice",
    "sam invoices",
    "the invoices for sam",
  ])
    assert.deepEqual(found(entries, name), ["Send the invoices to Sam"], name);
  assert.deepEqual(found(entries, "reports"), ["Write the weekly report"]);
  for (const name of ["video", "invoice photos", "voice", "the", "next page"])
    assert.deepEqual(found(entries, name), [], name);
});

test("tasks with one name keep the numbers the list gives them", () => {
  const agenda = held("Send the invoices", "Tidy photos", "send the invoices");
  const entries = titledTasks(agenda);
  assert.deepEqual(
    entries.map((entry) => entry.title),
    titles(listed(agenda)),
  );
  const both = findTasks(entries, "invoices");
  assert.equal(both.length, 2);
  const second = both[1];
  assert.equal(second.item, agenda.paused[0]);
  for (const name of ["send the invoices 2", "send the invoices (2)"])
    assert.deepEqual(findTasks(entries, name), [second], name);
  for (const answer of [
    "2",
    "number 2",
    "the second one",
    "resume the second one",
    "Send the invoices (2)",
    "resume send the invoices (2)",
    "Hey TB, the second one please",
  ])
    assert.deepEqual(pickTask(answer, both), [second], answer);
  assert.deepEqual(pickTask("number 3", both), []);
  for (const answer of ["yes", "open Calculator", "invoices", "stop", ""])
    assert.equal(pickTask(answer, both), undefined, answer);
});

test("different names are told apart by more words", () => {
  const entries = titledTasks(
    held("Check invoices from March", "Send invoices to Sam"),
  );
  const [sam, march] = entries;
  assert.deepEqual(pickTask("the Sam one", entries), [sam]);
  assert.deepEqual(pickTask("after the March one", entries), [march]);
  assert.deepEqual(pickTask("resume check invoices", entries), [march]);
  assert.deepEqual(pickTask("the invoices one", entries), [sam, march]);
  assert.deepEqual(pickTask("the second one", entries), [march]);
  assert.deepEqual(pickTask("the third one", entries), []);
  assert.equal(pickTask("the weather", entries), undefined);
});

test("a task is taken by its ID and the others keep their order", () => {
  const agenda = held("one", "two", "three");
  const [one, two, three] = agenda.paused;
  two.verify("type");
  assert.equal(agenda.take("missing"), undefined);
  assert.equal(agenda.take(two.id), two);
  assert.deepEqual(agenda.paused, [one, three]);
  assert.equal(two.completed, 1);
});

test("nothing makes room by dropping a task", () => {
  const agenda = new Agenda();
  for (let i = 1; i <= 20; i++) {
    assert.equal(agenda.fits(new Task("One more")), true);
    agenda.pause(new Task("paused " + i));
    assert.equal(agenda.queue("queued " + i), true);
  }
  assert.equal(agenda.fits(new Task("One more")), false);
  assert.equal(agenda.fits(agenda.last), true);
  assert.equal(agenda.queue("queued 21"), false);
  assert.equal(agenda.next.length, 20);
  assert.equal(agenda.next[0].text, "queued 1");
  agenda.pause(new Task("paused 21"));
  assert.equal(agenda.paused[0].text, "paused 1");
});

test("work queued behind a named task waits until that task is gone", () => {
  const agenda = held("Write the report", "Tidy photos");
  const report = agenda.paused[0];
  agenda.queue("email it", report.id);
  agenda.queue("play music");
  assert.equal(agenda.upcoming.text, "play music");
  assert.equal(agenda.following(agenda.upcoming).text, "play music");
  assert.equal(agenda.upcoming, undefined);
  const list = listed(agenda);
  assert.match(
    list,
    /Email it\*\* · Queued · Not started\. Starts after “Write the report”\./,
  );
  assert.doesNotMatch(list, /Comes back after the queued tasks/);
  agenda.take(report.id);
  assert.equal(agenda.upcoming.text, "email it");
});

test("work queued behind a queued task comes right after it", () => {
  const agenda = new Agenda();
  agenda.queue("first");
  agenda.queue("last");
  const first = agenda.upcoming;
  agenda.queue("second", first.id);
  agenda.queue("third", first.id);
  assert.deepEqual(
    agenda.next.map((item) => item.text),
    ["first", "second", "third", "last"],
  );
  assert.equal(agenda.following(first), first);
  // The first one runs under the same ID, and can be interrupted.
  assert.equal(agenda.upcoming.text, "second");
  agenda.pause(new Task("first", "local", { id: first.id }));
  assert.equal(agenda.upcoming.text, "last");
});

test("queueing after “that” means the work under way", () => {
  for (const words of ["that", "it", "this one", "the current task"])
    assert.deepEqual(namedTask("Queue email Sam after " + words), {
      kind: "queue",
      text: "email Sam",
      name: words,
      explicit: true,
      current: true,
    });
});

test("a number is the place in the list TB showed", () => {
  for (const [texts, second, third] of [
    [
      [
        "Prepare June invoices",
        "Prepare June invoices",
        "Prepare May invoices",
      ],
      "Prepare June invoices (1)",
      "Prepare June invoices (2)",
    ],
    [
      ["Check invoices", "Send the invoices", "Prepare May invoices"],
      "Send the invoices",
      "Check invoices",
    ],
  ]) {
    const choices = findTasks(titledTasks(held(...texts)), "invoices");
    const pick = (answer) =>
      pickTask(answer, choices).map((entry) => entry.title);
    for (const answer of ["2", "number 2", "the second one"])
      assert.deepEqual(pick(answer), [second], answer);
    assert.deepEqual(pick("resume the third one"), [third]);
    assert.deepEqual(pick("the fourth one"), []);
    // A name that TB showed still means that task.
    assert.deepEqual(pick(third), [third]);
  }
});

test("renaming is a whole sentence about a task", () => {
  for (const [text, name, title, current] of [
    ["Rename the invoices task to June billing", "invoices", "June billing"],
    [
      "Hey TB, rename my invoices task to Billing, please",
      "invoices",
      "Billing",
    ],
    ["rename task invoices to June to July", "invoices", "June to July"],
    ["rename the task about invoices to Billing", "invoices", "Billing"],
    ["rename this task to Billing", "this task", "Billing", true],
    ["rename the current task to Billing", "the current task", "Billing", true],
  ])
    assert.deepEqual(
      namedTask(text),
      {
        kind: "rename",
        title,
        name,
        explicit: true,
        ...(current ? { current } : {}),
      },
      text,
    );
  // Files, folders and everything else go to the AI.
  for (const text of [
    "rename the file to invoices",
    "rename invoices to June billing",
    "rename report.txt to task.txt",
    "rename the invoices task",
  ])
    assert.equal(namedTask(text), undefined, text);
});

test("a renamed task is listed and found by its title, and by its request", () => {
  const agenda = held("Send the invoices to Sam", "Write the report");
  const [invoices] = agenda.paused;
  invoices.name = "June billing";
  const entries = titledTasks(agenda);
  assert.deepEqual(titles(listed(agenda)), [
    "Write the report",
    "June billing",
  ]);
  for (const name of ["June billing", "billing", "invoices", "sam"])
    assert.deepEqual(found(entries, name), ["June billing"], name);
  // Two with one title still get numbers.
  agenda.paused[1].name = "June billing";
  assert.deepEqual(titles(listed(agenda)), [
    "June billing (1)",
    "June billing (2)",
  ]);
  assert.equal(invoices.text, "Send the invoices to Sam");
});

test("a restored send that nobody confirmed is listed as needing a check", () => {
  const agenda = new Agenda();
  const task = new Task("Send the invoice");
  const sent = task.dispatch("click", "send");
  task.verify("click", sent);
  assert.equal(task.unverified, 0);
  agenda.pause(Task.fromJSON(task.toJSON()));
  assert.equal(agenda.last.needsCheck, true);
  assert.match(listed(agenda), /A sensitive action needs checking/);
});
