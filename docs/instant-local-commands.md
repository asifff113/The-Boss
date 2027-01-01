[← TB](../README.md) · [Commands](../app/commands.js) · [Warmer](../app/recognizer-warm.js) · [Benchmark](../scripts/eval-local-commands.js) · [Tests](../test/local-commands-instant.test.js)

# Instant local commands and selected-recognizer warm-up

TB-19 measures existing local command routing before expanding safe exact
matching for app launches/switches, browser tab actions, and common
mixed-language Banglish/Bangla phrases, and introduces an isolated
selected-recognizer warm-up helper.

## Baseline vs expanded synthetic benchmark (`50` known commands, `22` ambiguous guards)

Measured with `node scripts/eval-local-commands.js` (Node 24, fake/synthetic
routing, no Start-menu index, no live mic or provider calls):

| Metric | Baseline (`main`) | Expanded (TB-19, no Start index) | With synthetic Start index |
| --- | --- | --- | --- |
| Known matched | `34 / 50` (`68.0%`) | `47 / 50` (`94.0%`) | `50 / 50` (`100.0%`) |
| Provider calls on known routes | `16` | `3` (Start-menu-only apps) | `0` |
| App launches & switches | `15 / 20` | `17 / 20` | `20 / 20` |
| Browser tab actions & named tabs | `9 / 10` | `10 / 10` | `10 / 10` |
| Navigation, zoom & scroll | `10 / 10` | `10 / 10` | `10 / 10` |
| Mixed-language (Banglish/Bangla) | `0 / 10` | `10 / 10` | `10 / 10` |
| False positives (`22` negative guards) | `0 / 22` | `0 / 22` | `0 / 22` |
| Local match latency (p50 / p95 / max) | `0.011 / 1.662 / 4.496 ms` | `0.028 / 1.536 / 11.169 ms` | — |

The 3 remaining misses without a Start-menu index (`open telegram`,
`open brave`, `open firefox`) are resolved via Windows Start-menu indexing
(`app/start-apps.js`) at runtime rather than hardcoded into `programs` or
`windowsApps`.

## Changes made

- **`app/shortcuts.js`**: added exact `"close tab"` and `"close this tab"` →
  `primary+w`.
- **`app/languages.js`**: added strict whole-utterance Banglish + Bangla-script
  entries inside `quickCommand` (null-prototype exact lookup, zero fuzzy or
  partial-sentence matching, existing `spokenStop` and English entries
  preserved).
- **`app/commands.js`**:
  - Added exact aliases (`"brave browser"`, `"mozilla firefox"`,
    `"windows explorer"`, `"calc"`).
  - Allowed `launch <app>`, `start <app>`, `switch to <app>` (excluding
    generic in-app words like `settings`, `notes`, `mail`, `calendar`, `files`,
    `music` unless `app` is spoken), and `go to <app> app` strictly for
    allowlisted `programs` / `windowsApps` names so ambiguous phrases like
    `"go to settings"`, `"switch to the report"`, or `"open the budget"` remain
    untouched for the AI.
  - Forwarded optional `platform` through `LocalCommands.match(input, platform)`
    and `peek(input, platform)` (100% backwards-compatible when omitted).
- **`app/recognizer-warm.js`**: isolated zero-dependency `RecognizerWarmer`
  that warms **only** the selected local recognizer, deduplicates concurrent
  warm calls, cools down on idle timeout or engine switch, and reports
  `warmCount`, `cooldownCount`, `unselectedWarmedCount`, `warmDurationMs`, and
  `idleResource` (`activeRecognizers`, `rssBytes`, `cpuMs`). Not yet wired into
  `app/main.js`.

## Verification

```sh
node scripts/eval-local-commands.js
node --test test/local-commands-instant.test.js
```

Note: benchmark latency measures end-of-transcript local routing on a
synthetic harness, not live microphone capture or OS window launch time.
