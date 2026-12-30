const test = require("node:test");
const assert = require("node:assert/strict");
const {
  mostRounds,
  roundsFor,
  untilStopped,
  usualRounds,
} = require("../app/going-on");
const { CustomGateway } = require("../app/vercel");

const asked =
  "Search hi, then scroll down, then go to the next page, and continue this until I say stop";
const next = { action: "click", x: 500, y: 900, effect: "none" };

test("words for a task that has no end of its own", () => {
  for (const text of [
    asked,
    "until I tell you to stop go to the next page",
    "Keep doing this.",
    "do that over and over",
  ])
    assert(untilStopped(text), text);
  for (const text of [
    "find non-stop flights",
    "type go on until I say stop",
    "rename it to “until I say stop”",
    "wait until I say hello in the chat",
    "continue",
    null,
  ])
    assert(!untilStopped(text), text);
  assert.equal(roundsFor("open Chrome"), usualRounds);
  assert.equal(roundsFor(asked), mostRounds);
});

// `replies` has steps, or a string as an answer.
async function run(text, reply) {
  const sent = [],
    ran = [],
    ended = [];
  const client = new CustomGateway(
    "synthetic",
    {
      baseUrl: "http://127.0.0.1:8081/v1",
      model: "vision/model",
      preferences: "",
      arm() {},
      cancel() {},
      status() {},
      frame: async () => "data:image/jpeg;base64,AA==",
      act: async (steps) => void ran.push(...steps),
      done: (message) => ended.push(message),
      error: (message) => ended.push(message),
    },
    async (_url, { body }) => {
      sent.push(JSON.parse(body).messages);
      const answer = reply(sent.length);
      return Response.json({
        choices: [
          {
            message:
              typeof answer === "string"
                ? { content: answer }
                : {
                    content: "",
                    tool_calls: [
                      {
                        id: "call" + sent.length,
                        type: "function",
                        function: {
                          name: "desktop",
                          arguments: JSON.stringify({ steps: [answer] }),
                        },
                      },
                    ],
                  },
          },
        ],
      });
    },
  );
  await client.ask(text);
  return { sent, ran, ended };
}

test("it goes on far beyond other requests, also with the same button", async () => {
  const long = await run(asked, (n) =>
    n > 80 ? "There is no next page." : next,
  );
  assert.equal(long.ran.length, 80);
  assert.match(long.sent[0][0].content, /until they say stop/);
  // It asks once whether that's really the end.
  assert.equal(long.sent.length, 82);
  assert.match(JSON.stringify(long.sent.at(-1)), /haven’t. Go on now/);
  assert.deepEqual(long.ended, ["There is no next page."]);
  // Not forever.
  const endless = await run(asked, () => next);
  assert.equal(endless.ran.length, mostRounds);
  assert.match(endless.ended[0], /taking a while/);
});

test("an answer in the middle doesn’t end it", async () => {
  const { ran, ended } = await run(asked, (n) =>
    n === 3 ? "I’m on page 2 now." : n > 6 ? "That was the last page." : next,
  );
  assert.equal(ran.length, 5);
  assert.deepEqual(ended, ["That was the last page."]);
});

test("other requests, and steps with a lasting effect, keep their limits", async () => {
  const plain = await run("Go to the next page", () => next);
  assert(plain.ran.length < 20);
  assert.doesNotMatch(plain.sent[0][0].content, /until they say stop/);
  const buying = await run(asked, () => ({ ...next, effect: "pay" }));
  assert(buying.ran.length < 20);
  const done = await run("Go to the next page", (n) => (n > 1 ? "Done" : next));
  assert.deepEqual([done.sent.length, done.ended], [2, ["Done"]]);
});
