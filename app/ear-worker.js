// Says for each short block of sound whether somebody is speaking. See ear.js.
const rate = 16000;

// Mono PCM16 at the microphone's rate, as the model wants it.
function samples(audio, from) {
  const pcm = Buffer.from(audio.buffer, audio.byteOffset, audio.byteLength);
  const count = pcm.length >> 1;
  const at = (i) => pcm.readInt16LE(Math.min(i, count - 1) * 2) / 32768;
  const found = new Float32Array(Math.round((count * rate) / from));
  for (let i = 0; i < found.length; i++) {
    const place = (i * from) / rate;
    const first = Math.floor(place);
    found[i] = at(first) + (at(first + 1) - at(first)) * (place - first);
  }
  return found;
}

let engine, detector;
function load(file) {
  engine = require(file);
  // The process works in the model's folder, so its path has no characters that
  // the program can't open.
  detector = engine.createVoiceActivityDetector(
    {
      sileroVad: {
        model: "silero_vad.onnx",
        // Real building noise often passes 0.5. Short words still pass 0.7.
        threshold: 0.7,
        // Short enough for “no” and “stop”.
        minSpeechDuration: 0.05,
        minSilenceDuration: 0.1,
        windowSize: 512,
        maxSpeechDuration: 30,
      },
      sampleRate: rate,
      numThreads: 1,
      provider: "cpu",
      debug: 0,
    },
    35,
  );
  if (!detector) throw Error("The speech detector couldn’t start.");
}
function hears(audio, from) {
  engine.voiceActivityDetectorAcceptWaveform(detector, samples(audio, from));
  // It collects what was said. TB only wants to know whether.
  while (!engine.voiceActivityDetectorIsEmpty(detector))
    engine.voiceActivityDetectorPop(detector);
  return !!engine.voiceActivityDetectorIsDetected(detector);
}
function answer(post, message) {
  try {
    if (message.load) {
      load(message.load);
      post({ ready: true });
    } else
      post({ id: message.id, speaking: hears(message.audio, message.rate) });
  } catch (error) {
    post({ error: error.message });
  }
}
const port = process.parentPort;
if (port)
  port.on("message", ({ data }) =>
    answer((message) => port.postMessage(message), data),
  );
else if (process.send)
  process.on("message", (data) =>
    answer((message) => process.send(message), data),
  );
module.exports = { samples };
