# Diagnose this installation

`app/install-diagnosis.js` turns state that somebody already collected into a
fixed, sanitized report. It is the read-only half of "Check my computer".

## What it reads

Nothing on the machine. The caller passes one plain object:

| Field                                        | Shape                                          | Meaning                                    |
| -------------------------------------------- | ---------------------------------------------- | ------------------------------------------ |
| `install.version`, `install.expectedVersion` | semver string                                  | reported and expected app version          |
| `install.previousVersion`                    | semver string or null                          | version before an upgrade                  |
| `install.kind`                               | `"fresh"` or `"upgrade"`                       | how this install arrived                   |
| `install.selected`, `install.kept`           | objects keyed by a setting name                | settings chosen and settings still present |
| `devices`, `selectedDeviceId`                | list of `{ id }` and an id                     | input devices and the selected one         |
| `permission`                                 | `"ready"`, `"test"` or anything else           | microphone access state                    |
| `capture.state`                              | `"idle"`, `"active"`, `"stopped"` or `"error"` | capture state                              |
| `recognizer`                                 | `{ ready, reason }`                            | recognizer readiness                       |
| `helpers`                                    | list of `{ name, present, running, failed }`   | helper availability                        |
| `models`                                     | list of `{ name, status, digestOk, sizeOk }`   | per-model test status                      |
| `desktopRows`                                | rows from `app/diagnostics.js`                 | existing passive checks                    |

Anything else is dropped. The module requires no Node module and no other app
module, so it cannot start a helper, open a socket, read a file or activate a
device. A test asserts that.

## The four categories

| Reason                   | Meaning                                             |
| ------------------------ | --------------------------------------------------- |
| `missing-device`         | The device itself is absent or no longer selected.  |
| `permission-unavailable` | The device exists but the system will not allow it. |
| `helper-failure`         | A helper program is missing, stopped or errored.    |
| `bad-model`              | The model file or its last test is wrong.           |

## What never reaches the report

- Secrets, tokens, keys, passwords, account identifiers and e-mail addresses.
- Paths: home folders, install folders, log paths, helper commands, model files.
- Device labels, which can contain a person's name. Devices are counted and the
  selected one is reported by position.
- Raw screen, audio, transcript and keystroke fields.
- The text of `desktopRows`, and any row whose name is not one of the five
  known checks.

Refused field names are listed in `report.ignored`, which is the only trace they
leave. `test/install-diagnosis.test.js` asserts that no leaked value appears
anywhere in the serialized report.

## The microphone trial

A diagnosis never starts a microphone. `report.microphoneTrial` always says
`ran: false`, `reason: "not-started"` and `needsConsent: true`, with fixed steps
that tell a person how to start it from More, then Access. A passive check can
therefore never record a sound.

## Command line

```sh
node scripts/diagnose-install.js --state state.json
node scripts/diagnose-install.js --state state.json --json
```

Exit code `0` when nothing needs attention, `1` when a row does, `2` on a usage
error. The tool reads the one file named in `--state` and nothing else.

`--live` is the seam for a future collector. It is off by default and has no
implementation: the command refuses it with an error. Nothing in this repository
can probe a real device, permission, credential store, network or helper binary
from here. Collecting live state is the maintainer's decision, in a reviewed
change, and never happens in the tests.
