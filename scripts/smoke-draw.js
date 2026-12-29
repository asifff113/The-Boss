const assert = require("node:assert/strict");
const { BrowserWindow, powerMonitor, screen } = require("electron");
const { setTimeout: wait } = require("node:timers/promises");

// Drawing through the real command handler and in real windows, over a page of
// the test's own. The answers of the AI are only pretended.
module.exports = async function testDrawing({
  bar,
  driver,
  run,
  send,
  check,
  until,
  thinking,
}) {
  const { active, typing } = driver;
  const { getSystemIdleTime } = powerMonitor;
  const { workArea, bounds } = screen.getPrimaryDisplay();
  const page = new BrowserWindow({
    x: workArea.x + 60,
    y: workArea.y + 60,
    width: 700,
    height: 460,
    show: false,
    title: "Budget",
  });
  const ask = async (text, steps) => {
    const turn = (thinking.turn = {
      looked: Promise.withResolvers(),
      answer: Promise.withResolvers(),
      acted: Promise.withResolvers(),
      visible: () => {},
      steps,
    });
    await send(text);
    await turn.looked.promise;
    turn.answer.resolve();
    await turn.acted.promise;
    await check("!busy");
    return turn.said;
  };
  const strokes = async () => {
    const counts = [];
    for (const win of BrowserWindow.getAllWindows())
      if (win.webContents.getURL().endsWith("overlay.html"))
        counts.push(
          await win.webContents.executeJavaScript(
            'document.querySelectorAll(".ink g:last-child path").length',
          ),
        );
    return counts.reduce((sum, n) => sum + n, 0);
  };
  try {
    await page.loadURL(
      "data:text/html," +
        encodeURIComponent(
          `<body style="font:20px sans-serif">${"<p>Rent 840, groceries 310, eating out 205</p>".repeat(60)}`,
        ),
    );
    page.showInactive();
    const window = page.getNativeWindowHandle().readBigUInt64LE();
    driver.active = () => window;
    driver.typing = () => false;
    powerMonitor.getSystemIdleTime = () => 0;
    const inner = page.getContentBounds();
    const circle = {
      action: "circle",
      x: Math.round(((inner.x + 20 - bounds.x) * 1000) / bounds.width),
      y: Math.round(((inner.y + 150 - bounds.y) * 1000) / bounds.height),
      w: 180,
      h: 100,
      text: "Here",
      effect: "none",
    };
    assert.match(await ask("Circle the rent", [circle]), /^Drawn\./);
    assert.equal(await strokes(), 1);
    await check('!$("clear").hidden');
    await wait(1500);
    assert.equal(await strokes(), 1, "A still page lost its drawing");

    // The words for it go to TB itself, not to the AI.
    thinking.turn = null;
    await send("clear the drawing");
    await until(async () => (await strokes()) === 0, "the drawing to go");
    await check('$("clear").hidden');

    // A page that scrolls takes the drawing with it, and TB offers a new one.
    await ask("Circle the rent", [circle]);
    await wait(1500);
    await page.webContents.executeJavaScript("scrollBy(0, 77)");
    await check('$("sheet").innerText.includes("The page moved")');
    assert.equal(await strokes(), 0);

    // An answer to a question continues the same request.
    const question = {
      action: "choose",
      text: "Which one? | Groceries | Eating out | Both",
      effect: "none",
    };
    await ask("Circle what went over", [question]);
    await check('$("sheet").innerText.includes("Eating out")');
    const next = (thinking.turn = {
      looked: Promise.withResolvers(),
      answer: Promise.withResolvers(),
      acted: Promise.withResolvers(),
      visible: () => {},
      steps: [circle],
    });
    await run('sky.send("next", "pick:1")');
    await next.looked.promise;
    next.answer.resolve();
    await next.acted.promise;
    assert.equal(
      next.asked,
      "Circle what went over\nAsked “Which one?”, they answered: Eating out",
    );
    await check("!busy");
    assert.equal(await strokes(), 1);
    await run('sky.send("next", "clear")');
    await until(async () => (await strokes()) === 0, "Clear to work");
    console.log("Drawings stay until they are cleared or the page moves");
  } finally {
    thinking.turn = null;
    Object.assign(driver, { active, typing });
    powerMonitor.getSystemIdleTime = getSystemIdleTime;
    page.destroy();
  }
};
