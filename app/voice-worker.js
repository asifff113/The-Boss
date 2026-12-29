// Turns speech into text with Parakeet, in a process of its own. It gets a clip,
// answers with the words and keeps neither. It opens no network connection.
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

// The model spells words from pieces. The program wants to know how common each
// piece is to spell a name with them, and the model lists them in that order.
const spelling = (tokens) =>
  tokens
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      const at = line.lastIndexOf(" ");
      const piece = line.slice(0, at);
      const place = Number(line.slice(at + 1));
      return piece + "\t" + (/^<.*>$/.test(piece) || !place ? 0 : -place);
    })
    .join("\n") + "\n";
// Mono PCM16, as speech.js writes it.
function samples(audio) {
  const clip = Buffer.from(audio.buffer, audio.byteOffset, audio.byteLength);
  if (
    clip.length <= 44 ||
    clip.toString("latin1", 0, 4) !== "RIFF" ||
    clip.toString("latin1", 36, 40) !== "data" ||
    clip.readUInt16LE(22) !== 1 ||
    clip.readUInt16LE(34) !== 16
  )
    throw Error("Unsupported audio.");
  const found = new Float32Array((clip.length - 44) >> 1);
  for (let i = 0; i < found.length; i++)
    found[i] = clip.readInt16LE(44 + i * 2) / 32768;
  return { samples: found, sampleRate: clip.readUInt32LE(24) };
}

let engine, recognizer;
function read(wave, words = []) {
  const stream = engine.createOfflineStream(recognizer, words.join("\n"));
  engine.acceptWaveformOffline(stream, wave);
  engine.decodeOfflineStream(recognizer, stream);
  const { text } = JSON.parse(engine.getOfflineStreamResultAsJson(stream));
  return String(text ?? "").trim();
}
function load({ engine: file, model }) {
  engine = require(file);
  // The program can't open every file name with characters outside the Windows
  // code page, like some account names. This process works in TB's folder, and
  // from there no path contains the account name.
  const from = (name) => path.relative(process.cwd(), path.join(model, name));
  fs.writeFileSync(
    "names.vocab",
    spelling(fs.readFileSync(path.join(model, "tokens.txt"), "utf8")),
  );
  recognizer = engine.createOfflineRecognizer({
    featConfig: { sampleRate: 16000, featureDim: 80 },
    modelConfig: {
      transducer: {
        encoder: from("encoder.int8.onnx"),
        decoder: from("decoder.int8.onnx"),
        joiner: from("joiner.int8.onnx"),
      },
      tokens: from("tokens.txt"),
      modelType: "nemo_transducer",
      modelingUnit: "bpe",
      bpeVocab: "names.vocab",
      numThreads: Math.min(4, Math.max(1, os.availableParallelism() - 1)),
      provider: "cpu",
      debug: 0,
    },
    decodingMethod: "modified_beam_search",
    maxActivePaths: 2,
    hotwordsScore: 1.5,
  });
  if (!recognizer) throw Error("The voice model couldn’t start.");
  read({ samples: new Float32Array(32000), sampleRate: 16000 });
}
function answer(port, { id, load: files, audio, words }) {
  try {
    if (files) load(files);
    const started = performance.now();
    const text = files
      ? read({ samples: new Float32Array(32000), sampleRate: 16000 })
      : read(samples(audio), words);
    port.postMessage({ id, text, took: performance.now() - started });
  } catch (error) {
    port.postMessage({ id, error: error.message });
  }
}
if (process.parentPort)
  process.parentPort.on("message", ({ data }) =>
    answer(process.parentPort, data),
  );
else if (process.send)
  process.on("message", (data) =>
    answer({ postMessage: (message) => process.send(message) }, data),
  );
module.exports = { samples, spelling };
