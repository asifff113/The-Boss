# TB-04 voice replay matrix fixture

Synthetic data for the TB-04 slice in `planning/04.md`. Everything here is
fictional. There are no audio files, no microphone capture, no speech engine
and no personal recordings.

| File                | What it holds                                                                                                     |
| ------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `clips.js`          | Twelve held-out clip descriptors with speaker, language, noise and distance, plus clip durations.                 |
| `engine-results.js` | Hand-written outcomes for two simulated engines over exactly the same clips.                                      |
| `score.js`          | The clip scoring function: missed commands, false actions, unnecessary questions, latency, drops.                 |
| `wake-scenarios.js` | Fourteen wake and session scenarios: both wake spellings, media, filler, idle, follow-up, side talk.              |
| `wake-results.js`   | Hand-written outcomes for two more simulated engines over exactly the same scenarios.                             |
| `wake-score.js`     | The wake scoring function: false activations, missed commands, unnecessary questions, held tasks, drops, latency. |

`score.js` and `wake-score.js` each export `report(engine, rows)`, which prints
the denominators first, then the outcomes with their per-hour rates, then dropped
rows on their own lines. A malformed result set is printed as an error line
rather than silently scored.

Run the checks from the repository root with Node 24:

```sh
node --test test/tb-04-voice-replay.test.js test/tb-04-wake-scenarios.test.js
```

## Clip matrix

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

## Wake and session matrix

`wake-scenarios.js` adds the cases the clip matrix leaves open. The twelve clips
in `clips.js` are untouched, and a test asserts the existing expectations still
hold.

| Case                                | Scenarios                                                  |
| ----------------------------------- | ---------------------------------------------------------- |
| Hey TB and Hey TV                   | `w01`, `w02`, both spellings with the same command         |
| Wake phrase over noise, far         | `w03`                                                      |
| Filler with no wake phrase          | `w04`                                                      |
| Noise only, no speech               | `w05`                                                      |
| Television containing a wake phrase | `w06`                                                      |
| Media playback with no wake phrase  | `w07`                                                      |
| Repeated wake phrase                | `w08`, three repetitions and one command                   |
| Background conversation             | `w09`, `w10`, both speakers while a task is running        |
| Genuine follow-up                   | `w11`, `w12`, English and Bangla in the same session       |
| Long idle period                    | `w13`, ten minutes of silence                              |
| Microphone persistence              | `w14`, a command after the idle period with no wake phrase |

What a passing run shows:

- both wake spellings appear with a real command behind them;
- a running task is held when its owner talks to another person, and acting on
  that side talk is scored as a false activation, never as a held task;
- a genuine follow-up inside the session is scored separately from a long idle
  period and from a command that arrives after it;
- false activations and missed commands never share a scenario: a false
  activation acts where silence was right, a missed command is a real command
  that produced nothing;
- every decided scenario lands in exactly one exclusive bucket, and the overlap
  counter `missedCommandTotal` is never part of that total;
- dropped scenarios are reported on their own lines, are never counted as
  passes, and stay in the audio denominator;
- malformed result sets are rejected the same way the clip matrix rejects them,
  plus a missing result list and a negative latency.

## What a passing run does not show

How TB behaves in a real room. The four "engines" are hand-written outcomes,
not recognition output, so the numbers say nothing about real speech accuracy.
The acceptance test in `planning/04.md` asks for both engines to be run on
identical held-out clips with real local speech engines; that part is not
implemented here and needs an approved run on a disposable GitHub-hosted Windows
runner with real audio. This fixture is also independent of Antigravity 2's voice
implementation: nothing here imports from `app/`, and no implementation branch
was edited.

No provider, network, microphone, desktop input or credential is used, and there
are no dependencies beyond Node built-ins.
