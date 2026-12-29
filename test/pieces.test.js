const test = require("node:test");
const assert = require("node:assert/strict");
const { Pieces, pieces } = require("../app/pieces");
const { validateModel, tool } = require("../app/commands");
const { quickInstructions } = require("../app/realtime");
const { roundsFor, mostRounds } = require("../app/going-on");
const { CustomGateway } = require("../app/vercel");

const windows = process.platform === "win32";
test.beforeEach(() => pieces.clear());
test.after(() => pieces.clear());

test("texts are kept by name and joined in the order asked for", () => {
  const kept = new Pieces();
  assert.match(kept.keep("Shared", "  one\r\ntwo \n"), /Kept “shared”, 12/);
  kept.keep("grok bot", "three");
  assert.equal(kept.text("shared + Grok  Bot"), "one\r\ntwo\n\nthree");
  assert.equal(kept.text("grok bot+shared"), "three\n\none\r\ntwo");
  assert.deepEqual(kept.missing("shared + gemini"), ["gemini"]);
  // The same name again replaces the text.
  kept.keep("shared", "new");
  assert.equal(kept.text("shared"), "new");
  kept.clear();
  assert.equal(kept.list(), "");
});

test("the AI hears about a copy that went wrong, and never the text", () => {
  const kept = new Pieces();
  assert.match(kept.keep("a", " \n"), /Nothing was kept/);
  assert.match(kept.keep("a", undefined), /Nothing was kept/);
  assert.match(kept.keep("a", "x".repeat(200001)), /Nothing was kept/);
  assert.deepEqual(kept.names, []);
  assert(!kept.keep("a", "my private words").includes("private"));
  assert.match(kept.keep("b", "my private words"), /same text as “a”/);
});

test("only so many texts are kept, and the oldest go first", () => {
  const kept = new Pieces();
  for (let i = 0; i < 31; i++) kept.keep("t" + i, "text " + i);
  assert.equal(kept.names.length, 30);
  assert.deepEqual(kept.missing("t0"), ["t0"]);
});

test("a paste becomes typing with the whole text", () => {
  const kept = new Pieces();
  kept.keep("long", "y".repeat(12000));
  const click = { action: "click", x: 1, y: 2, effect: "none" };
  const [first, second] = kept.fill([
    click,
    { action: "paste", text: "long", effect: "none" },
  ]);
  assert.equal(first, click);
  assert.equal(second.action, "type");
  assert.equal(second.text.length, 12000);
});

test("Windows offers keep and paste, and other systems don't", () => {
  const { action } = tool.parameters.properties.steps.items.properties;
  for (const name of ["keep", "paste"])
    assert.equal(action.enum.includes(name), windows);
  assert.equal(quickInstructions.includes("end that call with keep"), windows);
  assert.equal(
    quickInstructions.includes("start a new chat there with its New chat"),
    windows,
  );
  assert.match(quickInstructions, /left sidebar is a column along the left/);
  if (!windows)
    assert.throws(
      () => validateModel([{ action: "keep", text: "a", effect: "none" }]),
      /Unsupported action/,
    );
});

test("keep comes last, and paste needs a kept name", { skip: !windows }, () => {
  const keep = { action: "keep", text: "shared", effect: "none" };
  const paste = { action: "paste", text: "shared + gemini", effect: "none" };
  const copy = { action: "press", text: "primary+c", effect: "none" };
  validateModel([copy, keep]);
  for (const steps of [
    [keep, copy],
    [{ ...keep, text: "a+b" }],
    [{ ...keep, text: "" }],
    [{ ...keep, text: undefined }],
  ])
    assert.throws(() => validateModel(steps));
  assert.throws(() => validateModel([paste]), /Nothing is kept/);
  pieces.keep("shared", "one");
  assert.throws(
    () => validateModel([paste]),
    ({ hint }) => hint.includes("Kept texts: “shared”."),
  );
  pieces.keep("gemini", "two");
  validateModel([paste]);
  for (const text of ["", "+", "shared +", undefined, 5])
    assert.throws(() => validateModel([{ ...paste, text }]));
});

// A deep research prompt goes to five AIs, and each full prompt then to three
// bots with a part of its own: 9 copies and 20 places, with stand-ins for all.
test(
  "a research task with 20 places runs to its end in one request",
  { skip: !windows },
  async () => {
    const effect = "none";
    const ais = ["chatgpt", "gemini", "claude", "grok", "perplexity"];
    const bots = ["grok bot", "duet", "dot"];
    const plan = [];
    for (const name of ["shared", ...ais, ...bots])
      plan.push([
        { action: "click", x: 500, y: 300, effect },
        { action: "keep", text: name, effect },
      ]);
    const wanted = [];
    for (const ai of ais)
      for (const bot of ["", ...bots]) {
        const text = ["shared", ai, bot].filter(Boolean).join(" + ");
        wanted.push(text);
        plan.push([{ action: "open", text: "calculator", effect }]);
        plan.push([
          { action: "click", x: 500, y: 900, effect },
          { action: "paste", text, effect },
        ]);
        // The button to send is in the same place each time.
        plan.push([{ action: "click", x: 900, y: 900, effect: "send" }]);
      }
    const pasted = [],
      ended = [];
    let round = 0,
      asked;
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
        act: async (steps) => {
          for (const { action, text } of steps) {
            if (action === "keep") return pieces.keep(text, `<${text}>`);
            if (action === "paste") pasted.push(pieces.text(text));
          }
        },
        done: (message) => ended.push(message),
        error: (message) => ended.push(message),
      },
      async (_url, { body }) => {
        asked = JSON.parse(body).messages;
        const steps = plan[round++];
        return Response.json({
          choices: [
            {
              message: steps
                ? {
                    content: "",
                    tool_calls: [
                      {
                        id: "call-" + round,
                        type: "function",
                        function: {
                          name: "desktop",
                          arguments: JSON.stringify({ steps }),
                        },
                      },
                    ],
                  }
                : { content: "All 20 are sent." },
            },
          ],
        });
      },
    );
    await client.ask("Send my prompts to every AI and every bot");
    assert.deepEqual(ended, ["All 20 are sent."]);
    assert.equal(pasted.length, 20);
    assert.deepEqual(
      pasted,
      wanted.map((text) =>
        text
          .split(" + ")
          .map((name) => `<${name}>`)
          .join("\n\n"),
      ),
    );
    assert.equal(round, 70);
    // Pictures of earlier rounds don't pile up.
    assert.equal(JSON.stringify(asked).split("image_url").length - 1, 2);
    // The next request still knows what's kept.
    await client.ask("Now paste the Gemini one in Grok bot again");
    assert.match(asked[0].content, /Kept texts: “shared”, “chatgpt”/);
    client.close();
  },
);

test("a task gets more rounds only once it keeps texts", () => {
  assert.equal(roundsFor("send my prompts"), 20);
  assert.equal(roundsFor("send my prompts", true), mostRounds);
});
