[← TB](../README.md) · [Interrupt Controller](../app/voice-interrupt.js) · [VoiceSession](../app/voice-session.js) · [Simulator](../scripts/eval-voice-interrupt.js) · [Tests](../test/voice-interrupt.test.js)

# Echo-aware voice interruption (TB-11 prototype)

**This is an opt-in prototype, not wired into `app/main.js`.**
`VoiceSession` keeps `echoAware: false` by default so existing playback
suppression behavior is unchanged. All tests and simulations use deterministic
synthetic PCM16 waveforms; no real microphone, speakers, or external services
are used.

## State diagram

```mermaid
stateDiagram-v2
  [*] --> idle
  idle --> speaking: startPlayback
  speaking --> speaking: pure echo ignored
  speaking --> ducked: double-talk user speech
  ducked --> speaking: false interruption (within restore window)
  ducked --> idle: false interruption (stale / non-resumable)
  speaking --> interrupted: user correction transcript
  ducked --> interrupted: user correction transcript
  speaking --> idle: stop talking (playback only)
  ducked --> idle: stop talking (playback only)
  speaking --> idle: pause task (pauses active task)
  ducked --> idle: pause task (pauses active task)
  speaking --> speaking: stop listening (closes mic only)
  idle --> stopped: physical Stop
  speaking --> stopped: physical Stop
  ducked --> stopped: physical Stop
  interrupted --> stopped: physical Stop
```

## Three stop commands vs physical Stop

| Command | TB playback | Microphone | Active task | Unrelated tasks |
| --- | --- | --- | --- | --- |
| **“Stop talking”** | Stopped (no auto-resume) | Stays open | Unchanged | Unchanged |
| **“Pause task”** | Stopped (no auto-resume) | Stays open | Paused (if running) | Unchanged |
| **“Stop listening”** | Unchanged | Closed (`micOpen = false`) | Unchanged | Unchanged |
| **Physical Stop** | Stopped immediately | Follows bar Stop | Stopped | Unchanged |

Incidental mentions such as “he told me to stop talking” or “she asked to pause
the task” are rejected by `classifyStopIntent`.

## Echo simulation (synthetic PCM16, 16 kHz)

Run `node scripts/eval-voice-interrupt.js` to verify:

- Pure TB playback echo across delays (`0`, `20`, `40` samples) and gains
  (`0.3`, `0.6`, `0.9`) for both `headphones` and `loudspeakers` produces
  `0` false interruptions and `0` false actions.
- Replayed TB response transcript during playback is ignored (`ignore_echo`).
- Double-talk user correction during playback is detected in both `headphones`
  and `loudspeakers` profiles and routed only to the active task while unrelated
  tasks remain unchanged.

## Opt-in `VoiceSession` hook

`new VoiceSession({ ..., echoAware: true, echoOptions, onBargeIn })` enables
PCM16 echo correlation against `session.setPlaybackReference(bytes)`. With
`echoAware: false` (the default), `VoiceSession` continues to flush and drop
all frames during `suppress(true)`.

## Supervised hardware test plan (requires separate consent)

Synthetic PCM16 simulation cannot replace real acoustic rooms. Before enabling
`echoAware` by default, run two supervised sessions with consent:

1. **Headphones session:** Play a spoken TB reply; verify (a) zero self-echo
   triggers across silent playback, (b) gentle spoken correction interrupts
   cleanly, (c) each of the three stop phrases produces its exact table effect.
2. **Loudspeakers session:** Repeat at moderate and high speaker volume in a
   quiet room and with background speech; verify (a) TB's own voice never
   triggers an action, (b) deliberate barge-in ducks and routes the correction,
   (c) brief cough/"um" restores playback within `2.5 s`, and (d) physical
   **Stop** responds immediately every time.
