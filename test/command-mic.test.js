const test = require("node:test");
const assert = require("node:assert/strict");
const { CommandMic } = require("../app/command-mic");
const { Speech } = require("../app/speech");

const rate = 16000;
const speech = Buffer.alloc(rate / 25);
for (let i = 0; i < speech.length; i += 2) speech.writeInt16LE(4000, i);
const quiet = Buffer.alloc(speech.length);
const feed = (mic, id, block, count) => {
  for (let i = 0; i < count; i++) mic.audio(id, block);
};

test("side conversation after submission never reaches speech or interrupts work", () => {
  let starts = 0;
  let commands = 0;
  const closed = [];
  const client = {
    speech: new Speech(
      () => starts++,
      () => commands++,
      null,
      rate,
    ),
    audio(block) {
      this.speech.push(block);
    },
  };
  const mic = new CommandMic((id) => closed.push(id));
  const first = mic.arm(client, rate);
  feed(mic, first, speech, 40);
  feed(mic, first, quiet, 90);
  assert.deepEqual(closed, [first]);
  assert.equal(commands, 1);

  feed(mic, first, speech, 80);
  feed(mic, first, quiet, 90);
  assert.equal(starts, 1);
  assert.equal(commands, 1);

  const second = mic.arm(client, rate);
  feed(mic, first, speech, 40);
  feed(mic, second, speech, 40);
  mic.release(second);
  assert.deepEqual(closed, [first, second]);
  assert.equal(commands, 2);
});

test("a direct audio client stops receiving bytes at the local speech boundary", () => {
  let sent = 0;
  let ended = 0;
  const client = { audio: () => sent++, endMicrophone: () => ended++ };
  const mic = new CommandMic();
  const id = mic.arm(client, rate);
  feed(mic, id, speech, 30);
  feed(mic, id, quiet, 90);
  const before = sent;
  feed(mic, id, speech, 80);
  assert.equal(sent, before);
  assert.equal(ended, 1);
  assert.equal(mic.id, undefined);
});

test("an explicit hold can end a short request, and Stop discards its clip", () => {
  let commands = 0;
  const client = {
    speech: new Speech(
      () => {},
      () => commands++,
      null,
      rate,
    ),
    audio(block) {
      this.speech.push(block);
    },
  };
  const mic = new CommandMic();
  const first = mic.arm(client, rate, true);
  feed(mic, first, speech, 30);
  feed(mic, first, quiet, 90);
  assert.equal(mic.id, first);
  mic.release(first);
  assert.equal(commands, 1);

  const second = mic.arm(client, rate, true);
  feed(mic, second, speech, 30);
  mic.cancel();
  mic.release(second);
  assert.equal(commands, 1);
  assert.equal(mic.id, undefined);
});

test("queued bytes, release events, and a different client cannot close a newer capture", () => {
  let sent = 0;
  const older = { audio() {} };
  const newer = { audio: () => sent++ };
  const mic = new CommandMic();
  const first = mic.arm(older, rate);
  mic.cancel();
  const second = mic.arm(newer, rate);
  mic.audio(first, speech);
  mic.release(first);
  mic.complete(older);
  mic.audio(second, speech);
  assert.equal(sent, 1);
  assert.equal(mic.id, second);
});
