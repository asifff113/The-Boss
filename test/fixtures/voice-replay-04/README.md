# TB-04 voice replay matrix fixture

Synthetic data for the TB-04 slice in `planning/04.md`. Everything here is
fictional. There are no audio files, no microphone capture, no speech engine
and no personal recordings.

| File                | What it holds                                                                                     |
| ------------------- | ------------------------------------------------------------------------------------------------- |
| `clips.js`          | Twelve held-out clip descriptors with speaker, language, noise and distance, plus clip durations. |
| `engine-results.js` | Hand-written outcomes for two simulated engines over exactly the same clips.                      |
| `score.js`          | The scoring function: missed commands, false actions, unnecessary questions, latency, drops.      |

`score.js` also exports `report(engine, clips)`, which prints the denominators
first, then the four outcomes with their per-hour rates, then dropped clips on
their own lines. A malformed result set is printed as an error line rather than
silently scored.

Run the checks from the repository root with Node 24:

```sh
node --test test/tb-04-voice-replay.test.js
```

What a passing run shows:

- the matrix covers distinct speaker, language, noise and distance groups,
  including the same speaker addressing a friend, television audio, fan noise,
  an interrupted command, Bangla and mixed English;
- both engines are scored on the identical clip set;
- missed commands, false actions, unnecessary questions and answer latency are
  reported separately, with per-hour errors computed from the audio denominator;
- dropped clips are reported on their own line and are never counted as passes;
- malformed result sets are rejected: a missing, duplicate or unknown clip, an
  unknown verdict, an action without a latency or an action name, and a latency
  on a non-action.
- `report()` states the audio denominator and the per-hour rates derived from it.

What a passing run does not show: how TB behaves in a real room. The two
"engines" are hand-written transcripts, not recognition output, so the numbers
say nothing about real speech accuracy. The acceptance test in `planning/04.md`
asks for both engines to be run on identical held-out clips with real local
speech engines; that part is not implemented here and needs an approved run on a
disposable GitHub-hosted Windows runner with real audio.

No provider, network, microphone, desktop input or credential is used, and there
are no dependencies beyond Node built-ins.
