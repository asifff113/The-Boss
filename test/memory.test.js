const test = require("node:test");
const assert = require("node:assert/strict");
const { Memory, failed, forgetsAll, interrupted } = require("../app/memory");
const { CustomGateway } = require("../app/vercel");
const { Subscription } = require("../app/codex");

function setup() {
  const state = { which: "one", now: 0, answers: [], sent: [], errors: [] };
  const memory = new Memory(() => state.which, {
    now: () => state.now,
    timer: () => {},
  });
  const connect = () =>
    new CustomGateway(
      "synthetic",
      {
        memory,
        baseUrl: "http://127.0.0.1:8081/v1",
        model: "vision/model",
        preferences: "",
        arm() {},
        cancel() {},
        status() {},
        done() {},
        error: (message) => state.errors.push(message),
        frame: async () => "data:image/jpeg;base64,YWJj",
      },
      async (_url, { body, signal }) => {
        state.sent.push(JSON.parse(body).messages);
        const answer = state.answers.shift();
        if (answer === "hang")
          return new Promise((_, reject) =>
            signal.addEventListener("abort", () => reject(signal.reason)),
          );
        if (answer === "fail") return new Response("", { status: 500 });
        return Response.json({ choices: [{ message: { content: answer } }] });
      },
    );
  // What was said before the newest request.
  const before = () =>
    state.sent
      .at(-1)
      .slice(1, -1)
      .map(({ content }) => content[0]?.text ?? content);
  return { state, memory, connect, before };
}

test("the next connection still knows what was said", async () => {
  const { state, connect, before } = setup();
  const first = connect();
  state.answers = ["It’s a chart of sales.", "Done.", "Yes."];
  await first.ask("What is this?");
  first.close();
  const second = connect();
  await second.ask("Make it bigger");
  assert.deepEqual(before(), ["What is this?", "It’s a chart of sales."]);
  second.close();
  await connect().ask("Is that all?");
  assert.deepEqual(before(), [
    "What is this?",
    "It’s a chart of sales.",
    "Make it bigger",
    "Done.",
  ]);
});

test("a task that ended early isn’t forgotten", async () => {
  for (const [answer, end, note] of [
    ["hang", (client) => client.close(), interrupted],
    ["hang", (client) => client.interrupt(), interrupted],
    ["fail", () => {}, failed],
  ]) {
    const { state, connect, before } = setup();
    state.answers = [answer, "Done."];
    const client = connect();
    const asked = client.ask("Rename the file");
    for (let i = 0; i < 20; i++) await new Promise(setImmediate);
    assert.equal(state.sent.length, 1);
    end(client);
    await asked;
    client.close();
    await connect().ask("Go on with that");
    // Once, however it ended.
    assert.deepEqual(before(), ["Rename the file", note]);
  }
});

test("another AI, a long break and “forget everything” start anew", async () => {
  for (const change of [
    ({ state }) => (state.which = "two"),
    ({ state }) => (state.now = 31 * 60000),
    ({ memory }) => memory.forget(),
  ]) {
    const all = setup();
    all.state.answers = ["Done.", "Done."];
    const client = all.connect();
    await client.ask("Open the file");
    client.close();
    change(all);
    await all.connect().ask("What now?");
    assert.deepEqual(all.before(), []);
  }
  // The other AI's conversation doesn't come back later either.
  const { state, connect, before } = setup();
  state.answers = ["Done.", "Done."];
  await connect().ask("Open the file");
  state.which = "two";
  connect();
  state.which = "one";
  await connect().ask("What now?");
  assert.deepEqual(before(), []);
});

test("only the last ten are kept, and thoughts stay with their model", async () => {
  const { state, memory, connect, before } = setup();
  const client = connect();
  client.thinks = true;
  for (let i = 0; i < 12; i++) client.remember("question " + i, "answer " + i);
  assert.equal(memory.load().history.length, 20);
  assert.equal(memory.load().thinks, true);
  client.close();
  state.answers = ["Done."];
  const next = connect();
  assert.equal(next.thinks, true);
  await next.ask("And now?");
  assert.equal(before()[0], "question 2");
});

test("only clear words erase the memory", () => {
  for (const text of ["forget everything", "forget our conversation"])
    assert(forgetsAll(text));
  // These can be about an app on the screen, or about one task.
  for (const text of ["new chat", "forget it", "clear the chat", "never mind"])
    assert(!forgetsAll(text));
});

test("a new ChatGPT thread is told what came before", () => {
  const { memory } = setup();
  const thread = () =>
    Object.assign(Object.create(Subscription.prototype), { memory });
  const first = thread();
  assert.equal(first.earlier(), "");
  first.asked = "Open the report";
  first.remember("Done");
  first.asked = "Rename it";
  first.remember(interrupted);
  // Nothing was asked since, so nothing is added.
  first.remember(failed);
  const lines = thread().earlier().split("\n").slice(1);
  assert.deepEqual(
    lines.map((line) => JSON.parse(line)),
    [
      { user: "Open the report" },
      { assistant: "Done" },
      { user: "Rename it" },
      { assistant: interrupted },
    ],
  );
  memory.forget();
  assert.equal(thread().earlier(), "");
});
