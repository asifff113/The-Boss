const test = require("node:test");
const assert = require("node:assert/strict");
const { gate, stopListening, answers, directed } = require("../app/voice-gate");
const { wakeCommand } = require("../app/wake-phrase");

const now = 1_000_000;
const base = {
  now,
  armedUntil: 0,
  wakeEnabled: false,
  wakeUntil: 0,
  wakeFree: true,
  active: true,
  lastAt: now - 2000,
  question: null,
};
const run = (text, state = {}) =>
  gate({ text, state: { ...base, ...state }, hooks: { wakeCommand } });

test("explicit arming accepts exactly one utterance, then is spent", () => {
  assert.deepEqual(run("Open Antigravity", { armedUntil: now + 1000 }), {
    accept: true,
    method: "explicit",
    text: "Open Antigravity",
    reason: "armed",
  });
  assert.equal(run("Open Antigravity").accept, false);
});

test("the wake phrase carries a request, accepts TinyASR variants, or opens an eight second window", () => {
  const on = { wakeEnabled: true };
  assert.equal(run("Hey TB, pause the task", on).method, "wake");
  assert.equal(run("Hey TB, pause the task", on).text, "pause the task");
  assert.equal(run("HeyTB, pause the task", on).text, "pause the task");
  assert.equal(run("Hey, T.B., pause the task", on).text, "pause the task");
  assert.equal(run("Hey TB", on).accept, false);
  assert.equal(run("Hey TB", on).reason, "wake-armed");
  assert.equal(run("HeyTB", on).reason, "wake-armed");
  assert.equal(run("Hey, T.B.", on).reason, "wake-armed");
  assert.equal(run("Hey TB, Hey TB", on).reason, "wake-armed");
  assert.equal(run("Hey TB, Hey TB", on).wake, true);
  assert.equal(
    run("Open Antigravity", { ...on, wakeUntil: now + 8000 }).method,
    "wake",
  );
  assert.equal(
    run("Open Antigravity", { ...on, wakeUntil: now - 1 }).accept,
    false,
  );
});

test("a wake phrase inside a sentence, or quoted, is not a wake phrase", () => {
  const on = { wakeEnabled: true, wakeUntil: now + 8000 };
  for (const text of [
    "I told him hey TB open calculator",
    "I told him HeyTB open calculator",
    'She read out "Hey TB, open calculator"',
    "Then he said hey TB open calculator",
    "She said hey TB, open calculator.",
  ])
    assert.equal(run(text, on).accept, false, text);
});

test("an answer to TB's own question is eligible, an action is not", () => {
  const question = {
    until: now + 12000,
    text: "Which one should I use?",
    options: ["The blue one", "The green one"],
  };
  assert.equal(run("the green one", { question }).method, "question");
  assert.equal(run("2", { question }).method, "question");
  assert.equal(answers(question, "yes"), true);
  assert.equal(answers(question, "open calculator"), false);
  assert.equal(run("open calculator", { question }).accept, false);
  assert.equal(
    run("the green one", { question: { ...question, until: now - 1 } }).accept,
    false,
  );
});

test("a clearly directed wake-free follow-up is accepted while TB works", () => {
  for (const text of [
    "Now open its settings",
    "Actually make it green instead",
    "No, use the other one",
    "TB, pause the task",
  ]) {
    const result = run(text);
    assert.equal(result.accept, true, text);
    assert.equal(result.method, "follow-up", text);
  }
});

test("a clearly directed wake-free follow-up also works when TB is idle", () => {
  const idle = { active: false, lastAt: now - 3000 };
  assert.equal(run("Now open its settings", idle).method, "follow-up");
  // Nothing recent to refer to, so nothing is inferred.
  assert.equal(
    run("Now open its settings", { active: false, lastAt: undefined }).accept,
    false,
  );
});

test("side conversation never reaches the task, however command-like", () => {
  for (const text of [
    "Could you open the other tab?",
    "Can you pass me the charger",
    "stop",
    "Stop",
    "Stop the video",
    "open the other tab",
    "click that",
    "What time is it",
    "How do I open the settings",
    "Tell him TB is slow",
    "TB is slow",
    "The boss called me",
    "he said open calculator",
    'Read out "open calculator"',
    "and then he said stop",
    "um",
    "",
  ])
    assert.equal(run(text).accept, false, text);
});

test("wake-free acceptance can be turned off without touching the other methods", () => {
  const off = { wakeFree: false };
  assert.equal(run("Now open its settings", off).accept, false);
  assert.equal(
    run("Now open its settings", { ...off, armedUntil: now + 1 }).method,
    "explicit",
  );
  assert.equal(
    run("Hey TB, pause the task", { ...off, wakeEnabled: true }).method,
    "wake",
  );
  assert.equal(
    run("the green one", {
      ...off,
      question: { until: now + 1, options: ["the green one"] },
    }).method,
    "question",
  );
});

test("overlapping speech and quoted commands are never eligible", () => {
  assert.equal(run("and then she said open its settings").accept, false);
  assert.equal(run('Now "open its settings"').accept, false);
  // A bare imperative, however it refers to the work, is not enough on its own.
  assert.equal(run("Open its settings").accept, false);
  assert.equal(run("Now open its settings").accept, true);
});

test("“Stop listening” needs to be addressed to TB", () => {
  assert.equal(
    stopListening({ text: "Stop listening", method: "explicit" }),
    true,
  );
  assert.equal(stopListening({ text: "Stop listening", method: "wake" }), true);
  assert.equal(
    stopListening({ text: "TB, stop listening", method: "follow-up" }),
    true,
  );
  assert.equal(
    stopListening({ text: "Stop listening", method: "follow-up" }),
    false,
  );
  assert.equal(stopListening({ text: "stop", method: "explicit" }), false);
  assert.equal(
    stopListening({
      text: "Could you stop listening to that",
      method: "explicit",
    }),
    false,
  );
});

test("the classifier needs more than a verb, and never a question about the room", () => {
  const state = { ...base, active: false, lastAt: undefined };
  assert.equal(directed(state, "open the file"), false);
  assert.equal(directed(state, "click"), false);
  assert.equal(directed({ ...state, active: true }, "open the file"), false);
  assert.equal(directed(state, "TB open the file"), true);
  assert.equal(directed(state, "TB is really fast"), false);
});

test("established conversation accepts independent desktop commands after Done and after a pause", () => {
  const established = {
    active: false,
    lastAt: now - 1500,
    session: {
      acceptedCount: 1,
      lastAcceptedAt: now - 4000,
      lastCompletedAt: now - 1500,
      lastRejectedAt: undefined,
      sideTalkCount: 0,
      lastCommand: "Open Notepad",
    },
  };
  // Immediately after Done
  const second = run("Open Calculator", established);
  assert.equal(second.accept, true);
  assert.equal(second.method, "conversation");
  assert.equal(second.text, "Open Calculator");

  // After a 35-second pause (beyond the 20 s followFor window)
  const afterPause = {
    ...established,
    now: now + 35_000,
    lastAt: now,
    session: {
      ...established.session,
      acceptedCount: 2,
      lastAcceptedAt: now - 1000,
      lastCompletedAt: now,
    },
  };
  const third = run("Scroll down", afterPause);
  assert.equal(third.accept, true);
  assert.equal(third.method, "conversation");
  assert.equal(third.text, "Scroll down");

  // Natural follow-ups and corrections also work in the established session
  assert.equal(run("Then open Notepad", afterPause).accept, true);
  assert.equal(run("Actually make it green instead", afterPause).accept, true);

  // Even during an established conversation, side talk and vague imperatives are rejected
  for (const rejected of [
    "open the other tab",
    "open the file",
    "click that",
    "stop",
    "Stop the video",
    "Could you open Calculator?",
    "Can you pass me the charger",
    "Hey John, open Calculator",
    "What time is it",
    "he said open calculator",
  ]) {
    const verdict = run(rejected, established);
    assert.equal(verdict.accept, false, rejected);
    assert.notEqual(verdict.confirm, true, rejected);
  }
});

test("same words in ambiguous context leave the task alone and offer voice confirmation", () => {
  // Same words "Open Calculator" right after room side conversation -> ambiguous
  const afterSideTalk = {
    active: false,
    lastAt: now - 5000,
    session: {
      acceptedCount: 1,
      lastAcceptedAt: now - 6000,
      lastCompletedAt: now - 5000,
      lastRejectedAt: now - 2000,
      sideTalkCount: 1,
      lastCommand: "Open Notepad",
    },
  };
  const ambiguous = run("Open Calculator", afterSideTalk);
  assert.equal(ambiguous.accept, false);
  assert.equal(ambiguous.confirm, true);
  assert.equal(ambiguous.text, "Open Calculator");
  assert.match(ambiguous.prompt, /Open Calculator/);

  // Same words while TB is busy working -> ambiguous (leaves active task intact)
  const whileBusy = {
    active: true,
    lastAt: now - 2000,
    session: {
      acceptedCount: 1,
      lastAcceptedAt: now - 2000,
      lastCompletedAt: undefined,
      lastRejectedAt: undefined,
      sideTalkCount: 0,
      lastCommand: "Open Notepad",
    },
  };
  const busyVerdict = run("Open Calculator", whileBusy);
  assert.equal(busyVerdict.accept, false);
  assert.equal(busyVerdict.confirm, true);

  // Same words with no session context at all -> rejected (verb/app alone is never enough)
  const noSession = run("Open Calculator", {
    active: false,
    lastAt: undefined,
    session: null,
  });
  assert.equal(noSession.accept, false);
  assert.notEqual(noSession.confirm, true);

  // Hands-free voice confirmation accepts or declines without the mouse
  const confirm = { until: now + 10000, text: "Open Calculator" };
  assert.deepEqual(run("Yes", { ...afterSideTalk, confirm }), {
    accept: true,
    method: "confirm",
    text: "Open Calculator",
    reason: "confirmed",
  });
  assert.equal(run("Do it", { ...afterSideTalk, confirm }).method, "confirm");
  assert.deepEqual(run("No", { ...afterSideTalk, confirm }), {
    accept: false,
    clearConfirm: true,
    reason: "confirm-declined",
  });
  assert.equal(
    run("Not you", { ...afterSideTalk, confirm }).clearConfirm,
    true,
  );
  // Side talk never accidentally confirms a pending prompt
  assert.equal(
    run("Can you pass me the charger", { ...afterSideTalk, confirm }).accept,
    false,
  );
  // Expiry drops confirmation cleanly
  assert.equal(
    run("Yes", { ...afterSideTalk, confirm: { ...confirm, until: now - 1 } })
      .accept,
    false,
  );
  // Explicit "Hey TB" still works immediately even during room chatter
  const wakeDuringChatter = run("Hey TB, open Calculator", {
    ...afterSideTalk,
    wakeEnabled: true,
  });
  assert.equal(wakeDuringChatter.accept, true);
  assert.equal(wakeDuringChatter.method, "wake");
  assert.equal(wakeDuringChatter.text, "open Calculator");
});

test("bare particles and unaddressed stop never count as corrections or commands", () => {
  const established = {
    active: true,
    lastAt: now - 1000,
    session: {
      acceptedCount: 1,
      lastAcceptedAt: now - 1000,
      lastCompletedAt: undefined,
      lastRejectedAt: undefined,
      sideTalkCount: 0,
      lastCommand: "Scroll down",
    },
  };
  for (const text of ["no", "wait", "sorry", "actually", "stop", "Stop!"]) {
    const verdict = run(text, established);
    assert.equal(verdict.accept, false, text);
  }
  assert.equal(run("TB, stop", established).accept, true);
});

test("Hey TV alias works when wake listening is enabled and is inactive when disabled", () => {
  const on = { wakeEnabled: true };
  // Equivalent TV spellings arm or submit with remainder intact
  assert.deepEqual(run("Hey TV", on), {
    accept: false,
    reason: "wake-armed",
    wake: true,
  });
  assert.equal(run("HeyTV", on).wake, true);
  assert.equal(run("Hey, T.V.", on).wake, true);
  assert.equal(run("Hey TB, Hey TV", on).wake, true);
  assert.equal(run("Hey TB, Hey TV", on).accept, false);
  assert.equal(run("Hey TV, Hey TB", on).wake, true);

  assert.deepEqual(run("Hey TV, open Calculator", on), {
    accept: true,
    method: "wake",
    text: "open Calculator",
    reason: "wake",
  });
  assert.equal(run("HeyTV, open Calculator", on).text, "open Calculator");
  assert.equal(run("Hey, T.V., open TV settings", on).text, "open TV settings");
  assert.equal(run("Hey TV, open TV settings", on).text, "open TV settings");

  // 8-second window expiry
  assert.equal(
    run("Open Calculator", { ...on, wakeUntil: now + 8000 }).method,
    "wake",
  );
  assert.equal(
    run("Open Calculator", { ...on, wakeUntil: now - 1 }).accept,
    false,
  );

  // Negative cases never wake TB, even with an open wake window
  const armedWindow = { wakeEnabled: true, wakeUntil: now + 8000 };
  for (const text of [
    "She said 'Hey TV'",
    'She said "Hey TV"',
    "She said ‘Hey TV’",
    "I told him hey TV open calculator",
    "I told him HeyTV open calculator",
  ]) {
    const verdict = run(text, armedWindow);
    assert.equal(verdict.accept, false, text);
    assert.notEqual(verdict.wake, true, text);
  }
  for (const text of ["The TV is on", "Hey TVGuide", "Hey T.V.Guide"]) {
    const verdict = run(text, on);
    assert.equal(verdict.accept, false, text);
    assert.notEqual(verdict.wake, true, text);
  }

  // When wake listening is disabled, the Hey TV alias must be completely inactive,
  // even inside an established persistent session with wake-free enabled.
  const wakeOffEstablished = {
    wakeEnabled: false,
    wakeFree: true,
    active: false,
    lastAt: now - 1000,
    session: {
      acceptedCount: 2,
      lastAcceptedAt: now - 1000,
      lastCompletedAt: now - 500,
      lastRejectedAt: undefined,
      sideTalkCount: 0,
      lastCommand: "Scroll down",
    },
  };
  for (const text of [
    "Hey TV",
    "HeyTV",
    "Hey, T.V.",
    "Hey TV, open Calculator",
    "HeyTV, open Calculator",
    "Hey, T.V., open TV settings",
    "Hey TB, Hey TV",
  ]) {
    const verdict = run(text, wakeOffEstablished);
    assert.equal(verdict.accept, false, text);
    assert.notEqual(verdict.wake, true, text);
    assert.notEqual(verdict.confirm, true, text);
  }
});

test("leading wake phrase runs before explicit arming on the first utterance", () => {
  const firstTurn = { wakeEnabled: true, armedUntil: now + 20000 };
  for (const bare of [
    "Hey TB",
    "Hey TV",
    "HeyTB",
    "HeyTV",
    "Hey, T.B.",
    "Hey, T.V.",
    "Hey TB, Hey TV",
    "Hey TV, Hey TB",
  ]) {
    assert.deepEqual(
      run(bare, firstTurn),
      { accept: false, reason: "wake-armed", wake: true },
      bare,
    );
  }

  for (const [input, expected] of [
    ["Hey TV, open TV settings", "open TV settings"],
    ["Hey, T.V., open TV settings", "open TV settings"],
    ["Hey TB, scroll down", "scroll down"],
    ["Hey TB, Hey TV, open TV settings", "open TV settings"],
  ]) {
    assert.deepEqual(
      run(input, firstTurn),
      { accept: true, method: "wake", text: expected, reason: "wake" },
      input,
    );
  }

  // Plain first utterance still routes via explicit arming.
  assert.deepEqual(run("Open Calculator", firstTurn), {
    accept: true,
    method: "explicit",
    text: "Open Calculator",
    reason: "armed",
  });

  // Quoted wake phrases stay disqualified even while explicitly armed.
  for (const quotedText of [
    "She said 'Hey TV'",
    '"Hey TV, open TV settings"',
    "She said ‘Hey TV’",
  ]) {
    assert.deepEqual(
      run(quotedText, firstTurn),
      { accept: false, reason: "quoted" },
      quotedText,
    );
  }

  // Disabled wake never arms or submits bare/repeated/inline wakes or incidental mentions,
  // even when explicitly armed or in an established session; manual commands still route.
  const wakeOffArmed = {
    wakeEnabled: false,
    armedUntil: now + 20000,
    wakeFree: true,
    active: false,
  };
  for (const text of [
    "Hey TV",
    "Hey TB",
    "HeyTB",
    "HeyTV",
    "Hey, T.B.",
    "Hey, T.V.",
    "Hey TB, Hey TV",
    "Hey TV, Hey TB",
    "Hey TV, open TV settings",
    "Hey TB, open Calculator",
    "I told him Hey TV open calculator",
    "She said 'Hey TV'",
    "um",
    "",
    "...",
    "[BLANK_AUDIO]",
    "(background noise)",
    "♪",
  ]) {
    const verdict = run(text, wakeOffArmed);
    assert.equal(verdict.accept, false, text);
    assert.notEqual(verdict.wake, true, text);
    assert.notEqual(verdict.confirm, true, text);
  }
  assert.deepEqual(run("Open Calculator", wakeOffArmed), {
    accept: true,
    method: "explicit",
    text: "Open Calculator",
    reason: "armed",
  });

  // Incidental wake mentions and recognizer noise tokens are rejected even while explicitly armed.
  for (const text of [
    "I told him Hey TV open calculator",
    "I told him HeyTB open calculator",
    "I told him hey TB open calculator",
    "[BLANK_AUDIO]",
    "(background noise)",
    "♪",
    "um",
    "",
    "...",
  ]) {
    const verdict = run(text, firstTurn);
    assert.equal(verdict.accept, false, text);
    assert.notEqual(verdict.wake, true, text);
    assert.notEqual(verdict.confirm, true, text);
  }

  const wakeOffEstablished = {
    wakeEnabled: false,
    wakeFree: true,
    active: false,
    lastAt: now - 1000,
    armedUntil: 0,
    session: {
      acceptedCount: 2,
      lastAcceptedAt: now - 1000,
      lastCompletedAt: now - 500,
      lastRejectedAt: undefined,
      sideTalkCount: 0,
      lastCommand: "Scroll down",
    },
  };
  for (const text of [
    "Hey TB",
    "Hey TB, open Calculator",
    "Hey TV",
    "Hey TV, open TV settings",
    "Hey TB, Hey TV",
  ]) {
    const verdict = run(text, wakeOffEstablished);
    assert.equal(verdict.accept, false, text);
    assert.notEqual(verdict.wake, true, text);
    assert.notEqual(verdict.confirm, true, text);
  }
});

test("Hey TV handles busy, idle after five minutes, and wake-addressed stop listening", () => {
  const busyWake = { wakeEnabled: true, active: true };
  assert.deepEqual(run("Hey TV", busyWake), {
    accept: false,
    reason: "wake-armed",
    wake: true,
  });
  assert.deepEqual(run("Hey TB", busyWake), {
    accept: false,
    reason: "wake-armed",
    wake: true,
  });
  assert.deepEqual(run("Hey TV, open TV settings", busyWake), {
    accept: true,
    method: "wake",
    text: "open TV settings",
    reason: "wake",
  });
  for (const text of [
    "The TV is on",
    "Open the other tab",
    "She said 'Hey TV'",
    "Stop",
  ]) {
    const verdict = run(text, busyWake);
    assert.equal(verdict.accept, false, text);
    assert.notEqual(verdict.wake, true, text);
  }

  // Idle for more than five minutes: session is stale.
  const staleNow = now + 5 * 60 * 1000 + 1000;
  const idleStale = {
    now: staleNow,
    active: false,
    lastAt: now,
    wakeEnabled: true,
    wakeFree: true,
    session: {
      acceptedCount: 2,
      lastAcceptedAt: now - 1000,
      lastCompletedAt: now,
      lastRejectedAt: undefined,
      sideTalkCount: 0,
      lastCommand: "Scroll down",
    },
  };
  const unaddressed = run("Open Calculator", idleStale);
  assert.equal(unaddressed.accept, false);
  assert.equal(unaddressed.confirm, true);
  for (const text of ["The TV is on", "Open the other tab"]) {
    const verdict = run(text, idleStale);
    assert.equal(verdict.accept, false, text);
    assert.notEqual(verdict.confirm, true, text);
  }
  assert.deepEqual(run("Hey TV", idleStale), {
    accept: false,
    reason: "wake-armed",
    wake: true,
  });
  assert.deepEqual(
    run("Open Calculator", { ...idleStale, wakeUntil: staleNow + 8000 }),
    {
      accept: true,
      method: "wake",
      text: "Open Calculator",
      reason: "wake-window",
    },
  );
  assert.deepEqual(run("Hey TV, open TV settings", idleStale), {
    accept: true,
    method: "wake",
    text: "open TV settings",
    reason: "wake",
  });

  // Wake-addressed "Stop listening" closes capture cleanly.
  const stopVerdict = run("Hey TV, stop listening", { wakeEnabled: true });
  assert.deepEqual(stopVerdict, {
    accept: true,
    method: "wake",
    text: "stop listening",
    reason: "wake",
  });
  assert.equal(
    stopListening({ text: stopVerdict.text, method: stopVerdict.method }),
    true,
  );
});

test("TB-03 regressions: TV conversation, wake+noise/filler, and clicked mic embedded/quoted wake phrases", () => {
  const states = {
    idle: {
      now,
      armedUntil: 0,
      wakeEnabled: true,
      wakeUntil: 0,
      wakeFree: true,
      active: false,
      lastAt: undefined,
      session: null,
    },
    busy: {
      now,
      armedUntil: 0,
      wakeEnabled: true,
      wakeUntil: 0,
      wakeFree: true,
      active: true,
      lastAt: now - 1500,
      session: {
        acceptedCount: 1,
        lastAcceptedAt: now - 1500,
        lastCompletedAt: undefined,
        lastRejectedAt: undefined,
        sideTalkCount: 0,
        lastCommand: "Open Notepad",
      },
    },
    completed: {
      now,
      armedUntil: 0,
      wakeEnabled: true,
      wakeUntil: 0,
      wakeFree: true,
      active: false,
      lastAt: now - 1500,
      session: {
        acceptedCount: 1,
        lastAcceptedAt: now - 4000,
        lastCompletedAt: now - 1500,
        lastRejectedAt: undefined,
        sideTalkCount: 0,
        lastCommand: "Open Notepad",
      },
    },
    extendedIdle: {
      now: now + 6 * 60 * 1000,
      armedUntil: 0,
      wakeEnabled: true,
      wakeUntil: 0,
      wakeFree: true,
      active: false,
      lastAt: now,
      session: {
        acceptedCount: 2,
        lastAcceptedAt: now - 2000,
        lastCompletedAt: now,
        lastRejectedAt: undefined,
        sideTalkCount: 0,
        lastCommand: "Scroll down",
      },
    },
  };

  for (const [name, st] of Object.entries(states)) {
    // 1. TV conversation must never wake or start a task.
    for (const tvTalk of [
      "Hey TV show was great last night",
      "Hey, TV show was great last night",
      "Hey TV channel 5 is on",
      "Hey TV remote is missing",
      "The TV is on",
    ]) {
      const verdict = run(tvTalk, st);
      assert.equal(verdict.accept, false, `${name}: ${tvTalk}`);
      assert.notEqual(verdict.wake, true, `${name}: ${tvTalk}`);
      assert.notEqual(verdict.confirm, true, `${name}: ${tvTalk}`);
    }

    // 2. Noise or filler after removing wake prefix must be rejected.
    for (const wakeNoise of [
      "Hey TB [noise]",
      "Hey TV um",
      "Hey TB, uh...",
      "Hey TV (cough)",
      "Hey TB ♪",
      "Hey TV, [noise] [cough]",
      "Hey TB, um [noise]",
    ]) {
      const verdict = run(wakeNoise, st);
      assert.equal(verdict.accept, false, `${name}: ${wakeNoise}`);
      assert.notEqual(verdict.wake, true, `${name}: ${wakeNoise}`);
      assert.notEqual(verdict.confirm, true, `${name}: ${wakeNoise}`);
    }

    // 3. Positive controls still work in every state.
    assert.deepEqual(
      run("Hey TV, open TV settings", st),
      {
        accept: true,
        method: "wake",
        text: "open TV settings",
        reason: "wake",
      },
      `${name}: Hey TV, open TV settings`,
    );
    assert.deepEqual(
      run("Hey TV open TV settings", st),
      {
        accept: true,
        method: "wake",
        text: "open TV settings",
        reason: "wake",
      },
      `${name}: Hey TV open TV settings`,
    );
    assert.deepEqual(
      run("Hey, T.V., open TV settings", st),
      {
        accept: true,
        method: "wake",
        text: "open TV settings",
        reason: "wake",
      },
      `${name}: Hey, T.V., open TV settings`,
    );
    assert.deepEqual(
      run("Hey TV, pause", st),
      { accept: true, method: "wake", text: "pause", reason: "wake" },
      `${name}: Hey TV, pause`,
    );
    assert.equal(run("Hey TV", st).wake, true, `${name}: bare Hey TV`);
    assert.equal(run("Hey TB, Hey TV", st).wake, true, `${name}: repeated`);
  }

  // 4. Clicked mic (explicit arming) accepts requests with embedded/quoted wake phrases.
  const armed = { ...states.idle, armedUntil: now + 20000 };
  for (const request of [
    "write an email that says hey TV fans welcome",
    'write an email that says "Hey TV fans welcome"',
    'write an email that says "Hey TB, welcome"',
    "write an email that says 'Hey TV'",
    'type "Hey TB"',
  ]) {
    assert.deepEqual(
      run(request, armed),
      { accept: true, method: "explicit", text: request, reason: "armed" },
      `armed explicit: ${request}`,
    );
  }
  // Pure reported speech / standalone quote stays rejected even when armed.
  for (const bad of [
    "She said 'Hey TV'",
    '"Hey TV, open TV settings"',
    "I told him Hey TV open calculator",
  ]) {
    assert.equal(run(bad, armed).accept, false, `armed reject: ${bad}`);
  }
  // Wake-addressed stop listening works for both spellings.
  assert.equal(
    stopListening({
      text: run("Hey TB, stop listening", states.busy).text,
      method: "wake",
    }),
    true,
  );
  assert.equal(
    stopListening({
      text: run("Hey TV, stop listening", states.busy).text,
      method: "wake",
    }),
    true,
  );
});
