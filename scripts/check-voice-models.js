// Exercises real local speech recognition (Parakeet and TinyASR), Silero VAD,
// VoiceSession, and voiceGate with real 16 kHz mono PCM16 synthetic speech
// generated from two distinct Windows SAPI voices (primary speaker + second
// speaker) plus synthetic room noise.
//
// Strictly read-only against the owner's installed preferences, models, and
// FreeVoice directory.
const assert = require("node:assert/strict");
const { execFileSync, fork } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { VoiceModel } = require("../app/voice-model");
const { TinyAsrModel } = require("../app/tinyasr");
const { Ear } = require("../app/ear");
const { Speech } = require("../app/speech");
const { VoiceSession } = require("../app/voice-session");
const { gate, confirmFor } = require("../app/voice-gate");
const { wakeCommand } = require("../app/wake-phrase");
const { Voices } = require("../app/voices");
const { local } = require("../app/commands");
const { quickCommand } = require("../app/languages");

if (process.platform !== "win32" || process.arch !== "x64") {
  console.log(
    "Skipping Windows x64 real-model audio check on",
    process.platform,
    process.arch,
  );
  process.exit(0);
}

const rate = 16000;
const blockBytes = rate / 25; // 640 bytes = 20 ms mono PCM16
const quietBlock = Buffer.alloc(blockBytes);

// Synthesize real 16 kHz mono 16-bit PCM WAV files using Windows SAPI.
function synthesizeBatch(items, dir) {
  const manifest = path.join(dir, "manifest.json");
  fs.writeFileSync(manifest, JSON.stringify(items));
  const ps = `
Add-Type -AssemblyName System.Speech
$items = Get-Content -Raw -Path '${manifest.replace(/'/g, "''")}' | ConvertFrom-Json
$fmt = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(16000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
foreach ($item in $items) {
  if ($item.voice) { $s.SelectVoice($item.voice) }
  $s.Rate = [int]($item.rate)
  $s.SetOutputToWaveFile($item.file, $fmt)
  $s.Speak($item.text)
}
$s.SetOutputToNull()
$s.Dispose()
`;
  execFileSync(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-Command", ps],
    { stdio: "pipe", timeout: 30000 },
  );
}

function readPcm16(wavPath) {
  const buf = fs.readFileSync(wavPath);
  const idx = buf.indexOf(Buffer.from("data", "ascii"));
  assert.ok(idx >= 36, "Valid WAV data chunk: " + wavPath);
  const len = buf.readUInt32LE(idx + 4);
  return buf.subarray(idx + 8, idx + 8 + len);
}

// Non-speech room noise (deterministic impulsive knocks + broadband hiss).
function makeRoomNoise(durationMs = 900) {
  const samples = Math.floor((rate * durationMs) / 1000);
  const pcm = Buffer.alloc(samples * 2);
  let seed = 0x12345678;
  for (let i = 0; i < samples; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const white = ((seed >>> 16) - 32768) / 32768;
    const impulse = i % 3200 < 40 ? Math.sin(i * 0.8) * 0.7 : 0;
    const val = Math.max(-1, Math.min(1, white * 0.25 + impulse));
    pcm.writeInt16LE(Math.round(val * 12000), i * 2);
  }
  return pcm;
}

async function waitForEar() {
  const { ear } = Speech;
  if (!ear || !ear.ready) return;
  const deadline = performance.now() + 2000;
  while (ear.answered < ear.sent && performance.now() < deadline) {
    await new Promise((r) => setImmediate(r));
  }
}

async function feedPcm(mic, id, pcm, { settleMs = 150 } = {}) {
  for (
    let offset = 0;
    offset + blockBytes <= pcm.length;
    offset += blockBytes
  ) {
    mic.audio(id, pcm.subarray(offset, offset + blockBytes));
    await waitForEar();
  }
  // Feed 1.5 s of silence (75 x 20 ms) to finish the utterance cleanly.
  for (let i = 0; i < 75; i++) {
    mic.audio(id, quietBlock);
    await waitForEar();
  }
  await new Promise((r) => setTimeout(r, settleMs));
  await mic.reading;
}

function makeWorker(workerPath) {
  return (cwd) => {
    const child = fork(workerPath, [], {
      cwd,
      stdio: "ignore",
      serialization: "advanced",
    });
    child.postMessage = (message) => child.send(message);
    return child;
  };
}

async function exerciseModel(name, model, clips, dir) {
  console.log(
    `\n=== Exercising ${name} with real synthetic two-speaker audio ===`,
  );
  await model.start();
  let clock = 1_000_000;
  let armedUntil = clock + 20_000;
  let wakeUntil = 0;
  let active = false;
  let lastAt = 0;
  let confirm = null;
  const session = {
    acceptedCount: 0,
    lastAcceptedAt: undefined,
    lastCompletedAt: undefined,
    lastRejectedAt: undefined,
    sideTalkCount: 0,
    lastCommand: "",
  };
  const results = [];
  const sideTalkReasons = new Set([
    "side-talk",
    "not-addressed",
    "incidental-stop",
    "quoted",
    "overlap",
    "third-person",
  ]);
  let transcribeCalls = 0;

  const mic = new VoiceSession({
    rate,
    now: () => clock,
    transcribe: async (wavDataUrl, signal) => {
      transcribeCalls++;
      const audio = Buffer.from(wavDataUrl.split(",")[1], "base64");
      return model.read(audio, signal);
    },
    onUtterance: ({ text }) => {
      const verdict = gate({
        text,
        state: {
          now: clock,
          armedUntil,
          wakeEnabled: true,
          wakeUntil,
          wakeFree: true,
          active,
          lastAt,
          question: null,
          confirm,
          session,
        },
        hooks: {
          wakeCommand,
          knownCommand: (c) => !!local(c) || !!quickCommand(c),
        },
      });
      results.push({ transcript: text, verdict });
      if (verdict.wake && !verdict.accept) {
        wakeUntil = clock + 8000;
        armedUntil = 0;
        confirm = null;
        return;
      }
      if (verdict.clearConfirm) {
        confirm = null;
        return;
      }
      if (verdict.confirm && !verdict.accept) {
        confirm = { text: verdict.text, until: clock + confirmFor };
        return;
      }
      if (!verdict.accept) {
        if (sideTalkReasons.has(verdict.reason)) {
          session.lastRejectedAt = clock;
          session.sideTalkCount++;
        }
        return;
      }
      confirm = null;
      if (verdict.method === "explicit") armedUntil = 0;
      if (verdict.method === "wake") wakeUntil = 0;
      lastAt = clock;
      session.acceptedCount++;
      session.lastAcceptedAt = clock;
      session.sideTalkCount = 0;
      session.lastCommand = verdict.text;
    },
    onFailure: (error) => {
      throw error;
    },
  });

  const id = mic.start(1);
  // Warm up VAD with 1 s of silence.
  for (let i = 0; i < 50; i++) mic.audio(id, quietBlock);
  await new Promise((r) => setTimeout(r, 100));

  async function runClip(key, advanceMs = 2000) {
    clock += advanceMs;
    const before = results.length;
    await feedPcm(mic, id, clips[key]);
    const got = results.slice(before);
    console.log(
      `  [${key}] ->`,
      got.length
        ? got
            .map(
              (r) =>
                `"${r.transcript}" => accept=${r.verdict.accept}` +
                (r.verdict.method ? ` (${r.verdict.method})` : "") +
                (r.verdict.confirm ? " [confirm]" : "") +
                (r.verdict.wake ? " [wake-armed]" : "") +
                ` [${r.verdict.reason}]`,
            )
            .join("; ")
        : "(no utterance / filtered by VAD)",
    );
    return got;
  }

  // 1. Initial command (explicitly armed)
  const r1 = await runClip("cmd1", 1000);
  assert.equal(r1.length, 1, `${name}: cmd1 transcribed`);
  assert.equal(r1[0].verdict.accept, true, `${name}: cmd1 accepted`);
  assert.equal(r1[0].verdict.method, "explicit");
  session.lastCompletedAt = clock + 500;
  lastAt = clock + 500;

  // 2. Second command immediately after Done ("Open Calculator")
  const r2 = await runClip("cmd2", 2000);
  assert.equal(r2.length, 1, `${name}: cmd2 transcribed`);
  assert.equal(r2[0].verdict.accept, true, `${name}: cmd2 accepted`);
  assert.equal(r2[0].verdict.method, "conversation");
  assert.match(r2[0].transcript.toLowerCase(), /open calculator/);
  session.lastCompletedAt = clock + 500;
  lastAt = clock + 500;

  // 3. Third command after a 35-second pause ("Scroll up")
  const r3 = await runClip("cmd3", 35_000);
  assert.equal(r3.length, 1, `${name}: cmd3 transcribed`);
  assert.equal(
    r3[0].verdict.accept,
    true,
    `${name}: cmd3 accepted after pause`,
  );
  assert.equal(r3[0].verdict.method, "conversation");
  session.lastCompletedAt = clock + 500;
  lastAt = clock + 500;

  // 4. Interleaved side conversation (same speaker + second speaker + incidental stop + noise)
  active = true;
  const side1 = await runClip("side_same", 2000);
  for (const r of side1)
    assert.equal(
      r.verdict.accept,
      false,
      `${name}: same-speaker side talk rejected`,
    );

  const side2 = await runClip("side_other", 2000);
  for (const r of side2)
    assert.equal(
      r.verdict.accept,
      false,
      `${name}: other-speaker command-like speech rejected`,
    );

  const incStop = await runClip("incidental_stop", 2000);
  for (const r of incStop)
    assert.equal(r.verdict.accept, false, `${name}: incidental stop rejected`);

  const incStopPhrase = await runClip("incidental_stop_phrase", 2000);
  assert.ok(
    incStopPhrase.length >= 1,
    `${name}: incidental stop phrase transcribed`,
  );
  for (const r of incStopPhrase)
    assert.equal(
      r.verdict.accept,
      false,
      `${name}: incidental stop phrase rejected`,
    );

  const beforeNoise = transcribeCalls;
  const noiseRes = await runClip("room_noise", 2000);
  for (const r of noiseRes)
    assert.equal(r.verdict.accept, false, `${name}: room noise rejected`);
  console.log(
    `  [${name}] room_noise transcriptions: ${transcribeCalls - beforeNoise}`,
  );
  active = false;

  // 5. Same words ("Open Calculator") right after side conversation -> ambiguous -> voice "Yes"
  const ambig = await runClip("cmd2", 2000);
  assert.equal(ambig.length, 1);
  assert.equal(
    ambig[0].verdict.accept,
    false,
    `${name}: ambiguous request not auto-executed`,
  );
  assert.equal(
    ambig[0].verdict.confirm,
    true,
    `${name}: ambiguous request asks for voice confirmation`,
  );

  const yes = await runClip("confirm_yes", 2000);
  assert.equal(yes.length, 1);
  assert.equal(yes[0].verdict.accept, true, `${name}: voice Yes confirms`);
  assert.equal(yes[0].verdict.method, "confirm");
  assert.match(yes[0].verdict.text.toLowerCase(), /open calculator/);

  // 6. Optional "Hey TB" and "Hey TV" wake clips (inline, two-turn, repeated, and negative)
  console.log(`  --- ${name} synthetic wake clip check ---`);
  const wakeClips = [
    { key: "hey_alone", expectWake: true, expectAccept: false },
    { key: "hey_tv_alone", expectWake: true, expectAccept: false },
    { key: "hey_tb_hey_tv", expectWake: true, expectAccept: false },
    { key: "hey_inline", expectWake: false, expectAccept: true },
    { key: "hey_tv_inline", expectWake: false, expectAccept: true },
    { key: "hey_tv_settings", expectWake: false, expectAccept: true },
    { key: "neg_tv_on", expectWake: false, expectAccept: false },
    { key: "neg_turn_off_tv", expectWake: false, expectAccept: false },
    { key: "neg_quoted_tv", expectWake: false, expectAccept: false },
    { key: "neg_tvguide", reportOnly: true },
  ];
  for (const item of wakeClips) {
    wakeUntil = 0;
    const res = await runClip(item.key, 2000);
    assert.equal(res.length, 1, `${name}: ${item.key} transcribed`);
    const v = res[0].verdict;
    const woke = Boolean(v.wake || (v.accept && v.method === "wake"));
    console.log(
      `  [wake-summary ${name}] ${item.key}: transcript=${JSON.stringify(res[0].transcript)} woke=${woke} accept=${v.accept} routed=${JSON.stringify(v.text ?? "")} reason=${v.reason}`,
    );
    if (item.reportOnly) continue;
    if (item.expectWake) {
      assert.equal(v.wake, true, `${name}: ${item.key} should arm wake window`);
      assert.equal(
        v.accept,
        false,
        `${name}: ${item.key} should not submit a task`,
      );
    } else if (item.expectAccept) {
      assert.equal(
        v.accept,
        true,
        `${name}: ${item.key} should submit inline command`,
      );
      assert.equal(
        v.method,
        "wake",
        `${name}: ${item.key} should route via wake`,
      );
    } else {
      assert.equal(v.accept, false, `${name}: ${item.key} must not accept`);
      assert.notEqual(v.wake, true, `${name}: ${item.key} must not wake`);
    }
  }

  // Two-turn "Hey TV" -> "Open Calculator"
  wakeUntil = 0;
  const tvArm = await runClip("hey_tv_alone", 2000);
  assert.equal(tvArm.length, 1);
  assert.equal(tvArm[0].verdict.wake, true, `${name}: Hey TV arms wake window`);
  const tvNext = await runClip("cmd2", 2000);
  assert.equal(tvNext.length, 1);
  assert.equal(
    tvNext[0].verdict.accept,
    true,
    `${name}: command after Hey TV accepted`,
  );
  assert.equal(tvNext[0].verdict.method, "wake");

  // Two-turn "Hey TB" -> "Open Calculator"
  wakeUntil = 0;
  const heyAlone = await runClip("hey_alone", 2000);
  assert.equal(heyAlone.length, 1);
  assert.equal(heyAlone[0].verdict.accept, false);
  assert.equal(
    heyAlone[0].verdict.wake,
    true,
    `${name}: Hey TB arms wake window`,
  );
  const heyNext = await runClip("cmd2", 2000);
  assert.equal(heyNext.length, 1);
  assert.equal(
    heyNext[0].verdict.accept,
    true,
    `${name}: command after Hey TB accepted`,
  );
  assert.equal(heyNext[0].verdict.method, "wake");

  // 7. Stop closes capture with zero extra openings
  assert.equal(mic.id, id);
  assert.equal(mic.sessions, 1);
  mic.stop(id);
  assert.equal(mic.open, false);
  model.close();
  console.log(
    `=== ${name} PASSED (1 session opening, all real-audio assertions green) ===`,
  );
}

async function main() {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "tb-real-audio-"));
  let ear;
  try {
    // Verify owner's installed config read-only BEFORE and AFTER.
    const appDataTb = path.join(process.env.APPDATA || "", "TB");
    const prefsFile = path.join(appDataTb, "preferences.json");
    const prefsBefore = fs.existsSync(prefsFile)
      ? fs.readFileSync(prefsFile, "utf8")
      : null;
    if (prefsBefore) {
      const parsed = JSON.parse(prefsBefore);
      console.log("Owner installed config snapshot:", {
        voiceMode: parsed.voiceMode,
        voiceModel: parsed.voiceModel,
        wakeVoice: parsed.wakeVoice,
        whisperDeleted: parsed.whisperDeleted,
      });
    }

    // Generate real two-speaker Windows SAPI 16 kHz mono WAVs.
    const primary = "Microsoft David Desktop";
    const other = "Microsoft Zira Desktop";
    const specs = [
      { key: "cmd1", voice: primary, rate: 0, text: "Scroll down." },
      { key: "cmd2", voice: primary, rate: 0, text: "Open calculator." },
      { key: "cmd3", voice: primary, rate: 0, text: "Scroll up." },
      {
        key: "side_same",
        voice: primary,
        rate: 0,
        text: "Can you pass me the charger?",
      },
      {
        key: "side_other",
        voice: other,
        rate: 0,
        text: "Could you open the other tab?",
      },
      { key: "incidental_stop", voice: other, rate: -2, text: "Stop." },
      {
        key: "incidental_stop_phrase",
        voice: other,
        rate: 0,
        text: "Stop the video.",
      },
      { key: "confirm_yes", voice: primary, rate: -1, text: "Yes, do it." },
      {
        key: "hey_inline",
        voice: primary,
        rate: -1,
        text: "Hey T B, scroll down.",
      },
      { key: "hey_alone", voice: primary, rate: -1, text: "Hey T B." },
      { key: "hey_tv_alone", voice: primary, rate: -1, text: "Hey T V." },
      {
        key: "hey_tb_hey_tv",
        voice: primary,
        rate: -1,
        text: "Hey T B, Hey T V.",
      },
      {
        key: "hey_tv_inline",
        voice: primary,
        rate: -1,
        text: "Hey T V, open calculator.",
      },
      {
        key: "hey_tv_settings",
        voice: primary,
        rate: -1,
        text: "Hey T V, open TV settings.",
      },
      { key: "neg_tv_on", voice: other, rate: 0, text: "The TV is on." },
      {
        key: "neg_turn_off_tv",
        voice: other,
        rate: 0,
        text: "Turn off the TV.",
      },
      {
        key: "neg_quoted_tv",
        voice: other,
        rate: -1,
        text: "She said, Hey T V.",
      },
      { key: "neg_tvguide", voice: other, rate: 0, text: "Hey TVGuide." },
    ].map((spec) => ({ ...spec, file: path.join(workDir, spec.key + ".wav") }));
    synthesizeBatch(specs, workDir);
    const clips = Object.fromEntries(
      specs.map((s) => [s.key, readPcm16(s.file)]),
    );
    clips.room_noise = makeRoomNoise(900);

    // Start real Silero VAD (Ear).
    const engine = require.resolve("sherpa-onnx-win-x64");
    const hearingDir = path.join(__dirname, "../packaging/hearing");
    ear = new Ear({
      engine,
      folder: hearingDir,
      fork: makeWorker(path.join(__dirname, "../app/ear-worker.js")),
    });
    await ear.listen(6000);
    assert.equal(ear.ready, true, "Silero VAD (Ear) loaded");
    Speech.ear = ear;

    // 1. Test TinyASR using installed worker & installed model (read-only).
    const tinyWorkerDir = path.join(
      process.env.LOCALAPPDATA || "",
      "Programs",
      "TB",
      "resources",
      "tinyasr",
    );
    const tinyModelDir = path.join(appDataTb, "models", "tinyasr");
    const tiny = new TinyAsrModel({ dir: tinyWorkerDir, folder: tinyModelDir });
    assert.equal(
      tiny.ready(),
      true,
      "Installed TinyASR model and worker must be ready",
    );
    await exerciseModel("TinyASR (installed)", tiny, clips, workDir);

    // 2. Test Parakeet using sherpa-onnx + read-only Parakeet model if present.
    const parakeetShared = [
      path.join(appDataTb, "models", "parakeet"),
      path.join(
        process.env.LOCALAPPDATA || "",
        "FreeVoice",
        "models",
        "parakeet-tdt-0.6b-v2-int8",
      ),
      "D:\\projects\\freevoice\\bench\\models\\sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-int8",
    ].find((p) => fs.existsSync(path.join(p, "encoder.int8.onnx")));
    assert.ok(
      parakeetShared,
      "Parakeet ONNX model directory found for read-only test",
    );
    const parakeetTemp = path.join(workDir, "parakeet-scratch");
    const parakeet = new VoiceModel({
      folder: parakeetTemp,
      shared: parakeetShared,
      fork: makeWorker(path.join(__dirname, "../app/voice-worker.js")),
    });
    assert.equal(parakeet.ready(), true, "Parakeet VoiceModel ready");
    await exerciseModel(
      `Parakeet (${parakeetShared})`,
      parakeet,
      clips,
      workDir,
    );

    // 3. Verify owner's exact installed configuration routing with Voices.choose():
    //    (a) When Parakeet files are present -> selects "parakeet"
    //    (b) With owner's exact APPDATA folders (voiceModel: "parakeet", whisperDeleted: true)
    //        -> gracefully falls back to installed "tinyasr" without altering saved preference.
    const fakeWhisper = {
      available: () => true,
      ready: () => false,
      stop() {},
      close() {},
    };
    const tinyCheck = new TinyAsrModel({
      dir: tinyWorkerDir,
      folder: tinyModelDir,
    });
    const parakeetMissing = new VoiceModel({
      folder: path.join(appDataTb, "models", "parakeet"),
      fork: makeWorker(path.join(__dirname, "../app/voice-worker.js")),
    });
    let chosenServer = null;
    const ownerVoices = new Voices({
      servers: {
        whisper: fakeWhisper,
        tinyasr: tinyCheck,
        parakeet: parakeetMissing,
      },
      folders: {
        whisper: path.join(workDir, "w"),
        tinyasr: tinyModelDir,
        parakeet: path.join(workDir, "p"),
      },
      installed: true,
      config: () => ({ voiceModel: "parakeet", whisperDeleted: true }),
      save: () => {
        throw Error("Voices.choose must not overwrite owner preferences");
      },
      use: (srv) => (chosenServer = srv),
    });
    ownerVoices.choose();
    const expectedChoice = parakeetMissing.ready() ? "parakeet" : "tinyasr";
    assert.equal(ownerVoices.chosen, expectedChoice);
    assert.equal(
      chosenServer,
      expectedChoice === "parakeet" ? parakeetMissing : tinyCheck,
    );
    console.log(
      `\nOwner config Voices.choose() check PASSED: voiceModel="parakeet" resolved to "${ownerVoices.chosen}" (preference preserved).`,
    );
    ownerVoices.close();

    // Confirm owner preferences file is byte-for-byte identical.
    if (prefsBefore !== null) {
      assert.equal(
        fs.readFileSync(prefsFile, "utf8"),
        prefsBefore,
        "Owner preferences.json must remain untouched",
      );
    }
    console.log(
      "\nALL real-model & synthetic two-speaker audio checks PASSED.",
    );
  } finally {
    Speech.ear = null;
    ear?.close();
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
