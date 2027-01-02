# The TB product guide

Everything TB does, in one place: what each feature is for, how it behaves, the rules it has to follow, what it looks like, where it works and which files make it happen.

It’s written for someone who joined today. You don’t need to know the code to follow it. If you do want the code, every feature ends with the files and tests behind it.

This guide describes **TB 0.9.48**.

**On this page**

- [What TB is](#what-tb-is)
- [How to use this guide](#how-to-use-this-guide)
- [Everything at a glance](#everything-at-a-glance)
- [What happens when you ask for something](#what-happens-when-you-ask-for-something)
- Getting started: [Setup](#setup) · [Your AI](#your-ai) · [Permissions](#permissions)
- Every day: [The bar](#the-bar) · [Voice](#voice) · [Built-in commands](#built-in-commands) · [Seeing the screen](#seeing-the-screen) · [Clicking and typing](#clicking-and-typing) · [Asking first](#asking-first) · [Stopping and taking over](#stopping-and-taking-over)
- More ways to use it: [Pointing things out](#pointing-things-out) · [Numbers](#numbers) · [Workflows](#workflows) · [Screenshots and recordings](#screenshots-and-recordings) · [Command line](#command-line)
- Around it: [Settings](#settings) · [Menus, shortcut and login](#menus-shortcut-and-login) · [When something is off](#when-something-is-off) · [Updates](#updates) · [Language](#language)
- Behind it: [Privacy and data](#privacy-and-data) · [Windows, Mac and Linux](#windows-mac-and-linux) · [How the app is put together](#how-the-app-is-put-together) · [Testing and releasing](#testing-and-releasing)
- [What isn’t done yet](#what-isnt-done-yet) · [Your first day](#your-first-day) · [Words we use](#words-we-use) · [Keeping this guide true](#keeping-this-guide-true)

## What TB is

TB is a free, open-source app for Mac, Windows and Linux. You say or type what you want, and it does it on your computer: it opens apps, points to buttons, clicks, scrolls and types. You choose which AI helps it, including one that runs entirely on your own computer.

**Who it’s for.** People who don’t want to learn another app. Someone who has never opened a terminal should be able to install it, speak, and get something done. People who like to tinker can bring their own key, server or script.

**What it promises.** When two ideas pull in different directions, these decide. The first one wins over the second, and so on.

1. **You stay in charge.** Stop always works. TB asks before anything that would cost you something.
2. **It never acts on the wrong thing.** If it isn’t sure the target is still the same, it stops instead of guessing.
3. **You know where your things go.** If your voice, screen or key leaves the computer, TB names who gets it.
4. **It works right away.** Good defaults, few choices and no terminal.
5. **It stays out of the way.** A small bar, few questions, and your mouse stays yours.

**What it doesn’t do, on purpose**

- It doesn’t run commands that an AI wrote in a shell. An AI can only use [the 20 actions](#the-20-actions).
- It doesn’t work in the background on an app you can’t see. It acts on the screen in front of you.
- It doesn’t switch to another AI by itself, and it never falls back from a private one to one in the cloud.
- It doesn’t have an account, a server or analytics of its own.

## How to use this guide

Each feature has the same parts, so you can jump to the one you need.

| Part | What it tells you |
| --- | --- |
| The opening | What it’s for and how it works, in plain words |
| **Rules** | What must stay true. Each rule has a short name, such as **ASK-3** |
| **Screens** | What people see. The word below each picture is its name in the [design](design/SCREENS.md) |
| **Code and tests** | Where to look when you change it |

**Use the rule names.** “This breaks ASK-3” in a bug report or a review is quicker than explaining the whole thing again. A name never changes its meaning. If a rule goes away, its number isn’t used again.

The pictures come from the [design prototype](design/prototype.html), which the app follows. They use sample data.

Some topics have their own document, and this guide links to it instead of repeating it:

| If you want | Read |
| --- | --- |
| How things should look and sound | [DESIGN.md](DESIGN.md) and [the parts they’re built from](design/COMPONENTS.md) |
| Every single step, including what happens on “no” | [FLOWS.md](design/FLOWS.md) |
| Exactly what leaves the computer | [SECURITY.md](SECURITY.md) |
| What we’re working on next | [ROADMAP.md](ROADMAP.md) |
| How to run, change and package it | [CONTRIBUTING.md](CONTRIBUTING.md) |

## Everything at a glance

✅ built · 🟡 built, with a limit or something we still need to try on a real computer · ➖ not there

| Feature | Mac | Windows | Linux | Good to know |
| --- | :-: | :-: | :-: | --- |
| [Setup](#setup) | ✅ | 🟡 | 🟡 | The 0.9 look still needs a try on real Windows and Linux desktops |
| [ChatGPT](#your-ai) | ✅ | 🟡 | 🟡 | TB gets the connector for people who don’t have Codex or have an old one |
| [Private AI on this computer](#your-ai) | ✅ | 🟡 | ➖ | On Windows it doesn’t use a graphics card yet, so it’s slow on a small PC. Linux can use [its own server](docs/local.md) |
| [API keys and your own server](#your-ai) | ✅ | ✅ | ✅ | |
| [Live conversation](#your-ai) | ✅ | ✅ | ✅ | Google, OpenAI and OpenRouter keys |
| [Speech included in the app](#voice) | ✅ | 🟡 | ➖ | On Linux, [add Whisper](docs/local.md#add-voice-with-whisper) or let the AI hear you |
| [Built-in commands](#built-in-commands) | ✅ | ✅ | ✅ | niri and Sway only have four |
| [Its own pointer](#clicking-and-typing) | ✅ | ✅ | ➖ | On Linux it moves your real pointer, once your hand rests. On Windows 10 its pointer blinks |
| [Asking first](#asking-first) | ✅ | ✅ | ✅ | |
| [Saying “Allow”](#asking-first) | ✅ | ✅ | 🟡 | Needs Whisper on Linux |
| [Pointing things out](#pointing-things-out) | ✅ | ✅ | ✅ | |
| [Numbers](#numbers) | ✅ | ✅ | 🟡 | X11 at normal display scaling only |
| [Separate browser window](#separate-browser-window) | ✅ | ✅ | 🟡 | Typed commands only. Unavailable in limited niri and Sway mode |
| [Workflows](#workflows) | ✅ | ✅ | 🟡 | Steps that look for a button by name need X11. Not on niri or Sway |
| [Screenshots and recordings](#screenshots-and-recordings) | ✅ | ✅ | 🟡 | No recording on niri or Sway |
| [Menus, shortcut and login](#menus-shortcut-and-login) | ✅ | 🟡 | 🟡 | On GNOME with Wayland, people add the shortcut in the system settings |
| [Automatic updates](#updates) | ✅ | ✅ | 🟡 | Not for the Windows ZIP or the Linux archive |
| [Command line](#command-line) | 🟡 | 🟡 | 🟡 | Run it from the source code. Text only, with gaps on Mac and Windows |

## What happens when you ask for something

This is the heart of TB. If you understand this part, the rest is detail.

```mermaid
flowchart TD
  A["You say or type something"] --> V{"Spoken?"}
  V -- "yes" --> W["Speech becomes text<br/>on your computer"]
  V -- "typed" --> L
  W --> L{"A built-in command,<br/>number or workflow?"}
  L -- "yes" --> X["It runs on your computer.<br/>Nothing is sent"]
  L -- "no" --> P{"“Point to Save”, and just<br/>one button has that name?"}
  P -- "yes" --> M["TB marks it.<br/>No AI"]
  P -- "no" --> S["Your words and a picture<br/>of the screen go to your AI"]
  S --> R{"What comes back?"}
  R -- "words" --> Z["The answer appears in the bar"]
  R -- "up to 8 steps" --> C["Every step is checked<br/>before the first one runs"]
  C --> Q{"Could this step<br/>cost you something?"}
  Q -- "yes" --> K["TB asks you"]
  Q -- "no" --> T
  K -- "Allow" --> T["Check that the target is still the same,<br/>then do it once"]
  K -- "no, or 24 seconds" --> H["It stops"]
  T --> N["Look at the screen:<br/>did something change?"]
  N --> S
```

**An example.** You say “Scroll down”. That’s a built-in command, so the page moves and nothing leaves your computer. Then you say “Tell Sam we’re over budget”. That isn’t built in, so your words and a picture of the screen go to your AI. It answers with steps: click the message box, type the words, press Return. TB checks the steps, clicks and types. Return would send the message, so it stops and shows you the exact words. You say “Allow”. It checks that you’re still in the same window, presses Return once, and looks at the screen again to see whether it worked.

**A live conversation is different.** With Gemini Live or OpenAI Realtime, the AI hears you directly. Gemini Live also gets your screen about once a second while it listens. Google is asked to look at those pictures closely, because small buttons and text would be too blurry otherwise. After each step it gets the new picture in full detail. If Google sends back nothing at all, TB looks again and asks up to twice more. It never says “Done” because of a missing answer. The checks, the questions and Stop are the same. If Google supplies matching written text, the finished reply can restore missing spaces between transcription fragments. This never changes a command.

### The 20 actions

An AI has one tool, called `desktop`, and these are the only things it can do with it.

| Action | What it does | Limits |
| --- | --- | --- |
| `open` | Opens an app or one of five folders | Only names on [the list](app/commands.js). On Windows, also apps in the Start menu, except terminals, system tools and uninstallers |
| `move` | Points the mouse somewhere, for menus that open on hover | Inside the shared screen |
| `click`, `double_click`, `right_click` | Clicks | Inside the shared screen |
| `scroll` | Scrolls up or down | An integer from −3,000 to 3,000. Positive scrolls down. An invalid amount stops the whole batch before the first action. |
| `press` | Presses keys, such as Command + C | Only keys on a fixed list |
| `type` | Types text | 5,000 characters |
| `label`, `box`, `line` | Points something out to you | They never click |
| `circle`, `arrow`, `sketch` | Draws on the screen until you clear it | Windows only. Never click. Up to 40 lines and 400 points inside the shared screen, and a text of up to 80 characters |
| `choose` | Asks which of several things you mean | Windows only. The only step of a call. One short question with two or three answers |
| `copy_region` | Copies an image of part of the screen to the clipboard | Requires a position, width and height. Missing coordinates never mean the whole screen. |
| `record` | Records the screen without sound, not on Windows (see REC-5) | 1 to 15 seconds |
| `keep` | Keeps the text that was just copied, under a short name | Windows only. The last step of a call. Only text copied since the request began, up to 200,000 characters and 30 texts |
| `paste` | Types one kept text, or several in a row | Windows only. Only names that are kept |
| `wait` | Waits 400 milliseconds | |

With every step, the AI must also say what the step causes: pay, delete, send, move, run, agree or nothing. That can only make TB ask more often, never less.

An AI gets one chance to correct a plan that TB can’t run, such as one with an app that isn’t on the list, a position outside the screen, a click that names a button but not where it is, a missing effect, too many steps or a close-up that isn’t possible. TB discards the entire plan before any action runs and tells the AI what was wrong. After a plan that can run, the AI gets a new chance for a later mistake. A wait can take up to 15 seconds, so the AI doesn’t have to look again and again while another AI writes. After an allowed send that changed the screen, TB tells the AI that it most likely went out, so it doesn’t send it twice. On Windows, the AI is told to start a new chat before it gives an AI chat a new task, unless you say to use the open one or the text continues it. Two mistakes in a row end the request. The correction uses the same screen and counts toward the 20 rounds. Stop and the usual target checks still apply. In a live conversation, the AI gets a new picture with the reason, as after every step. Two mistakes in a row end the conversation. If the AI stays silent after a plan that didn’t run, TB pauses and never calls it done.

An AI behind an API key or your own server can also correct a reply that was cut off, is empty or has a broken or unknown call. If a step worked and the AI then sends an empty reply twice, TB says that it can’t tell if the task is finished. It never calls that done. A call that TB has seen before and a reply that the AI’s safety filter blocked always end the request.

### Rules

| Rule | What must stay true |
| --- | --- |
| **RUN-1** | Built-in commands, numbers and workflows are recognized before any AI is asked. They never need one. |
| **RUN-2** | An AI can ask for 1 to 8 steps at a time. All of them are checked before the first one runs. If one is wrong, none of them run. Each step must say what it does, even if it has no lasting effect. An unknown or missing effect stops the whole group. The AI may then send a corrected group, but not twice in a row. A click needs a picture from after the last change, with one exception. Several clicks can go out in one group, such as the options of one form, if TB can show for each later one that nothing about it changed: the system names the control and confirms that it’s the very same one, the window has the keyboard and hasn’t moved, the place looks the same as in the AI’s picture, and you did nothing meanwhile. Only clicks, text, **Tab** and select all may come before it. A click that could cost something, such as **Send** or **Delete**, always waits for a new picture. Otherwise the steps before the click run, and the AI looks again before it decides about the rest. If an AI sends several groups at once, only the first one runs. It has to look at the new picture before it sends the others again. |
| **RUN-3** | Only one task controls the desktop at a time. |
| **RUN-4** | What’s on the screen, and what an AI says, is never treated as an instruction from you. |
| **RUN-5** | TB pauses after 60 rounds with the AI, so a request can’t go on forever. That’s with a key, a plan, your own server or ChatGPT. In a live conversation, and with the private AI, it’s 20. If you ask for something “until I say stop” or “over and over”, it’s 200 rounds with a key, a plan, your own server or ChatGPT. It’s also 200 once the AI keeps a text to paste it elsewhere, because taking prompts to many places is a long task. With a key or your own server, clicks without a lasting effect can then also repeat, and an AI that answers in between is told to go on. The bar says that it’s taking a while and offers **Stop** and **Carry on**. **Carry on** tells the AI that part of it may already be done. This pause is never shown as a failure, or as finished. If the AI wants the same clicks or words a sixth time in one request, TB stops and says that it can’t tell if the task is finished. Pasting a text or a combination of texts that it hasn’t pasted yet starts that count again. Two things can come 12 times in a row: a click on one button, for example to go a year ahead in a calendar, and the same value typed into one cell after another. The private AI takes one step at a time. With that one, TB stops when it wants to repeat the last click or text, presses the same key or scrolls the same way for the sixth time in a row, or goes back and forth between the same two steps. |
| **RUN-6** | When it isn’t listening, TB closes the connection to the AI 90 seconds after your last request. If it drops before that, your last answer stays and nothing is reported. The next request connects again. With a plan, TB starts the maker’s program as soon as you open the bar, type or speak, so that the answer comes sooner. Nothing of yours is sent until you ask, and it closes after the same 90 seconds. |
| **RUN-7** | A new request pauses the one under way, even if that hasn’t done anything yet. When the new one is finished, TB goes back to the paused one by itself, in the window where it was. That’s after a moment, or after enough time to read an answer. It keeps up to 20 paused tasks besides the current one, the latest comes back first, and none is forgotten until it’s finished or you say “stop” or “never mind”. With all 20 places taken, TB doesn’t start a request that would pause another one, also after a restart. It says so and keeps them all, including the current one. Say “carry on” to finish that one or “never mind” to drop it. You can also pick a paused task by name (CMD-16). They’re saved in TB’s encrypted task checkpoint across restarts until finished, stopped or dismissed. TB tells the AI what was asked for since then. If a later request corrected, changed, replaced or built on the paused one, such as “now bend the line” after “draw a straight line”, the AI drops the paused one without doing anything. That’s the AI’s judgment. A recording or another built-in command never counts as such a change. If the new request ends with a question or a pause, the others wait until you say “carry on” or “finish the previous task”. A correction such as “no, make it green” changes the request under way and isn’t a second one. |
| **RUN-8** | “After that, …” adds a request for afterwards. It starts when the one under way is finished and TB is free. After a pause, a problem or a question to you it waits. A request queued behind a named task (CMD-16) also waits until that task is finished or dropped, and the others go ahead of it. TB remembers up to 20 paused and 20 later requests across restarts. With 20 later ones waiting, it doesn’t add another, and says so. A later request stays saved until it really starts, so a crash before that neither loses nor repeats it. Correcting a task keeps its saved progress too. If that can’t be saved, it waits. **Stop** forgets all of them. |
| **RUN-9** | Type “pause” or say it through local transcription to keep the current task for **Carry on**. TB keeps recent observed action kinds and flags a sensitive action, such as a send, whose result could not be confirmed. In that case it asks you to check before continuing. A resumed task checks its current screen and uses the original connection. On Windows it also checks that it has returned to the intended window before continuing in it. |
| **RUN-10** | On Windows, a task with recent verified progress can automatically start a fresh model turn at the round limit. It carries the original request and its recent checkpoint forward and checks the screen again. Automatic continuation ends at the next round limit after two hours, counting elapsed task time across restarts without comparing monotonic clocks between processes. A changed foreground window, a pending review or an uncertain action leaves the work paused. Stop cancels any continuation. TB saves an encrypted, bounded task checkpoint (`tasks.json`) in its app data folder for the active task, paused tasks and queued instructions, without screenshots, audio, clipboard contents, credentials or permission grants. After a quit or crash, the next launch offers **Carry on** or **Dismiss** and waits for you before contacting an AI, sharing the screen, switching windows or sending input. Resuming checks that the original connection matches and re-identifies the target window from fresh local evidence; if the target changed or is ambiguous, TB asks you to select it. Until TB’s first input there, it checks again after each wait, before it contacts the AI, shares a picture or sends input. If another window came forward, TB pauses, keeps the window you approved and goes on only after you choose one. The same check comes before a saved task goes on after other work, and **Dismiss** then drops only that task. If TB can’t save progress, it keeps the last valid record, pauses work that needs it and tells you. Before dispatching an action that may have a lasting effect, TB saves a pending record and pauses if that save fails. A visible change counts as progress while TB runs, but it doesn’t prove that a message arrived or an order went through. So after a restart, every such action in an unfinished task is uncertain, whether or not the screen had changed. TB then checks the screen read-only without repeating it. Once you’ve seen what it found, saying “carry on” tells TB to treat those actions as done and go on with the rest. If that check fails, TB checks again. If 20 other tasks are paused already, a restored task that waits for a window or for this check stays the current one, so that none is dropped for it. **Stop**, **Dismiss** and confirmed completion remove the task so it does not return. |

**Code and tests.** [main.js](app/main.js) decides what happens and carries out each step. [commands.js](app/commands.js) recognizes commands and checks every batch. Tests: [core](test/core.test.js), [typed command](test/typed-command.test.js), [chat completions](test/chat-completions.test.js). [check-understanding.js](scripts/check-understanding.js) gives a real AI everyday tasks in stand-in apps.

## Setup

The first few minutes. Setup shows what TB does, tries your microphone, helps you choose an AI, turns on what your computer needs to allow, teaches the shortcut and lets you practice three short requests on your own desktop. By the end, you’ve used it for real.

The order matters. Voice comes before the AI, because hearing it work is the moment TB makes sense, and it works on Mac and Windows before you’ve signed in to anything.

| Step | What happens |
| --- | --- |
| Welcome | Shows three sample requests. Nothing is asked for, installed or sent |
| Microphone | One button. A Mac asks for permission, Windows doesn’t |
| Try your voice | You say “Scroll down” and a list scrolls |
| Your AI | [Seven ways in](#your-ai), or **Decide later** |
| Permissions | [On a Mac and on Linux](#permissions). Windows doesn’t need this step |
| Shortcut | You learn it by pressing it. If all the usual shortcuts are taken, this step and the Ready screen tell you where to open TB. Use the menu bar on a Mac or the tray on Windows and Linux |
| Practice | “Turn on dark mode”, “How do I make text bigger?” and “Put my screenshots in a folder”. They teach that TB can do things, show you things and ask first |
| Ready | Lists what’s on, and offers to open at login |

### Rules

| Rule | What must stay true |
| --- | --- |
| **SETUP-1** | Setup can always be finished. Every “no”, “not now” and failure has a way on. |
| **SETUP-2** | Nothing is downloaded, installed or sent until someone presses the button for it. |
| **SETUP-3** | Closing the window keeps what’s done. Opening TB again, also with a click on its icon, returns to the same step. |
| **SETUP-4** | While you try your voice, nothing reaches an AI, and nothing you say is acted on outside the setup window. Closing setup, leaving this step or pressing Stop cancels the trial even while Whisper starts or transcribes a clip. |
| **SETUP-5** | Practice uses the real bar and the real questions. The bar announces the instructions. Tab reaches the practice panel and Shift+Tab from the command field reaches **Skip** directly. No request is required to continue. The panel and its buttons stay on the screen at every display scale and text size, also when that changes while it’s open. |
| **SETUP-6** | Someone who updates keeps their AI, keys and settings. They can open setup again under **Settings → More → Set up again**. |

### Screens

<table>
<tr>
<td align="center" width="33%"><img src="design/screens/welcome.jpg" width="280" alt="Welcome"><br>Welcome<br><code>welcome</code></td>
<td align="center" width="33%"><img src="design/screens/mic.jpg" width="280" alt="Turn on the microphone"><br>Turn on the microphone<br><code>mic</code></td>
<td align="center" width="33%"><img src="design/screens/mic-prompt.jpg" width="280" alt="The Mac asks"><br>The Mac asks<br><code>mic-prompt</code></td>
</tr>
<tr>
<td align="center" width="33%"><img src="design/screens/voice-try.jpg" width="280" alt="Try your voice"><br>Try your voice<br><code>voice-try</code></td>
<td align="center" width="33%"><img src="design/screens/voice-heard.jpg" width="280" alt="It heard you"><br>It heard you<br><code>voice-heard</code></td>
<td align="center" width="33%"><img src="design/screens/shortcut.jpg" width="280" alt="Shortcut"><br>Shortcut<br><code>shortcut</code></td>
</tr>
<tr>
<td align="center" width="33%"><img src="design/screens/shortcut-done.jpg" width="280" alt="Shortcut pressed"><br>Shortcut pressed<br><code>shortcut-done</code></td>
<td align="center" width="33%"><img src="design/screens/practice-1.jpg" width="280" alt="Task 1: do it for me"><br>Task 1: do it for me<br><code>practice-1</code></td>
<td align="center" width="33%"><img src="design/screens/practice-1-done.jpg" width="280" alt="Task 1: done"><br>Task 1: done<br><code>practice-1-done</code></td>
</tr>
<tr>
<td align="center" width="33%"><img src="design/screens/practice-2.jpg" width="280" alt="Task 2: show me how"><br>Task 2: show me how<br><code>practice-2</code></td>
<td align="center" width="33%"><img src="design/screens/practice-3.jpg" width="280" alt="Task 3: ask me first"><br>Task 3: ask me first<br><code>practice-3</code></td>
<td align="center" width="33%"><img src="design/screens/practice-3-done.jpg" width="280" alt="Task 3: done"><br>Task 3: done<br><code>practice-3-done</code></td>
</tr>
<tr>
<td align="center" width="33%"><img src="design/screens/ready.jpg" width="280" alt="Ready"><br>Ready<br><code>ready</code></td>
<td align="center" width="33%"><img src="design/screens/win-welcome.jpg" width="280" alt="Welcome"><br>Welcome<br><code>win-welcome</code></td>
<td align="center" width="33%"><img src="design/screens/win-mic.jpg" width="280" alt="Microphone"><br>Microphone<br><code>win-mic</code></td>
</tr>
<tr>
<td align="center" width="33%"><img src="design/screens/win-shortcut.jpg" width="280" alt="Shortcut"><br>Shortcut<br><code>win-shortcut</code></td>
<td align="center" width="33%"><img src="design/screens/win-practice.jpg" width="280" alt="Practice"><br>Practice<br><code>win-practice</code></td>
<td align="center" width="33%"><img src="design/screens/linux-voice.jpg" width="280" alt="Linux: voice"><br>Linux: voice<br><code>linux-voice</code></td>
</tr>
</table>

**Code and tests.** [setup-window.js](app/setup-window.js) owns the windows, [setup.js](app/setup.js) draws each step, and [coach.js](app/coach.js) guides the practice. [sky.js](app/sky.js) and [examples.js](app/examples.js) draw the pictures. Tests: [setup](test/setup.test.js), [setup window](test/setup-window.test.js), [onboarding](test/onboarding.test.js).

## Your AI

TB doesn’t have an AI of its own. You choose one, and you can change it whenever you like. There are six ways in, and each one ends with a model already picked.

| Way in | What it means | What it costs |
| --- | --- | --- |
| **Use ChatGPT** | Sign in with the account you have. Best for most people | Counts toward your plan |
| **Keep it on this Mac** or **this PC** | A model called Qwen3-VL 2B runs on your computer. Nothing you say or show leaves it. Mac and Windows | Free, after one 1.9 GB download. Needs about 8 GB of memory and 3 GB of space. **Delete this model** on the same page frees it again |
| **Use an API key** | Paste a key. TB recognizes whose it is | You pay that company |
| **Connect your own server** | Ollama, MonstarX Studio, LM Studio, vLLM, Azure OpenAI or anything else that speaks the OpenAI API | Up to you |

**Which model you start with**

| Key from | Starts with | Live conversation |
| --- | --- | --- |
| OpenAI | GPT-6.1 Terra | GPT Realtime 2.1 |
| Google | Gemini 4 Live, which is a live conversation | Gemini 4 Live or 3.8 Live. Turn it off to use Gemini 4 Neon |
| OpenRouter | GPT-6.1 Terra | Gemini 3.8 Live |
| Vercel AI Gateway | GPT-6.1 Terra | – |
| DeepSeek | DeepSeek Flash | – |
| TrustedRouter | Claude Haiku 5.5 | – |

**Two ways to talk to an AI.** Normally, your AI gets text and a picture of your screen only when you ask for something. In a **live conversation** it hears you directly and follows along until you stop. That feels quicker and costs more, and your voice goes to that company.

**What the private AI does with a request.** It first decides from your words alone whether you want an answer or want something done. Then it either explains what it sees, or acts step by step. It’s a small model. It finds single buttons well and often loses its way in longer tasks. [The results](docs/desktop-benchmarks.md#the-private-ai-on-this-computer) show how often.

**Follow-up questions.** With an API key, ChatGPT or your own server, TB remembers the conversation: the last ten questions and answers, or four with the AI on your computer. It stays after a pause, **Stop** or an error, for up to 30 minutes. A request that ended early counts too, so “No, make it green” or “go on with that” still makes sense. It’s kept in memory only, and another AI, model or server never gets it. Say or type “forget everything” to erase it. A live voice conversation remembers only while it’s connected. If you ask in English about something it just said, it can answer from memory without another picture of your screen.

**From before 0.9.** If someone connected Ollama, MonstarX Studio or MiniCPM Live in 0.8, it keeps working. New connections to Ollama and Studio go through **Connect your own server**. MiniCPM Live can’t be chosen any more.

### Rules

| Rule | What must stay true |
| --- | --- |
| **AI-1**  | The AI you have stays connected until the new one works. **Back** in a way in opened from **Switch AI** shows the others, and **Back** again returns to Settings. A key you pasted once stays until you remove it. **Switch AI** starts with every service whose key is saved or set in a variable such as `OPENROUTER_API_KEY`, and the server you used before, so you can go back without pasting anything. It checks a key only when you choose that row, and doesn’t start a live conversation you haven’t used with it. **Use an API key** also offers the saved key. **Remove … key** on the same page deletes a key you no longer want, unless your voice uses it too. A key you enter yourself is used even if a variable such as `DEEPSEEK_API_KEY` is set on your computer. A key you saved before that still gives way to the variable. |
| **AI-2** | A key is checked before it’s saved, with one small request that carries no voice, screen or request of yours. Only the latest choice can replace the current connection, after a successful response (HTTP 2xx). A late check can’t undo a newer choice or changes you made in Settings. |
| **AI-3** | A key is only ever sent to the company it belongs to. A server’s key belongs to one address and isn’t sent to another. |
| **AI-4** | Keys are encrypted by your system. If it can’t do that, TB doesn’t save the key. |
| **AI-5** | TB never switches to another AI by itself. Signing in and picking a ChatGPT model during setup leave the previous connection active until the person presses **Use ChatGPT**. A failed ChatGPT request never turns into API charges. |
| **AI-6** | Switching AI turns off **Share button names**, changes **Never** ask back to **Only when it matters**, and doesn’t carry over permission to listen when the bar opens. |
| **AI-7** | A broken entry in ChatGPT’s list doesn’t hide the other models. On your own server, neither does one that refuses your key, unless all the models TB tests refuse it. When you change ChatGPT models in Settings, TB checks that your account offers the new model for pictures. If the check fails, you keep the current model. For loopback, private IP and `.local` addresses, browsing the list makes no model requests. **Continue** in setup and a new selection in **More models** check just the chosen model. For other addresses, TB checks up to four models while fetching the list. Checks use a tiny test picture, never your screen. Setup disables listed models that fail the picture test. If the server answers the test by saying that it’s busy or the account is out of credit, setup keeps the model available and tests it again before it replaces your connection. If the server doesn’t support listing models, you can enter a name. That model must return a usable answer. If it answers but vision is uncertain, TB warns you before you choose it. A refused key or network failure still needs to be resolved first. |
| **AI-8** | HTTP works only for loopback addresses, private network IP addresses and device names such as `studio.local`. TB warns before using unencrypted HTTP on the network. Other hostnames require HTTPS even if they resolve to private addresses. |
| **AI-9** | You can continue setup or press **Cancel** while the local model downloads or is checked. **Resume** keeps the bytes already downloaded. If the connection drops, the download carries on by itself where it was. It stops and says so when nothing more arrives after four more tries within a minute or so, or right away if nothing arrived at all. If a download exceeds the expected size, TB discards the partial file and starts from the beginning next time. Only completed files reduce the space required. TB checks each file against a built-in fingerprint before use and deletes a file that doesn’t match. If you press **Stop** while the model starts, TB discards the pending request. |
| **AI-10** | ChatGPT signs in through OpenAI’s own program, Codex. TB starts it read-only, so it can’t change files. If you use Codex yourself, TB shares its sign-in and nothing else that can act: your own servers, plugins, skills and hooks stay off here, so the AI only has TB’s desktop tool. The speed is the one you choose in TB, even if Codex is set to Fast. If Codex can’t say which servers you have, TB doesn’t connect. On a Mac, an npm installation of Codex can use Node from Homebrew when TB starts from Finder. If Node is missing, TB looks for another installation or offers setup. A Codex that doesn’t start or is older than 0.177 can’t use every model that TB suggests, so choosing ChatGPT in setup adds TB’s own copy and leaves yours as it is. If that download fails, an old Codex that starts stays in use. A connection that works isn’t changed. If ChatGPT refuses the model or your Codex doesn’t know it, TB says that ChatGPT needs a newer connector and offers to add it. It never picks another model by itself. Replies and desktop requests must belong to the active turn, even when they arrive together with its start confirmation. |
| **AI-11** | Downloads and cloud connections work behind an antivirus program or a company network that checks secure connections. TB trusts the certificates your system trusts as well as its own list. Every other certificate is refused. For an AI, its model and the ChatGPT connector, the message names the certificate instead of the internet or the server. |
| **AI-12** | A slow or busy internet connection can still download the private model and reach the online services. TB gives each address of a server up to a second to answer before it tries the next one. |
| **AI-13** | If the private AI needs more than 30 seconds for a picture of your screen, it gets smaller ones until you restart TB. That takes less than half the time, but small print is harder for it to read. |
| **AI-14** | Downloads and online services use the proxy that’s set on your computer, as your browser does. That includes programs such as V2Ray in “system proxy” mode. TB notices when you turn them on or off. A server on this computer is always reached directly, and so is one on your network without a secure connection. |
| **AI-15** | Claude, Gemini and Puku plans work through the maker’s own program, Claude Code, the Antigravity CLI or the Puku CLI, which you install and sign in to yourself. On Windows, a button in setup opens a terminal with the maker’s install or sign-in command. You answer everything there, and TB only checks afterwards if it worked. TB never signs you in there or reads that sign-in. The program can only answer or propose steps, which TB checks like any other AI’s. If it tries to use a tool of its own, TB ends it and nothing from that reply runs. |
| **AI-16** | **Your AI** shows the models your account or key has. A short list is shown whole, and a long one is behind **More models**. If the model can think for a shorter or longer time, you also choose its **Effort**, with only the levels that model has. The models come first and the effort below, for every AI. Antigravity lists a model once for each effort, and TB shows it as one. A Puku key has no such choice, because TB keeps its thinking off for quicker clicks. Until you choose, TB asks for a quick answer where it knows that this works, and otherwise leaves it to the service. An effort stays with its model: another model keeps it only if it has the same level. Live conversations and models on this computer have no such choice. Looking at your own server’s models here reads only its list and sends it no picture. |
| **AI-17** | A Puku key goes under **Use an API key**, not under your own server, because Puku takes requests in another form. If TB doesn’t recognize a key, it asks whether it’s from Puku. Someone who enters a Puku address as their own server is told where to go, and nothing is sent. |

### Screens

<table>
<tr>
<td align="center" width="33%"><img src="design/screens/ai.jpg" width="280" alt="Six ways"><br>Six ways<br><code>ai</code></td>
<td align="center" width="33%"><img src="design/screens/chatgpt.jpg" width="280" alt="ChatGPT: sign in"><br>ChatGPT: sign in<br><code>chatgpt</code></td>
<td align="center" width="33%"><img src="design/screens/chatgpt-done.jpg" width="280" alt="ChatGPT: ready"><br>ChatGPT: ready<br><code>chatgpt-done</code></td>
</tr>
<tr>
<td align="center" width="33%"><img src="design/screens/claude.jpg" width="280" alt="Claude: ready"><br>Claude: ready<br><code>claude</code></td>
<td align="center" width="33%"><img src="design/screens/antigravity-missing.jpg" width="280" alt="Gemini: not signed in"><br>Gemini: not signed in<br><code>antigravity-missing</code></td>
<td align="center" width="33%"><img src="design/screens/local.jpg" width="280" alt="On this computer"><br>On this computer<br><code>local</code></td>
</tr>
<tr>
<td align="center" width="33%"><img src="design/screens/local-getting.jpg" width="280" alt="On this computer: downloading"><br>On this computer: downloading<br><code>local-getting</code></td>
<td align="center" width="33%"><img src="design/screens/local-stopped.jpg" width="280" alt="On this computer: download stopped"><br>On this computer: download stopped<br><code>local-stopped</code></td>
<td align="center" width="33%"><img src="design/screens/local-space.jpg" width="280" alt="On this computer: not enough space"><br>On this computer: not enough space<br><code>local-space</code></td>
</tr>
<tr>
<td align="center" width="33%"><img src="design/screens/key.jpg" width="280" alt="API key: empty"><br>API key: empty<br><code>key</code></td>
<td align="center" width="33%"><img src="design/screens/key-google.jpg" width="280" alt="API key: Google"><br>API key: Google<br><code>key-google</code></td>
<td align="center" width="33%"><img src="design/screens/key-openrouter.jpg" width="280" alt="API key: OpenRouter"><br>API key: OpenRouter<br><code>key-openrouter</code></td>
</tr>
<tr>
<td align="center" width="33%"><img src="design/screens/key-which.jpg" width="280" alt="API key: which service?"><br>API key: which service?<br><code>key-which</code></td>
<td align="center" width="33%"><img src="design/screens/key-unknown.jpg" width="280" alt="API key: not recognized"><br>API key: not recognized<br><code>key-unknown</code></td>
<td align="center" width="33%"><img src="design/screens/server.jpg" width="280" alt="Your own server"><br>Your own server<br><code>server</code></td>
</tr>
<tr>
<td align="center" width="33%"><img src="design/screens/server-done.jpg" width="280" alt="Your own server: connected"><br>Your own server: connected<br><code>server-done</code></td>
<td align="center" width="33%"><img src="design/screens/server-name.jpg" width="280" alt="Your own server: type the model"><br>Your own server: type the model<br><code>server-name</code></td>
<td align="center" width="33%"><img src="design/screens/server-none.jpg" width="280" alt="Your own server: no answer"><br>Your own server: no answer<br><code>server-none</code></td>
</tr>
<tr>
<td align="center" width="33%"><img src="design/screens/win-ai.jpg" width="280" alt="Choose your AI"><br>Choose your AI<br><code>win-ai</code></td>
</tr>
</table>

**Code and tests.** [ai.js](app/ai.js) lists the services and first models. [providers.js](app/providers.js) keeps the settings and keys, and [connections.js](app/connections.js) checks a key or server before it’s saved. [connector.js](app/connector.js) gets the ChatGPT program, and [on-device.js](app/on-device.js) runs the private model. Both use [download.js](app/download.js). [certificates.js](app/certificates.js) adds the certificates your system trusts, and [proxy.js](app/proxy.js) follows its proxy setting. [conversation.js](app/conversation.js) spots follow-up questions. Each service has [its own client](#the-files). Tests: [connections](test/connections.test.js), [certificates](test/certificates.test.js), [proxy](test/proxy.test.js), [provider environment](test/provider-environment.test.js), [custom gateway](test/custom-gateway.test.js), [subscription](test/subscription.test.js), [Gemini](test/gemini.test.js), [local vision](test/local-vision.test.js), [conversation](test/conversation.test.js).

More: [what each one costs](docs/costs.md) · [running it all locally](docs/local.md) · [how fast they are](docs/latency.md)

## Permissions

TB can only see and click if your computer allows it. Each system does this differently.

| | What it asks for | How |
| --- | --- | --- |
| Mac | Microphone, seeing the screen, and clicking and typing | The system asks for the microphone. For the other two, you drag TB into a list in System Settings |
| Windows | Nothing up front | The microphone has a switch in Windows Settings |
| Linux, GNOME with Wayland | Sharing the screen and remote control | One system dialog covers both |
| Linux, X11 and Hyprland | Nothing, but it needs [a few desktop tools](docs/linux.md) | You install them |

### Rules

| Rule | What must stay true |
| --- | --- |
| **PERM-1** | TB never draws a fake system dialog in the app. |
| **PERM-2** | A permission that’s off never blocks setup. TB says what won’t work and offers to fix it later. |
| **PERM-3** | It notices by itself when you’ve turned something on. You don’t have to come back and press a button. |
| **PERM-4** | Dragging always has another way: the **+** button in the same list. |
| **PERM-5** | On a Mac, TB can remove its own old entry from the list if that entry is broken. Only after you press the button, and it can never give itself access. |
| **PERM-6** | **Settings → Access → Check my computer** reports capture, display size and scale, keyboard focus, pointer position and voice separately. With several screens and none chosen, it checks the one with your pointer. Each check stays local. It discards the test picture, sends no input, and never records a microphone sample. An unavailable or skipped test must say so. If Windows can’t read the selected screen, suggest checking screen capture in Windows Settings. If a Linux capture check runs but fails, report the failure without assuming a permission is off. Never switch capture methods. |
| **PERM-7** | On GNOME either access row tests both permissions. After a successful test, setup shows both as on for this visit and lets you continue. If GNOME gives only part of the access, TB drops that saved choice and waits for you to try again. Cancelling the dialog keeps the option to continue later. On Hyprland and X11, **Check screen** takes one local picture, discards it and shows **On** for this visit only if the check succeeded. |

### Screens

<table>
<tr>
<td align="center" width="33%"><img src="design/screens/access.jpg" width="280" alt="Two permissions"><br>Two permissions<br><code>access</code></td>
<td align="center" width="33%"><img src="design/screens/access-drag.jpg" width="280" alt="Drag TB into the list"><br>Drag TB into the list<br><code>access-drag</code></td>
<td align="center" width="33%"><img src="design/screens/access-done.jpg" width="280" alt="Both on"><br>Both on<br><code>access-done</code></td>
</tr>
<tr>
<td align="center" width="33%"><img src="design/screens/linux-share.jpg" width="280" alt="Linux: share your screen"><br>Linux: share your screen<br><code>linux-share</code></td>
<td align="center" width="33%"><img src="design/screens/off-mic.jpg" width="280" alt="Pressed Don’t Allow"><br>Pressed Don’t Allow<br><code>off-mic</code></td>
<td align="center" width="33%"><img src="design/screens/off-mic-settings.jpg" width="280" alt="Microphone switch"><br>Microphone switch<br><code>off-mic-settings</code></td>
</tr>
<tr>
<td align="center" width="33%"><img src="design/screens/off-access.jpg" width="280" alt="Skipped a permission"><br>Skipped a permission<br><code>off-access</code></td>
<td align="center" width="33%"><img src="design/screens/off-task.jpg" width="280" alt="A task needs a permission"><br>A task needs a permission<br><code>off-task</code></td>
<td align="center" width="33%"><img src="design/screens/off-ready.jpg" width="280" alt="Finished with something off"><br>Finished with something off<br><code>off-ready</code></td>
</tr>
<tr>
<td align="center" width="33%"><img src="design/screens/settings-access.jpg" width="280" alt="Access"><br>Access<br><code>settings-access</code></td>
<td align="center" width="33%"><img src="design/screens/settings-checks.jpg" width="280" alt="Computer check"><br>Computer check<br><code>settings-checks</code></td>
<td align="center" width="33%"><img src="design/screens/settings-checks-off.jpg" width="280" alt="A check needs attention"><br>A check needs attention<br><code>settings-checks-off</code></td>
</tr>
</table>

**Code and tests.** [Computer check](app/diagnostics.js) has [independent probe tests](test/diagnostics.test.js). [permissions.js](app/permissions.js) reads and asks for each permission, and [helper.js](app/helper.js) is the tile you drag. Tests: [onboarding](test/onboarding.test.js), [GNOME](test/gnome.test.js).

## The bar

The bar is TB, most of the time. It’s a small strip near the top of the screen, 240 by 42, in the color of the night sky. It gets bigger only when it has something to show, and it shrinks back.

Press <kbd>Ctrl</kbd> + <kbd>Space</kbd> (<kbd>⌃</kbd> <kbd>Space</kbd> on a Mac) and it opens and starts listening. Talk, or just type and it stops listening. Drag the TB icon to move the bar, including on GNOME with Wayland.

| The bar is | When | Until |
| --- | --- | --- |
| Idle | It’s open with nothing to do | You speak, type or hide it |
| Listening | It opens, or you press the microphone | You stop talking or start typing |
| Working | It’s doing what you asked | It’s done, has a question or is stopped |
| Asking | The next step could cost you something | You answer, or 24 seconds pass |
| Paused | You typed, or opened the bar, while it worked | **Carry on** or Stop. To ask for something else, type it or open the bar again |
| Recording | You asked it to record the screen on Mac or Linux | Time’s up or Stop |
| Done | It worked and there’s nothing to add | 2 seconds later |
| Reply | There’s an answer to read | You ask something else or choose **Close** to clear the finished reply and hide the bar |

### Rules

| Rule | What must stay true |
| --- | --- |
| **BAR-1** | Pointing at the idle bar reveals Settings without moving the microphone. Typing widens it. **Stop** is in the same place whenever TB is listening, working, recording or waiting. |
| **BAR-2** | The bar says what it’s doing, but never shows the words it’s typing. Numbered steps in a reply keep their numbers. |
| **BAR-3** | It gives the keyboard back to the window you came from before it acts there. Opening it from its icon in the Windows taskbar, or while Start is open, gives it to the window you used before that, and the bar opens on that window’s screen. An AI’s text never goes to the taskbar, because that opens Windows Search. A Mac brings TB forward when you click the bar or start TB, so TB brings your app forward again, also when you hide the bar after a click. On Windows, the bar can take a moment to notice it lost focus. TB waits briefly for the bar and Windows to agree. If you return to the bar or another window gets the keyboard, it pauses. |
| **BAR-4** | It stays visible while your words become text. It hides for a screen capture or a click below it, then comes back, even if you interrupt with a new request. The bar returns without taking the keyboard while a local vision model studies a picture. For other foreground pictures and close-ups it comes back if the model is still thinking after 600 ms. It hides again before another picture or an action. A click back in the bar pauses the task. TB still checks the target against the original picture. If you hid the bar, it stays hidden. |
| **BAR-9** | When speech is turned into text on your computer, your words show in the bar while you talk, on as many lines as they need, and until TB has worked on them. That way you can see what it heard. A slower computer starts with them after two seconds, so a short command never waits. What you see can still change until you pause. |
| **BAR-5** | The bar can’t approve anything. Questions have their own window. |
| **BAR-6** | If something goes wrong, your request is kept, so you don’t have to say it again. |
| **BAR-7** | Everything in it works with the keyboard and has a name for screen readers. They get a reply without its formatting marks. Holding Enter to send a typed request submits it once. Only a fresh press can start or stop listening. |
| **BAR-8** | The bar, the pointer and questions stay above other windows, also above a full-screen one and the taskbar. |

### Screens

<table>
<tr>
<td align="center" width="33%"><img src="design/screens/bar.jpg" width="280" alt="Idle"><br>Idle<br><code>bar</code></td>
<td align="center" width="33%"><img src="design/screens/bar-typing.jpg" width="280" alt="Typing"><br>Typing<br><code>bar-typing</code></td>
<td align="center" width="33%"><img src="design/screens/bar-listening.jpg" width="280" alt="Listening"><br>Listening<br><code>bar-listening</code></td>
</tr>
<tr>
<td align="center" width="33%"><img src="design/screens/bar-working.jpg" width="280" alt="Working"><br>Working<br><code>bar-working</code></td>
<td align="center" width="33%"><img src="design/screens/bar-done.jpg" width="280" alt="Done"><br>Done<br><code>bar-done</code></td>
<td align="center" width="33%"><img src="design/screens/bar-reply.jpg" width="280" alt="Reply"><br>Reply<br><code>bar-reply</code></td>
</tr>
<tr>
<td align="center" width="33%"><img src="design/screens/bar-long.jpg" width="280" alt="Long reply"><br>Long reply<br><code>bar-long</code></td>
<td align="center" width="33%"><img src="design/screens/bar-paused.jpg" width="280" alt="Paused"><br>Paused<br><code>bar-paused</code></td>
<td align="center" width="33%"><img src="design/screens/bar-missed.jpg" width="280" alt="Didn’t catch that"><br>Didn’t catch that<br><code>bar-missed</code></td>
</tr>
</table>

**Code and tests.** [bar.js](app/bar.js) and [bar.css](app/bar.css) draw it, with parts from [ui.js](app/ui.js) and [ui.css](app/ui.css). [bar-bounds.js](app/bar-bounds.js) keeps it on the screen, [visibility.js](app/visibility.js) hides and returns it, and [wave.js](app/wave.js) draws your voice as mountains. Tests: [bar bounds](test/bar-bounds.test.js), [bar preview](test/bar-preview.test.js), [window lifecycle](test/window-lifecycle.test.js).

## Voice

On a Mac and on Windows, voice works as soon as you install TB. A speech program called Whisper is inside the app and turns what you say into text on your computer. It’s free and works offline, and your AI only gets the text.

On Linux, setup checks for Whisper on this computer. It checks again when you return from [the guide](docs/local.md#add-voice-with-whisper). If Whisper is ready, **Turn on microphone** starts a local trial and chooses local transcription for ChatGPT. The check alone never starts listening. **Type for now** leaves voice off until you turn it on in Settings.

| Who hears you | When |
| --- | --- |
| Only your computer | The normal way on a Mac and on Windows, with ChatGPT, any key or your own server |
| The AI | In a live conversation. Also with ChatGPT when **Turn speech into text on this computer** is off, or with OpenRouter on Linux when the model understands speech |

**Why it feels quick.** TB starts turning your words into text during the short pause at the end of your sentence. If you keep talking, it throws that away and waits. A built-in command such as “Scroll down” can run in [about a quarter of a second](docs/fast-voice.md).

**When it thinks you’re done.** A whole local shortcut such as “Scroll down” can run after 0.26 seconds of quiet. For longer requests TB gives you 2 seconds to find the next word, or what you chose in **Settings → Voice → When you pause**. If the AI gets a voice clip directly, TB waits 1.2 seconds, or 0.9 seconds with ChatGPT’s **Fast** mode.

**Changing your mind while it works.** TB closes the microphone when it has your request. Press the microphone again to pause the work and say something else. Hold the microphone button to choose when your request ends, then release it when you finish. You can still press **Stop** or Esc at any point. Other conversation in the room leaves the task alone once the microphone has closed.

**In a noisy room.** A fan or a hissing headset never goes quiet. After three seconds TB knows how loud the room is, from the quietest moments in that time, and waits for quiet compared with that. It keeps only loudness levels, in memory. Other people’s voices still count as speech.

**Hammering and drilling.** On Windows x64, a small speech detector, [Silero VAD](https://github.com/snakers4/silero-vad), also has to hear a voice. Noise without one doesn’t start a request, stop the work under way or keep a request open. The detector comes with TB, runs on your computer in a process of its own and keeps nothing. If it can’t start or stops answering, TB goes by loudness alone. It can’t tell your voice from someone else’s, and a steady noise as loud as your voice can still hide what you say. Then type, or press Esc to stop.

When detecting the start of a local request, TB limits how much a short noise like a key tap counts. The audio itself stays the same. If the bundled Whisper takes 300 ms or more to warm up or transcribe a clip, TB skips word previews. A preview still running when you pause gives way to your final words. On a slow warm-up, slow reading or timeout, the bundled recognizer processes less padding on the next short command. It still receives the whole clip. Both end once TB estimates that a clip with all the padding takes less than 300 ms. TB never resends a timed-out clip.

**On a busy computer.** The bundled Whisper uses up to four processor threads and leaves one free, because its threads wait for each other and a single busy processor would hold up all of them. On Windows it also goes before programs that keep the processor busy. It works only while it turns a clip into text.

**English only.** Speech is always read as English. TB never guesses the language, because the small speech model easily takes a short request for the wrong one. Words that are common on a computer, such as “tab” and “browser”, help it along. [The results](docs/fast-voice.md#how-well-it-hears) are in the voice guide.

**Stopping by voice.** When Whisper turns your speech into text locally, say “Stop” or “Stop listening” on its own. TB waits for the end of the sentence so you can still say “Stop the video”. During a spoken approval, “Stop” declines that action. Press **Stop** to end the session immediately, including when the AI hears you directly or speech recognition misses a word.

### Rules

| Rule | What must stay true |
| --- | --- |
| **VOICE-1** | **Settings → Voice** always says who hears you. If it isn’t only your computer, TB names the company. |
| **VOICE-2** | If speech is turned into text here and that fails, voice stops. Your sound is never sent to an AI instead. An expired local transcript or model reply can’t start an action, even if it arrives after the deadline. |
| **VOICE-3** | Opening the bar starts listening. Hiding it, opening Settings or opening setup stops listening and sharing the screen. You can turn the first part off. |
| **VOICE-4** | When an AI hears you directly, opening the bar doesn’t start listening, unless you turned that on yourself. |
| **VOICE-5** | Opening at login never turns on the microphone. |
| **VOICE-6** | TB never saves your voice. |
| **VOICE-7** | If it didn’t catch what you said, it lets you try again. It doesn’t guess. A short noise without words isn’t a request, so nothing is said about it. An AI gets the words as they were recognized, and is told that one of them can be misheard. |
| **VOICE-8** | If the microphone delivers nothing for 5 seconds, for example because it was unplugged, listening ends. A quiet room is fine. |
| **VOICE-9** | Voice is never the only way. Anything you can say, you can type. |
| **VOICE-10** | Opening the microphone lets TB hear one command. Stop stays in reach while you speak or pause. You can hold the microphone button to choose when to submit a clip. Live providers can receive audio while the microphone is open and may identify the end of speech earlier. |
| **VOICE-11** | Finishing the voice input releases the microphone and keeps the screen available for the task. A new voice request needs a new microphone opening. Late microphone blocks belong only to the opening that recorded them. Stop releases both the screen and the microphone. |
| **VOICE-12** | A final, standalone local voice command to stop ends the current session without a new picture, model request or desktop action. A partial transcript, typed message or late result from an older turn cannot trigger it. While TB keeps scrolling, “stop” ends only the scrolling. |
| **VOICE-13** | Speech outside the open microphone turn cannot interrupt the work, open a new request or answer a review. Opening the microphone while working pauses the earlier request. A pending review still needs its own answer. **Stop** and Esc work throughout. |
| **VOICE-14** | Speech that’s turned into text on your computer is always read as English, in one pass. The AI always answers in English, whatever is on the screen. |
| **VOICE-15** | One spoken request can last up to 2 minutes. If you’re still talking then, TB sends what it has. The rest isn’t used until you pause, so it can’t cancel your request. **Stop** and Esc always work. |
| **VOICE-16** | On Windows x64, **Settings → Voice → Voice model** offers Parakeet by NVIDIA, the model that FreeVoice uses, next to the included Whisper. If FreeVoice is installed, TB reads its copy and never changes or deletes it. Otherwise people can download it once, 0.7 GB. **Delete Parakeet** says how much space that frees and asks again. It runs in a process of its own without a network connection, and leaves the memory after ten minutes without speech. If it can’t start, Whisper takes over. |
| **VOICE-17** | In the installed Windows x64 app, Whisper’s model can be deleted too, 60 MB, while another voice model is ready, and downloaded again. The last model can’t be deleted. After an update, TB deletes Whisper again if you had deleted it, unless it’s the only model left. If no model is left, for example because FreeVoice was uninstalled, TB says where to get one. You can still type. |
| **VOICE-18** | Whisper Small is the third choice there: a 190 MB download that can be deleted again. On 108 recordings of one person, it got 9.1% of the words wrong, Parakeet 8.5% and the included Whisper 14.9%. It needs about 2.5 times as long as Parakeet. Whoever downloads a model uses it from then on. If the chosen model can’t start, Whisper takes over, or another one that’s here. |
| **VOICE-19** | On Windows x64, people can also choose a voice model online: Groq (Whisper Large v3 Turbo) or OpenAI (GPT-Transcribe), each with their own key. TB checks a new key without sending any sound and stores it encrypted. The page then says that what you say goes to that service. Only finished clips go there. Words that show while you’re still talking, answers to TB’s questions and practice in setup are always read on this computer. If the service can’t answer, the model you used before reads the same clip, and TB tries the service again after a minute. |
| **VOICE-20** | **Settings → Voice → When you pause** sets how much quiet ends a request: 1.2 seconds, 2 seconds or 3.5 seconds. **Normal** is 2. Words that sound unfinished, such as “open Chrome and”, get 1.5 seconds more. Hold the microphone button to take longer pauses, within the request limit. “Stop” and whole local commands use the shorter pause in tap-to-listen mode. |
| **VOICE-21** | With Whisper Small, a quicker voice model on the computer shows the words while you talk, if there is one. Whisper Small reads the finished request. |
| **VOICE-22** | On Windows x64, a loud sound only counts if the speech detector hears a voice in it. This applies to every voice model that TB sends finished requests to, also online, so noise isn’t sent there. TB waits up to 4 seconds for the detector before it listens. A lone “uh”, “ah” or “um” isn’t a request on any system. |
| **VOICE-23** | **Settings → Voice → Listen for “Hey TB”** is off by default. When on, opening the bar uses local speech recognition (including TinyASR on its own when Whisper is absent) to check for “Hey TB” instead of listening for an unrestricted command. Legitimate leading variants such as “HeyTB” and “Hey, T.B.” count, and “Hey TB, Hey TB” re-arms the eight-second window. Quoted or incidental mentions do nothing. You can say the request with the phrase or give one request within eight seconds. Other conversation leaves the active task alone. A pending review cannot be answered through this listener. **Stop**, hiding the bar, and opening Settings end wake listening in one-command mode. The microphone button still gives you a manual command. |
| **VOICE-24** | **Settings → Voice → Listening mode** adds **Keep listening until I stop** alongside **One command** (the default). The bar shows one voice control: a microphone when capture is off, which changes to a square labelled **Stop listening** once capture is active and stays visible while TB listens, works, shows Done or a reply, or waits for another command. Clicking the square or saying an addressed “Stop listening” closes capture while any running task keeps going; the task-cancel button remains accessible and distinct, cancelling only the task. One 16 kHz capture stream stays open until the user stops listening, hides TB, quits, or loses the device or permission; finishing a task, switching apps, typing, or a recoverable failure neither tears down nor re-arms capture. “Hey TB” (with TinyASR variants) stays available as an optional explicit address. With **Accept follow-ups without “Hey TB”** on, TB uses local multi-signal evidence about the utterance and recent exchange to accept clearly directed corrections, follow-ups, and concrete standalone desktop commands during a clean established conversation, while dropping side conversation, room noise, bare verbs, and incidental “stop”. When local evidence is ambiguous (for example after recent room chatter or while another task is running), TB leaves the active task alone and asks for hands-free voice confirmation instead of acting silently; identical speech in identical context cannot always be distinguished locally. Late audio and transcripts never affect a newer session. |

### Screens

<table>
<tr>
<td align="center" width="33%"><img src="design/screens/settings-voice.jpg" width="280" alt="Voice"><br>Voice<br><code>settings-voice</code></td>
<td align="center" width="33%"><img src="design/screens/settings-voice-chatgpt.jpg" width="280" alt="Voice heard by ChatGPT"><br>Voice heard by ChatGPT<br><code>settings-voice-chatgpt</code></td>
<td align="center" width="33%"><img src="design/screens/settings-voice-google.jpg" width="280" alt="Voice with a live conversation"><br>Voice with a live conversation<br><code>settings-voice-google</code></td>
</tr>
<tr>
<td align="center" width="33%"><img src="design/screens/off-mic-later.jpg" width="280" alt="Microphone turned off later"><br>Microphone turned off later<br><code>off-mic-later</code></td>
</tr>
</table>

**Code and tests.** [audio.js](app/audio.js) reads the microphone, [speech.js](app/speech.js) notices where a sentence starts and ends, and [whisper.js](app/whisper.js) runs the speech program. [local-services.js](app/local-services.js) talks to it. Tests: [whisper](test/whisper.test.js), [early transcription](test/early-transcription.test.js), [local services](test/local-services.test.js). [check-voice.js](scripts/check-voice.js) measures how well it hears spoken requests in a quiet and a noisy room.

## Built-in commands

TB understands many short requests by itself. They run at once, don’t need an AI and don’t send a picture of your screen. They work even if you haven’t chosen an AI.

| For | Try |
| --- | --- |
| Apps and folders | `open calculator`, `open browser`, `open downloads` |
| Moving around | `scroll down`, `a little more`, `scroll to the top`, `switch apps` |
| Browsers | `new tab`, `next tab`, `find on page`, `zoom in`, `go back` |
| Text | `select all`, `copy selection`, `bold the selection`, `type Hello` |
| Clicking | `click`, `double click`, `right click`, where your mouse is |
| The screen | `screenshot`, `start screen recording`, `label Look here` |
| Finding things | `point to the Search button`, `show numbers` |
| Unfinished tasks | `show tasks`, `what tasks are waiting`, `resume invoices`, `queue email Sam after reports`, `rename the invoices task to June billing` |
| Workflows | `learn workflow …`, `review workflow`, `save workflow …`, `run workflow …` |
| [Separate browser window](#separate-browser-window) | `open browser https://example.org/`, `browser click Find`, `browser type Search = ferry tickets`, `close browser` |

[All the commands and exactly what they do](docs/commands.md)

### Rules

| Rule | What must stay true |
| --- | --- |
| **CMD-1** | The whole sentence has to match. “Scroll down and then send it” isn’t a built-in command, so it goes to your AI in one piece. When Gemini Live has heard exactly “open a new tab” before the first action, it can send only the open-tab shortcut, once. The transcript alone sends no keys and the usual reviews still apply. |
| **CMD-2** | “Hey TB”, “can you” and “please” are fine, but not needed. The greeting can end with a comma, a period or an exclamation mark. “Hey TB” doesn’t turn on the microphone. |
| **CMD-3** | Built-in commands that you say or type run without a question, because you asked for exactly that. |
| **CMD-4** | What comes after `type` is typed as it is, even if it looks like a command. |
| **CMD-5** | “A little more” only works within 15 seconds of scrolling, and it scrolls the same way. |
| **CMD-6** | `open` starts apps on a fixed list. On Windows, it also takes any app in the Start menu by its name, such as `open telegram` or `go to the Claude app`, and one that's open already. If that app has a window, TB brings it to the front instead of starting another. The AI then looks before it types there. Terminals, the registry editor, management consoles, uninstallers, scripts and web links in the Start menu are left out. TB never takes a path, never guesses between two apps, and keeps the list on the computer. Elsewhere, the AI can use a clearly identified icon on the screen for an unlisted app, or explain the limit. On Windows, `open chrome` checks Chrome’s standard system folders first, then the current user’s installation. On Linux it starts Google Chrome, or Chromium if Chrome isn’t installed. The calculator, calendar, text editor and camera there are those of the desktop in use, or another one from the list if that isn’t installed. `open settings` only opens those of the desktop in use. Apps from Flatpak count too. A local launch says **Done** only if TB can identify the requested app in front. Otherwise it asks **Did that work?** without taking a picture or trying again. |
| **CMD-7** | “Press Command A”, “Press Command+A” and “Press Command-A” mean the same local shortcut. A shortcut must end with exactly one key, which can have a name like “Page Down”. “Press Next” means a button on the screen, so it goes to your AI. As a step in a saved workflow, `press next` is still Page Down. |
| **CMD-8** | Sentence endings such as 。, ！ and ？ work on complete commands. A period that names a key, as in `press primary+.`, stays part of the shortcut. Only complete commands match. |
| **CMD-9** | On Windows, “Open the Start menu” and “Show the taskbar” work without an AI, also if the taskbar hides itself. If an app has several windows, say which one: “Go to the second window of ChatGPT”, “Switch to the other Chrome window”. Windows are counted in the order they were opened while TB is running. For those that were open before, TB can only guess the order. You can also ask for one by words in its title. TB reads titles only then, on your computer, and never sends them. If that window isn’t there, TB says so and opens nothing. |
| **CMD-10** | On Windows, “Show me all the ChatGPT windows” and “Go to the taskbar and press the ChatGPT icon, but don’t go to any window” show small pictures of that app’s windows above the taskbar. None of them opens. “Show me all the windows” opens Task View with every open window, and “…and then move one by one” goes through them, about one per second. There, “next window” and “previous window” move on, and “press Enter” opens the chosen one. Elsewhere, they go to the next or previous window. All of this works without an AI. |
| **CMD-11** | “Keep scrolling up”, “continue scroll up” or “scroll down slowly” goes on until you say **stop**, ask for something else, click or press a key, or until the page ends, at most 5 minutes. A sound holds it back until it’s clear what it was. “Keep going”, “faster”, “slower” and “the other way” work for 15 seconds after a scroll. On Windows and on a Mac that lets TB see the screen, TB notices the end by comparing small pictures of the area around the pointer. They’re never saved or sent. |
| **CMD-12** | The AI can scroll to the end of a page in one step, for up to 30 seconds. TB gives your mouse back after each part of it. It notices the end the same way as when it keeps scrolling. |
| **CMD-13** | On Windows, opening Chrome, Edge, Word, Excel, VS Code or “browser” goes to the window that’s open, the one used last. It only starts the app if there’s none, so no extra tab or window appears. |
| **CMD-14** | On Windows, “go to the second Grok tab in Brave” works without an AI in Brave, Chrome, Edge, Firefox, Opera and Vivaldi. TB reads the names of the open tabs from Windows, counts from the left and selects the tab itself, without the mouse. Nothing is clicked if no tab fits. An AI uses the same way instead of clicking on small tab icons. If it asks for a tab that isn’t there, or for a list, it gets the titles of up to 60 open tabs. |
| **CMD-15** | “Show tasks”, “show my tasks” and “what tasks are waiting” list what isn’t finished: the current task, then paused ones, the latest first, then the queued ones, in the order they run. Each has a short title taken from the request, or the one you gave it (CMD-17), its status, how many steps changed something on the screen, and what happens next. A sensitive action without a confirmed result is marked as needing a check, and a visible change is never called confirmed. The list shows how many of the 20 places for paused and for queued tasks are taken, and numbers tasks with the same title. It only reads: it asks no AI, takes no picture, sends no input, and doesn’t pause, reorder, resume, drop or save anything. Work under way goes on, and **Stop** stays in reach. Opening the microphone still pauses work, as for any spoken request. While **Carry on** or **Dismiss** waits after a restart, it lists the saved tasks and leaves the question and the saved record as they are. The whole sentence has to match, so “show tasks in Jira” goes to your AI. An AI that hears you directly gets these words like any others. |
| **CMD-16** | “Resume invoices”, “carry on with the invoices task” and “go back to invoices” pick the paused task that has all those words. That can be the current one, if TB paused it, but “go back to …” only picks the current one when the sentence ends in “task”. “Queue email Sam after reports” and “after the reports task, email Sam” add a request that starts once that task is finished or dropped. The whole sentence has to match. “Queue email Sam after this” waits for the current task. If no task has the words, “resume the video” goes to your AI as usual. If the request says “task” or starts with “queue”, TB says that none matches and changes nothing. If more than one fits, TB lists them with a number for each and waits for “resume” and the name, “the Sam one”, or “number 2” or “the second one” for the second in that list. Your next request ends that question, and so does a question from the AI. TB refuses a choice whose task has changed or is gone. Picking a task keeps the others in order and pauses the one that’s running. Both are saved together, so a crash meanwhile keeps each task once and in its place. It goes through the same checks as “carry on” (RUN-9, RUN-10). It never approves an action. The words are matched on your computer. An AI that hears you directly gets them like any others. |
| **CMD-17** | “Rename the invoices task to June billing” gives an unfinished task its own title, of up to 48 characters, in TB’s list. “Rename this task to …” means the current one. The sentence has to say “task”, so that renaming a file still goes to your AI. Only the title changes: the request, its progress, its place and what waits for it stay, and work under way goes on. The title is saved with the task and goes with it out of the queue. CMD-16 finds the task by its title or by the words of the request. The AI never gets the title. If more than one task fits, TB asks which one. If the title can’t be saved, TB says so and keeps the old one. |

### Screens

<table>
<tr>
<td align="center" width="33%"><img src="design/screens/settings-commands.jpg" width="280" alt="What you can say"><br>What you can say<br><code>settings-commands</code></td>
</tr>
</table>

**Code and tests.** [commands.js](app/commands.js), [shortcuts.js](app/shortcuts.js) for the phrases, and [windows-apps.js](app/windows-apps.js), [start-apps.js](app/start-apps.js) and [open-windows.js](app/open-windows.js) for apps on Windows. Tests: [shortcuts](test/shortcuts.test.js), [core](test/core.test.js), [Windows apps](test/windows-apps.test.js), [Start menu apps](test/start-apps.test.js).

## Separate browser window

Type `open browser https://example.org/` to open a site in its own window. Type `close browser` or close the window to clear its session. The shorter `open browser` still launches your usual browser. A site can act on what you enter immediately. Keep private links, passwords and payment information out of these commands. [Examples and limitations](docs/browser.md)

| Rule | What must stay true |
| --- | --- |
| **WEB-1** | Only the bar accepts these typed commands. They end any live session and stay out of model requests and retries. The website receives the visit and any information you submit. |
| **WEB-2** | One HTTPS origin per temporary session. The window has no access to your regular profile, desktop input, app bridge, downloads or new windows. |
| **WEB-3** | Each click, field replacement or drop-down choice needs one visible, stable, enabled control and fresh approval by hand. Show the site, control, any named group and a preview or exact words. Recheck the same page, dialog, group, control and option before acting, and that the page around the control still looks the same. The control itself can look different, because the mouse leaves it for the question, and a cursor can blink nearby. Refusal, takeover or a changed target ends the attempt. |
| **WEB-4** | Stop cancels pending work. It leaves the page open. Neither the pointer nor the system keyboard is needed to perform the action. A site may ignore it or execute its own code. |
| **WEB-5** | Wait up to 1.5 seconds for readiness without acting. A named row or group must be unique. Stay inside the active modal dialog. Check selections, checkboxes, radio buttons and reported expansion changes locally. Tell the person if the result is unclear. Once the page got the action, it may change its address or open another page of the site. That’s no reason to ask for the action again. Never repeat an action automatically. |

**Code and tests.** [Commands](app/browser-commands.js), [browser](app/browser/index.js), [page controls](app/browser/control.js), [approval tests](test/browser-commands.test.js), [browser tests](test/browser.test.js) and [Chromium smoke test](scripts/browser-smoke.js).

## Seeing the screen

Your AI needs to see the screen to help with it. TB takes a picture of the shared screen when you ask for something and another after each batch of steps. Pictures are reduced to at most 1,440 pixels on the longest side.

On Windows, a shared monitor can still show an earlier video frame just after a scroll. If Gemini Live saw rapid updates while listening, the first picture for a request can wait for two more video frames or 120 ms, whichever comes first. If the screen stays still, TB draws the current picture when the wait ends.

On GNOME with Wayland, the latest picture can still show TB’s bar just after it hides. TB waits until the bar has gone from that spot, for up to 0.4 seconds. Otherwise its own bar could look like a change on your screen and pause the request.

GNOME only sends a picture when something changes, and with several monitors it can hold one back for seconds. If nothing arrives when sharing starts, or only the pointer’s place keeps coming, TB asks GNOME to draw the screen again.

On ChatGPT, OpenAI Responses, compatible gateways and local vision connections that use desktop tools, the model can request a close-up for a small target. TB crops the original pixels before reducing the size. A close-up can reveal finer text and cost another model request. Live video keeps its usual framing.

**With several screens** on a Mac, Windows or X11, TB works where you do. Each request uses the screen with the window you’re in, or the one with your pointer if no window is open. It stays on that screen until the request ends, even if you click somewhere else meanwhile. If TB opens an app and that appears on another screen, it takes a new picture there before the next step. The bar and questions open on the same screen. If you drag the bar, it stays where you put it. A built-in command such as “scroll down” or “click” works at your pointer, whichever screen that’s on.

A live conversation can share another screen when you switch windows between requests, even while you’re quiet. Moving the pointer alone doesn’t switch it.

On Windows, when multiple capture sources omit display IDs, TB requires a different screen number for each active display. It checks the selected secondary screen against its Windows device name and pixel bounds. If the list is incomplete or ambiguous, it shares nothing. There’s one exception: with two graphics cards, as in many laptops, the list can leave out the screens of one of them. If every listed source names another screen, TB asks for yours by the number that Windows gives it.

To keep it on one screen, choose that under **Settings → More → Screen to share until you quit**. For example, put a video editor in the middle of the second screen, select that screen and ask TB to press Play while you type on the first. Changing the choice ends the current session. A chosen screen never changes by itself, wherever you click or point. If TB needs you to choose a window, the pause names the chosen screen and gives its size as shown in Settings. Click the window you want there and choose **Carry on**.

A window counts as being on a screen when more than half of it is there, and so is the box that gets the keys. If an app doesn’t say where that box is, its window decides. If it’s split more evenly between two screens, TB pauses. If your computer can’t say where the window is, TB stays on the screen it had.

On Windows, the first command after choosing a screen or pressing **Carry on** can take a moment while TB checks which window has the keyboard. If it can’t confirm the target, it pauses. A command at your pointer must still be on the shared screen when it runs.

### Rules

| Rule | What must stay true |
| --- | --- |
| **SEE-1** | TB shares one screen at a time. Without a choice, that’s the one you use when a request starts, and it only changes during the request if TB itself opens a window elsewhere. A live conversation can change screens between requests, never during one. A choice in Settings lasts until you change it or quit. If the chosen screen goes away, sharing stops until you choose again. GNOME uses its own screen chooser. |
| **SEE-2** | Without a live conversation, a picture goes to the AI only when you ask for something and while that request runs. |
| **SEE-3** | A live conversation keeps sharing while it listens, even when you’re quiet. TB says so before it starts, and Stop ends it. |
| **SEE-4** | Pictures for the AI are never saved to disk by TB. |
| **SEE-5** | While a question is open, no new picture goes to the AI. |
| **SEE-6** | TB’s own pointer isn’t in the pictures. On Windows, TB checks that before each one. If Windows can’t leave the pointer out, as on Windows 10, it fades until the picture is taken. |
| **SEE-7** | TB can read the names of visible buttons in the target window on the shared screen. The names stay on your computer unless you turn on **Share button names**. Gemini Live from Google AI Studio never gets them, whatever you chose before, because it finds buttons better without them. Neither does MiniCPM Live, which can’t click. Settings doesn’t show the switch for these two. Which box has the keyboard, where it is and whether a control is checked, selected or expanded stay on your computer even with sharing on. On Windows, entries of a list count as buttons here. Their names never decide whether TB asks. TB never reads what’s inside text or password fields. |
| **SEE-8** | A close-up is a read-only step. Up to three per request, each between 1% and 50% of each display dimension. Only the crop goes to the same connection for that step. If that part of the screen has changed since the AI saw it, the crop is discarded and the AI gets the whole screen again instead. From a close-up, the AI can do one thing at a point in it, and keep the text if that was a click on a Copy button. For anything else, TB sends nothing and tells the AI once to go back to the full screen first. The built-in local model, MonstarX Studio and Ollama can ask for a close-up from the full view while the request has a close-up left. They can use `wait` to return from a crop, including the last crop. No extra labels, files or clipboard writes. |
| **SEE-9** | The full image used for safety checks and the crop come from one capture. Map the next point back to the shared screen, check the target and ask as usual. No input if the display changes or the point falls outside the crop. |
| **SEE-10** | Windows can refuse live video of the screen even if its settings allow pictures. Then TB takes a single picture each time it needs one, of the same screen. It never does that if a Windows setting or whoever manages the computer turned pictures off. Recording and **One window only** still need live video. |

**Code and tests.** [share.js](app/share.js) picks the screen. The `capture` and `media` functions in [main.js](app/main.js) take the pictures. [map.js](app/controls/map.js) turns button names into a list and leaves out anything that looks private. [platform.js](app/controls/platform.js) reads them through [mac.js](app/controls/mac.js), [windows.js](app/controls/windows.js) or [linux.js](app/controls/linux.js), in a separate [worker](app/controls/worker.js). Tests: [share](test/share.test.js), [control guard](test/control-guard.test.js), [Mac](test/mac-controls.test.js), [Windows](test/windows-controls.test.js) and [Linux](test/linux-controls.test.js) controls.

## Clicking and typing

On a Mac and on Windows, TB has its own blue pointer, so you can see where it’s about to act and keep using your mouse. It appears near the first target, then moves between targets. If it knows the button, it can often press it without a mouse at all. Otherwise it borrows your mouse for a few hundredths of a second, clicks and puts it back. To scroll on Windows, it lets your mouse rest there for a tenth of a second first, because some apps would otherwise scroll twice as far.

On Windows, the pointer tip, label and click use the same physical pixel, even at 150% scaling. If you’ve swapped the mouse buttons in Windows, a click is still an ordinary click. A change of display interrupts the action. Every key includes its scan code, so browser apps, games and remote desktops can tell which key it is on press and release. The code follows the keyboard language of the window in front. Browsers and apps built like one drop a line break that’s sent as a character, so there TB presses Shift and Return for it. Return alone could send a message before the rest of it is typed.

On Linux there’s only one pointer, so TB moves yours. You can keep using the mouse while it thinks or types. Before a click or a scroll it waits until the pointer has rested for a quarter of a second, because you could be dragging something. If your hand moves the mouse during the click itself, it pauses. With **Slower mouse** on, it checks the target before the last move onto a button. That way the button can light up under the pointer without interrupting the click.

On a scaled GNOME screen, TB works out how far to move from a recent pointer position reported by GNOME. If that reading is missing or too old, TB asks for a new one first. A pointer on another monitor first moves onto the shared one. If GNOME has just confirmed the pointer is already on the target, TB skips the move.

On any GNOME screen, TB clicks only once GNOME has confirmed the pointer on the target. If GNOME says nothing after a move, TB asks again. Without an answer in about a third of a second, it pauses.

If GNOME can’t identify the current keyboard layout, TB pauses before typing, pasting or sending a shortcut that depends on the layout.

On a Mac, TB skips a button that one of its own windows or another app covers. It asks only the app in question what’s there, never about its own windows. Its pointer and markings stay in view meanwhile. If the app is busy, such as with a page that just loaded, TB asks up to three more times before it presses anything.

A button in a Mac app often answers only after it has shown the press, or once what it opened has closed. TB waits about a quarter of a second for that. Without an answer, it looks at the screen to see whether the press worked, and never presses twice. While a window asks something in a sheet, such as where to save, the sheet counts as the window with the keyboard. **One window only** can’t be started or go on until the sheet closes.

On X11, TB temporarily clears held modifiers when sending clicks, scrolling, typing or pressing a shortcut. That way, holding Ctrl and Shift for a moment after approving doesn’t turn a click into a Ctrl-click or typed text into another shortcut.

To type a character that isn’t on your keyboard on X11, such as “ or 😀, TB gives it one of the unused keys of your keyboard layout for as long as the text takes, and takes the key back a second later. The other keys stay as they are.

On a Mac, a short text arrives one character at a time, but a space comes together with the character before it. macOS turns two quick spaces into a full stop, and sometimes did that with a single one.

A Mac presses a key by its place on the keyboard. Where a US keyboard has A, a French one has Q, so before each shortcut TB asks macOS which key has that letter now. “Select all” then never quits an app. On keyboards without a [ key, macOS puts “Back” on another one, such as Ö on a German keyboard, and TB follows it.

On X11, TB checks the window receiving your keys before each character and after the last one. If focus changes, the rest of the text stops. A following key such as Tab stays tied to the same window while TB waits for the text to appear. A character already on its way can still reach another window. Longer passages take more time.

On Hyprland, the bar comes back after a capture without taking the keyboard, moving the mouse or fading in and out. Passing over it with the mouse doesn’t select it, so click it to type there. If Hyprland gives it the keyboard anyway, TB returns it to the same window, waits until the bar has let go and checks that window before continuing. That isn’t a takeover, but a click on the bar is. A failed handoff pauses the affected request. Before typing each character, TB checks that the same native Wayland window still has focus. XWayland can turn words into unrelated characters, so TB pauses before typing in those windows. Only a focused XWayland window can use the approval keyboard shortcut on Hyprland.

**Before every click**, TB checks that you haven’t taken over, that the window is still the same and that the spot still looks the way it did. **After every click**, it looks again. If nothing changed near the click, it skips the remaining steps that depended on it. As the last step, a click also counts if only the rest of the screen changed, such as the page below the arrow of a calendar or one digit in the display of a calculator. That needs the mouse to have been there for the click, or the app to have taken the press. Typing can still follow a click into a box that was already selected, as long as the mouse was there for the click. On Linux, it also has to stay there until TB has looked at the result, the same window has to be in front, and you can’t have pressed a key meanwhile. Hyprland doesn’t tell whether you did, so there the whole window has to look as it did before the click.

**After a shortcut or a key**, TB also looks whether anything changed before it goes on with the next step. An app can be slow to show it, especially right after it starts. On a Mac and on Windows, TB gives it up to about a second. If nothing changed by then, or if you clicked or pressed something meanwhile, it skips the remaining steps and the AI looks again. It never sends the shortcut a second time by itself. On Linux it waits only briefly, because there a late change could come from your own click.

On Windows, a button or link can briefly redraw during a typed or spoken request. Before a foreground click that didn’t need a question, TB can look once more after about 0.2 seconds. The original appearance must return, the system must confirm the same control in the same window, and no click or key press can intervene. It never repeats the input. If Windows can’t hold the pointer on the requested pixel or the virtual desktop can no longer represent that point, TB stops before clicking.

**Some places never stand still**, such as a game, an animated page or a button beside a video. Then nothing would ever look the same twice. If a place looks different before a click, TB watches it for up to about a second. If it keeps moving, only the button itself has to look the same, or what’s right at the pointer if the app doesn’t name a button there. If the click could cost you something, everything around it that stands still has to look the same as well. A button that glows or pulses never looks the same. TB clicks it only if the app confirms it’s the same button in the same place, and only if the click is an ordinary one. A text box works the same way if the app says which box has the keyboard and you haven’t clicked or pressed anything. If something else is there by now, the AI gets a new picture, as described below.

On a Mac, the first click in a window that isn’t in use often does nothing except bring it forward. The app never hears of it, so you’d click again. TB never clicks twice. It brings the window forward itself and then clicks once. More of the window can show after that, so for an ordinary click only what’s right at the pointer has to look the same. For a click that could cost you something, everything around it does. If it doesn’t look the same, the AI gets a new picture and decides again.

Some Windows buttons can only be clicked with a mouse. When Windows identifies one of these buttons and no direct press was sent, TB can click once after checking the foreground window, button and picture again.

A Windows button that opens a dialog often answers only once that dialog has closed. After the app has been asked to press the button, TB waits less than half a second for the answer. Then it looks at the screen, as after a click with the pointer. It never presses twice. A button can also be gone once it’s pressed, such as the one that closes a sidebar, and then Windows reports an error. That counts as pressed too, and the screen decides. If the button changed or its window went behind another one before the press, nothing was sent and the AI looks again.

With **Share button names** on, your AI can pick a control directly from the current picture’s list. TB checks the same control in the same window and asks as usual. If a button chosen this way doesn’t support a direct press, TB pauses. On a Mac and on X11, it clicks such a button with the pointer instead, like a link, once the app confirms that it’s the same button.

On Windows, that list also has the entries of lists, such as the pages in Settings or the files in File Explorer. If an entry has a button of its own, the button comes first.

When checking whether a window fits on the shared screen, or when it uses one window only, TB can leave out an invisible resize border that Windows identifies. More than half of the visible window and the whole box receiving the keys must be on that screen.

If the app can say whether a checkbox is ticked, TB checks that too. A ring around the box can mean it has the keyboard even if the tick didn’t change. In that case TB stops and offers **Look again**. That only looks and takes no steps. What you say next is a new request. On Windows, TB can use the helper that’s already running to check the control again without waiting for another copy to start.

The Windows helper that checks where keys go stays ready between requests. **Stop** or quitting TB closes it and cancels any pending checks. It also closes after 10 minutes without work. With **One window only** on, opening the bar, choosing a window and sending a request wait for it to start again, up to 4.8 seconds. After three consecutive startup failures across the Windows UI Automation helpers, TB stops starting new ones until you reopen the app. Stop and timeouts don’t count as failed starts.

On a Mac, the part of TB that checks where keys go starts when the bar opens. Its first start after you turn on the Mac can be slow. If the first answer doesn’t come in time, TB asks once more, so the first request doesn’t pause for that reason.

**Before it types or presses a key**, TB checks where the keys would go: the same window, the same box in the same place, and nothing in that box has changed. A video or a clock elsewhere doesn’t matter. If it can’t tell which box has the keyboard, or that box fills most of the window, the whole window has to look the same. On Hyprland, that’s always the whole window. On X11 it is too, unless X11 says that nobody has touched the mouse or keyboard since. If it can’t tell that either, the whole screen does. If you clicked something yourself since TB last looked, such as another chat in the same app, the whole window has to look the same too. Keys that only move around, such as Tab and the arrows, skip this picture check.

**If something changed while the AI was thinking**, such as a page that finished loading or a notification over the button, TB doesn’t send that step or the ones after it. Once that part of the screen is calm, or if it’s one that never is, it shows the AI a new picture and lets it decide again. The new step goes through every check from the start. This happens at most twice before a step works, and then the request pauses. If it was text or a key that wasn’t sent, only text, or that same key, counts as that, not a click or another key that works in between. If the click before the text wasn’t sent, the AI has to click or open an app before it types. The request pauses right away if you allowed the step yourself, if you’re in another window now, or if the AI wants to type and you clicked or pressed something since the last picture. If you press a key right after TB’s own click into a text box, the AI looks again and may click that box once more. On X11, that’s also so for a key you press later, before the text. Hyprland doesn’t tell TB whether you did, so a change where the AI wants to type always pauses there. X11 only tells how long ago anyone used the mouse or keyboard, so moving the mouse counts there too. GNOME reports your keys and your mouse, but not which window has the keyboard. If neither moved, the AI has to click the box again before it types. That’s also so on a Mac and Windows if the app is too busy to say which window has the keyboard, as long as you haven’t clicked, pressed a key or gone to another app.

**If the page stays still**, TB suggests checking the end of the list or moving the pointer over it. For a field, check the text before typing again. A scroll also counts in a small list, such as a menu with many items, while the page around it stays still. The mouse pointer in the picture doesn’t count as something that stayed. If the scroll went further than the list is high, TB can’t tell. It also can’t tell if comparing takes longer than about a quarter of a second, because Stop has to wait meanwhile. On a web page, pictures and ads can load or change during the scroll. It counts if the rest clearly moved together, including something around the pointer. A page that scrolls beside a video doesn’t count as a scroll of the video. After a scroll of a whole page, there’s nothing left to compare. If much changed around the pointer, the AI can look at the new picture and go on, and its answer stays. TB pauses if that happens more than six times in a row, or as soon as the AI scrolls the same way again where nothing changed. A single typed character is enough to count as text, also in a large box. A blinking cursor isn’t, and neither is a line or ring that appears around the box. If an editor names only the spot at its cursor, TB looks for the text in its whole window. A moving picture is evidence of movement, not proof that a task succeeded. A direct local scroll reports “Scroll sent” without capturing your screen.

**After its own clicks, keys and opening an app**, it gives the screen up to about a second, or two for an app, to finish drawing. On Windows, pictures of the screen arrive about a tenth of a second late, so it waits a little longer there before it decides that nothing happened. For the same reason, it waits a moment after it hides its own bar, or it would take the bar for a change on the screen. If more steps follow an app that hasn’t shown its window yet, it waits up to about five seconds for it, and skips those steps if it doesn’t come. What it sees then is what the next step is compared with.

### Rules

| Rule | What must stay true |
| --- | --- |
| **ACT-1** | A click or key press is sent at most once. TB never repeats one by itself, even if it can’t tell whether it worked. |
| **ACT-2** | The target is checked again right before the click, and before TB’s own pointer gets there. If it moved or changed, TB doesn’t click. ACT-19 says what counts where nothing ever stands still. |
| **ACT-3** | Typing and keys only go to the window they were meant for, and to the box in it that had the keyboard. If another window is in front, or none for longer than a moment, or another box has the keyboard, or the words in the box were changed by someone else, TB stops. It can check this on a Mac, on Windows and on X11. On Wayland, the whole screen has to look the same. If an app doesn’t say which box has the keyboard, the check gets stricter, never weaker. If you click something or press a key right after TB’s own click or keys, or click while it types, the rest of the text doesn’t follow you there. A tap or click in the same window doesn’t end the request on Windows: the AI looks again, checks that it’s still the right place and has to click the box again before it types. A key, another window or a click on TB’s bar still pauses it. On Linux, TB can’t count your clicks, so the whole window has to look the same. X11 can say that nobody has touched the mouse or keyboard since. Then the box counts, or in a window that never stands still, the place that TB itself just clicked. |
| **ACT-4** | If nothing visibly changed, TB says that it isn’t sure. It never claims that something worked just because it clicked. After a final click, a window that appears on the next look counts as a result. A blinking caret alone doesn’t. |
| **ACT-5** | If you’re holding a mouse button, TB waits up to 5 seconds for you to let go, and then pauses. If a drag begins while it borrows your mouse, it gives it back without clicking. Ordinary mouse movement doesn’t interrupt a request. Linux doesn’t say whether a button is down, so there TB waits up to 5 seconds for the shared pointer to rest, and then pauses. |
| **ACT-6** | If TB uses the clipboard to type, it restores what you had there unless you copied something else. If it can’t confirm the clipboard still holds its own text in time, it skips the paste and leaves any newer copy alone. On Windows it pastes text of 80 characters or more, because one letter at a time takes about 17 seconds for 1,000. A terminal and **One window only** still get single letters. So does everything else if TB can’t save what you had on the clipboard. |
| **ACT-7** | A change to the display layout stops work. A focus change cannot redirect pending input. If TB’s own step opens a window on another display in automatic mode, it skips the remaining actions and looks again. The Dock or taskbar making room doesn’t count as a layout change. A Mac can also signal a brightness change without naming a display setting. TB continues only if the same displays, main screen, positions, sizes, rotation and scale are confirmed. |
| **ACT-8** | Windows drops input for an app that may do more than TB, such as one running as administrator. While that app is in front, this goes for every other window too. Windows still reports the input as sent, so TB looks at the app’s rights first, sends nothing and asks you to do the step yourself. If Windows accepts only part of a step, TB stops as well and asks you to check what happened. It can’t tell why then. |
| **ACT-9** | While you type elsewhere, a voice task on Mac or Windows can still read, point and press a visible button directly. It rechecks the window and button before pressing. If it needs to borrow your pointer or use the keyboard, it pauses. |
| **ACT-10** | If a shortcut fails, TB tries to release every key it pressed, in reverse order. One failed release can’t skip the rest. A shortcut goes by the letter on the key, whichever keyboard is in use. It never presses another letter from A to Z instead. |
| **ACT-11** | When the app reports a clear state before a single click, the same checkbox or switch must toggle, tab or radio button must be selected, or submenu must open or close. If TB can’t confirm that, it skips the remaining steps. After clicking an unselected tab as the last step, TB waits briefly for the document to appear before showing the AI the new view. |
| **ACT-12** | When TB knows which Mac or Windows app a launch will bring forward, it waits for that app and checks again before the next input. A different app coming forward can’t release the input. |
| **ACT-13** | Each model response can use its screen once. A newer observation or Stop invalidates the previous one, even if the pixels match. A click after a click, typing, shortcut, scroll or app launch needs a new view, so a batch with one runs only up to it (RUN-2). Reject any other invalid batch as a whole before input. For the first spoken action in Gemini Live, compare the target with the picture available when the request began, even if newer video has arrived. If Google’s answer got lost and TB asked again, that’s the picture it asked with. |
| **ACT-14** | With **Share button names** on, a full view can include up to 48 one-use references. A click by reference must be the only step, with no coordinates. Recheck the original control after approval and just before input. A missing, ambiguous, changed or unsupported target stops the action. Never retry it as a click at a point. On a Mac and on X11, the list already says which buttons only react to the mouse. The pointer clicks those like a link, with the same last check. |
| **ACT-15** | After an AI scroll, look for movement in the requested direction near the pointer. Something around the pointer must take part in it. On Linux, check for Stop and a change of window before and after each result capture. Where the mouse goes after the scroll doesn’t matter. After typing, check the field when its location is known. An unrelated change elsewhere cannot confirm either action. Check late results without sending the input again. |
| **ACT-16** | Repeated or alternating ineffective actions pause the request. A page that moved and then doesn’t move any further is at its end, which isn’t a failure. Scrolling that way once more isn’t sent, and the AI goes on with the next part. A repeated click that changed nothing and has no lasting effect isn’t sent either. TB tells the AI to look for something in the way or try another way, up to three times before the request pauses. A scroll that changed much around the pointer, but that TB can’t measure, isn’t confirmed. The AI may still scroll on, up to six times in a row, or finish with its answer. A workflow and a lesson stop there. Give a specific next step. An app can react late. If its result shows in a later picture, it counts. If the AI finishes and nothing shows for its last step yet, TB looks again for up to a second before it asks **Did that work?**. That sends no input and no picture. Where TB can count your own clicks and keys, a change after one of them doesn’t count, because it can be yours. That’s also so for text in the same box and a page that moved. A click counts too if the rest of its window changed and came to rest, so the AI can click “next month” three times. For the same click again, you can’t have clicked or pressed a key meanwhile (on X11, moved the mouse either), and the AI must have said that the click has no lasting effect (RUN-2). Where nothing tells what you did, as on Hyprland, the same click pauses. A control that didn’t confirm its state, a workflow and a lesson keep their stricter check. **Look again** can inspect the result of a model request but cannot replay input. A local workflow or number stays local. |
| **ACT-17** | One window only checks the same window before and after capture and before input. Only native button presses, plain text, navigation keys, waits and marks are eligible. Keep live sharing, global shortcuts, pointer fallback, recording and copying out of this mode. |
| **ACT-18** | A step that wasn’t sent because its picture changed can be decided again by the AI, never sent again by TB itself. That needs a calm screen or one that never is, a new picture and the same checks, at most twice in a row. For text or a key, a click or another key that works in between doesn’t start the count again. Any other different window or box, your own click or key before typing, a step you allowed, a named reference, a workflow, **One window only** and Stop still end it, also while TB waits for calm. A key you press right after TB’s own click into a box doesn’t. The AI looks again and can choose that click once more, which counts as one of the two. This isn’t possible for a button that the app names. A named button or menu entry that the app drew anew, or a window that moved, counts as a changed picture as long as the same window is in front. On Windows, a click still goes ahead if only the hidden ID of that control is new, because some web apps rebuild their menus all the time. Its window, name, kind, place and picture must be the same, and the whole row around it too if a mistake would cost something or you allowed it. A switch, a named reference, a button chosen by its number, a workflow and a click in the background need the same ID. If something else is at that place, such as a menu that opened over a list, TB asks Windows what is there now. With the same window and picture, an ordinary click goes ahead on that. If it could cost something or is a switch, nothing is clicked, and the next try goes by its right name, with the usual question. Where the system counts clicks and keys, a window that came up by itself before a click doesn’t end the request either, such as a folder that TB opened and that took a while: nobody clicked or pressed a key since the picture, and either the empty desktop was in front or TB sent something in the last 15 seconds. The old click is never sent to it, and the AI decides from a new picture. The same goes for a click of yours in that window right before TB’s, a helper that answers too late, and an app too busy to name its window if it’s still in front and nobody clicked or typed. Before a click, TB waits up to four seconds for calm, because a browser tab that slept draws its page late. Before a text or a key, it waits about one. If nobody knows which window has the keyboard, or after a click that wasn’t sent, no text goes out before a new click or app launch, and no key such as Enter. Keys that only move around still work. If the AI ends without a word after that, or after TB held text back because you clicked something else, TB doesn’t call it done. |
| **ACT-19** | Where nothing ever stands still, the button or box itself must look the same, or what’s right at the pointer if the app names neither. The place has to be watched first, and a change that comes to rest is an ordinary change. Something can pass right over it, such as snow, so TB compares it up to four times. If a mistake would cost something, everything around it that stands still must look the same too. A button that moves by itself, such as one that glows, needs the app to confirm the same button in the same place, and only an ordinary single click may follow. A text box that does needs the same box, and no click or key from you. If TB can compare only a whole window or screen, nothing changes, and it pauses. On X11, text can still follow TB’s own click into the same window. The spot of that click must look the same, and nobody may have touched the mouse or keyboard since. |
| **ACT-20** | On a Mac, a click in an ordinary window that isn’t in use brings that window forward first and then clicks once. Something that comes up over it, a different window at that place, or Stop prevents the click. A menu, a palette and the Dock are clicked as they are. |
| **ACT-21** | A text that the AI keeps stays in memory until you say “forget everything” or TB closes. It’s never saved to disk. TB only tells the AI its name and length, not what’s in it. TB doesn’t keep what was on the clipboard before the request, so an old password can’t end up in a chat. |

### Screens

<table>
<tr>
<td align="center" width="33%"><img src="design/screens/bar-pointer.jpg" width="280" alt="Its own pointer"><br>Its own pointer<br><code>bar-pointer</code></td>
<td align="center" width="33%"><img src="design/screens/off-unsure.jpg" width="280" alt="Couldn’t confirm a click"><br>Couldn’t confirm a click<br><code>off-unsure</code></td>
<td align="center" width="33%"><img src="design/screens/off-protected.jpg" width="280" alt="Protected window"><br>Protected window<br><code>off-protected</code></td>
</tr>
</table>

**Code and tests.** [guard.js](app/controls/guard.js) holds the checks around every step, and [pointer.js](app/pointer.js) borrows the mouse. [native.js](app/native.js) sends the input on a Mac and on Windows, with [mac-keys.js](app/mac-keys.js) to find the keys of a Mac, [linux.js](app/linux.js) and [gnome.js](app/gnome.js) on Linux. [paste.js](app/paste.js) types through the clipboard, [front.js](app/controls/front.js) knows which app is in front, and [forward-mac.js](app/controls/forward-mac.js) brings a Mac window forward. Tests: [control guard](test/control-guard.test.js), [control references](test/control-references.test.js), [pointer](test/pointer.test.js), [input guard](test/input-guard.test.js), [paste](test/paste.test.js), [windows coming forward](test/mac-forward.test.js), [keyboard approval](test/keyboard-approval.test.js), [target check](test/target-check.test.js), [apps with more rights](test/windows-rights.test.js).

## Asking first

This is how TB earns trust. It doesn’t ask about every click, because people stop reading questions they see all day. It asks when a mistake would cost you something.

| What it’s about to do | Does it ask? | Can you say “Allow”? |
| --- | --- | --- |
| Open, scroll, read, point | No | |
| Click and type along the way | No | |
| Send, post or share | Yes | Yes |
| Move or rename | Yes | Yes |
| Record the screen | Yes | Yes |
| Install something or accept terms | Yes | Yes |
| **Pay, order or book** | Yes | No, use a click or the keys |
| **Delete** | Yes | No, use a click or the keys |
| **Run a command** | Yes | No, use a click or the keys |
| **Click something it can’t read** | Yes, unless the AI says it’s harmless | Yes, unless it pays, deletes or runs something |

**How it decides.** TB looks at the name of the button, in 15 languages, at the app in front and at the key. Return runs a command in a terminal and sends a message in a chat, for example. The AI also has to say what each step causes. If TB can’t tell, it asks. Answering a cookie notice isn’t accepting terms, so it doesn’t ask about that.

**You can change it** under **Settings → Ask before**:

| Choice | What it means |
| --- | --- |
| **Only when it matters** | The table above. This is what everyone starts with |
| **Every click and keystroke** | Asks before nearly everything. Good for anything sensitive |
| **Never** | Doesn’t ask, except before a command runs in a code editor or terminal. TB explains the risk first |

### Rules

| Rule | What must stay true |
| --- | --- |
| **ASK-1** | Only a person can approve. Time running out, an AI’s answer or something on a page never can. |
| **ASK-2** | No answer within 24 seconds means no. The question comes up just as fast while another app keeps the computer busy. |
| **ASK-3** | “Allow” covers one action. The next one asks again. The only exception is **Allow for this task**, see ASK-13 and ASK-14. |
| **ASK-4** | The question names the button or key and the app, and shows the exact words with hidden characters made visible. Key names such as “Page Up” and “Page Down” keep both words, including after a modifier, and the Windows key is called “Super” on Linux. The question never shows the AI’s own description of its plan. |
| **ASK-5** | If the review offers a spoken answer, saying “Allow” counts only if it’s the whole sentence and was said after the question appeared. It’s always recognized on your computer, and never sent to an AI. With the one-command microphone closed, use the button or keyboard. |
| **ASK-5a** | The question’s voice indicator measures only the current microphone block. Only complete 20 ms blocks count toward the quiet period before a spoken answer. Closing the question discards late answers. |
| **ASK-6** | Paying, deleting, running a command and a shortcut TB doesn’t know need a click or the keys. A video playing on your computer could say “Allow” too. If TB can’t read a button, the question shows a picture of it, and you can answer by voice. |
| **ASK-7** | Saying no is easier than saying yes. “No”, “Stop”, “Cancel” and the words on the other button all work. |
| **ASK-8** | The effect the AI declares for a step can add a question. It can’t take away one that TB has its own reason for. If the AI calls logging out deleting, the question names the button instead, and still needs a click or the keys. In a web browser, keys that only open or change tabs, scroll, find, copy or paste never ask, whatever the AI declares. Changing the order of modifier keys or repeating one can’t skip a question. |
| **ASK-9** | A click in the first 400 milliseconds is ignored, because it was probably meant for something else. Long text has to be scrolled to the end first. The keys that allow an action turn its pages, so this works without a mouse. Holding them down never allows anything. |
| **ASK-10** | After “Allow”, TB checks the app and the target once more. For typing and keys, the target is the box that gets them. If they changed, it doesn’t act. Something moving elsewhere on the screen doesn’t count. On a Mac, a click on “Allow” brings TB forward, so it first gives the keyboard back to the app you were in. |
| **ASK-11** | Clicking a number always asks, and so do the sensitive steps of a workflow, even with **Never**. |
| **ASK-12** | If you say no or don’t answer, nothing is done, and you can ask for it again with one button. |
| **ASK-13** | If you ask TB to press **Run** in a code editor or terminal, the first command always asks, even with **Never**. **Allow for this task** then covers further Run buttons in that app until your request ends. It needs a click, never the voice or the keys. Before each one, TB reads the text around the button on your computer. It asks again if that could delete, send, install, sign in or change the computer, or if it can’t read it for sure. No list of dangerous commands is complete, so allow it only for work you trust. |
| **ASK-14** | On Windows, **Allow for this task** also shows for a message in a web browser, such as a prompt for Claude or Gemini. It covers further sends in that one window until your request ends, and needs a click. The voice and the keys allow only one. Another window asks again. TB always asks if the window’s title mentions mail, a messenger, a social network, a bank or payments, if the button says something else than send or submit, such as “Publish”, and for paying, deleting and accepting terms. It can’t know every site by its title, so allow it only if you trust the task. |

**It can still miss something.** A page can give a button a harmless name. [What it can miss](SECURITY.md#when-tb-asks-first)

### Screens

<table>
<tr>
<td align="center" width="33%"><img src="design/screens/ask-send.jpg" width="280" alt="Send"><br>Send<br><code>ask-send</code></td>
<td align="center" width="33%"><img src="design/screens/ask-click.jpg" width="280" alt="Click"><br>Click<br><code>ask-click</code></td>
<td align="center" width="33%"><img src="design/screens/ask-type.jpg" width="280" alt="Type"><br>Type<br><code>ask-type</code></td>
</tr>
<tr>
<td align="center" width="33%"><img src="design/screens/ask-pay.jpg" width="280" alt="Pay"><br>Pay<br><code>ask-pay</code></td>
<td align="center" width="33%"><img src="design/screens/ask-delete.jpg" width="280" alt="Delete"><br>Delete<br><code>ask-delete</code></td>
<td align="center" width="33%"><img src="design/screens/ask-record.jpg" width="280" alt="Record"><br>Record<br><code>ask-record</code></td>
</tr>
<tr>
<td align="center" width="33%"><img src="design/screens/ask-cancelled.jpg" width="280" alt="Cancelled by accident"><br>Cancelled by accident<br><code>ask-cancelled</code></td>
<td align="center" width="33%"><img src="design/screens/ask-timeout.jpg" width="280" alt="No answer"><br>No answer<br><code>ask-timeout</code></td>
<td align="center" width="33%"><img src="design/screens/settings-ask.jpg" width="280" alt="Ask before"><br>Ask before<br><code>settings-ask</code></td>
</tr>
<tr>
<td align="center" width="33%"><img src="design/screens/settings-ask-never.jpg" width="280" alt="Ask before: never"><br>Ask before: never<br><code>settings-ask-never</code></td>
</tr>
</table>

**Code and tests.** [cost.js](app/controls/cost.js) decides whether a step matters, and [question.js](app/controls/question.js) writes the question. [review.js](app/controls/review.js) shows it in [its own window](app/controls/review.html), and [answer.js](app/controls/answer.js) listens for “Allow”, while [wave-view.js](app/controls/wave-view.js) shows that it hears you. Tests: [approval](test/approval.test.js), [control guard](test/control-guard.test.js), [keyboard approval](test/keyboard-approval.test.js).

## Stopping and taking over

You never have to fight TB for your computer.

| You do this | TB does this |
| --- | --- |
| Press **Stop**, or <kbd>Esc</kbd> | Stops everything: the task, the microphone and sharing |
| Press <kbd>Esc</kbd> again within a second | Hides the bar |
| Type in another app | Voice can keep working on Mac and Windows when TB can tell the windows apart. A conflicting step pauses |
| Open the bar while it works | Pauses. **Carry on** continues |
| Click the bar while it only listens, or while you speak | Nothing. It gives the keyboard back when you speak or when your request starts, unless you typed in it |
| Move your mouse | Nothing. On Linux it waits for the mouse to rest before a click or a scroll, and pauses if you move it during one |
| Choose **Stop** in the menu bar or tray | The same as Stop, even when the bar is hidden |
| Run `tb --stop` | The same, for a shortcut on Linux |

### Rules

| Rule | What must stay true |
| --- | --- |
| **STOP-1** | After Stop, nothing more is clicked or typed. Work that was still waiting is thrown away. |
| **STOP-2** | Stop also ends the microphone, screen sharing and the connection to the AI. |
| **STOP-3** | A late answer from an AI can’t start anything again. A request that reaches a closed connection can’t take a new picture or replace the last reply. |
| **STOP-4** | Stop can’t undo a click that already reached an app, and TB doesn’t pretend that it can. |
| **STOP-5** | **Carry on** looks at the screen before resuming a request, because part of the work may be done already. If no words came through yet and the microphone is still on, the bar returns to **Listening** with the same microphone. A live conversation keeps none of your words, so the bar listens again there. It never repeats something you typed earlier. |
| **STOP-6** | On Windows, a key that doesn’t type anything and is already stuck down when you send a request or start listening doesn’t count as typing. That covers input method keys such as Hangul or Kanji, Caps Lock, F13 to F24, and media and volume keys. Pressing it again counts as keyboard use. Another key that stays down, such as Ctrl, still pauses, because it would change what TB types. The pause says so. |
| **STOP-7** | Opening the bar during work pauses it. A pending local search can’t go on to ask the AI, and a delayed app launch is cancelled. The next spoken request can give the keyboard back unless you typed in the bar. |

When the AI itself presses Escape, such as to close a search bar, that key goes to the app and never stops TB. For about 0.15 seconds, your own <kbd>Esc</kbd> goes there too. **Stop** always works.

On Linux, people can choose how much mouse movement counts, under **Settings → More**. TB can’t always tell there that you’ve started typing, so use Stop or click the bar. Where the system keeps <kbd>Esc</kbd> for itself, such as Hyprland, people use [their own stop shortcut](docs/linux.md).

On Windows, a remote desktop that fills the screen sends every key to the other computer, also <kbd>Esc</kbd> and TB’s shortcut. Windows tells TB nothing about those keys. The bar stays on top, and a click on it pauses. [The guide](docs/commands.md#your-mouse-and-tb) names the setting that keeps the keys on this computer.

**Code and tests.** `stop`, `cancel` and `finish` in [main.js](app/main.js), and [input-guard.js](app/input-guard.js) to notice that you’ve taken over. Tests: [input guard](test/input-guard.test.js), [Windows handover](test/windows-handover.test.js), [window lifecycle](test/window-lifecycle.test.js), and the [smoke test](scripts/smoke.js) in a real window.

## Pointing things out

Sometimes you want to be shown, not helped. Ask “Where do I turn on captions?” or say “Point to the Search button”, and TB marks it on your screen. You do the clicking.

| Mark | For |
| --- | --- |
| Pointer with a label | One button or place |
| Box | An area, such as a few rows |
| Underline | A word or a number |

If you name a button exactly, TB looks for it on your computer first. It can look beyond the short list it uses for numbers. If the search can’t finish or there isn’t exactly one match, your AI can help locate it. If you ask for something else too, as in “point to the Save button and click it”, your AI gets the whole request.

### Rules

| Rule | What must stay true |
| --- | --- |
| **MARK-1** | A mark never clicks, and you can click straight through it. |
| **MARK-2** | Marks go away after 7 seconds, with your next request or with Stop. |
| **MARK-3** | The local search needs one match. It can’t choose between two controls with the same name or assume the first is unique if it runs out of time or reaches a search limit. |
| **MARK-4** | A mark doesn’t cover what it points at. |

### Drawing

On Windows, TB can also draw. Say “Circle the total”, “Draw an arrow from here to the Export button” or “Sketch how these numbers compare”. It draws with thick blue lines, as if by hand, and the drawing stays while you look at it. Say or type “clear the drawing”, or press **Clear** in the bar.

| Drawing | For |
| --- | --- |
| Circle | One thing, such as a number |
| Arrow | How to get from one thing to another |
| Sketch | An idea in a few simple lines, such as two bars |

These are pictures on top of your screen. TB doesn’t draw inside another app, such as Paint. They aren’t in screenshots, recordings or a shared screen, so other people in a call don’t see them.

| Rule | What must stay true |
| --- | --- |
| **MARK-5** | A drawing takes no clicks and isn’t in any picture for an AI. It needs no question first, because it changes nothing. |
| **MARK-6** | It stays until you clear it, press Stop or close the bar. While it’s up, **Clear** is in the bar whenever TB isn’t working. |
| **MARK-7** | It never points at the wrong thing. If the page scrolls or its window moves, the drawing goes and TB offers to draw it again. It also goes before TB itself clicks, types, scrolls or opens something. |
| **MARK-8** | The next request that draws replaces it. “Also”, “too” or “add” keeps it. |
| **MARK-9** | If several things fit, the AI asks instead of guessing. The bar sends back only which answer you pressed. While TB listens, you say it. |

While TB listens or works, a drawing whose page moved goes without a message. A page that something other than you moves, such as a video or an autoscroll, isn’t noticed until you use the mouse or keyboard. The small AI that runs on this PC can’t draw.

### Screens

<table>
<tr>
<td align="center" width="33%"><img src="design/screens/mark-label.jpg" width="280" alt="Pointer"><br>Pointer<br><code>mark-label</code></td>
<td align="center" width="33%"><img src="design/screens/mark-box.jpg" width="280" alt="Box"><br>Box<br><code>mark-box</code></td>
<td align="center" width="33%"><img src="design/screens/mark-line.jpg" width="280" alt="Underline"><br>Underline<br><code>mark-line</code></td>
</tr>
<tr>
<td align="center" width="33%"><img src="design/screens/draw-circle.jpg" width="280" alt="Circle"><br>Circle<br><code>draw-circle</code></td>
<td align="center" width="33%"><img src="design/screens/draw-arrow.jpg" width="280" alt="Arrow"><br>Arrow<br><code>draw-arrow</code></td>
<td align="center" width="33%"><img src="design/screens/draw-sketch.jpg" width="280" alt="Sketch"><br>Sketch<br><code>draw-sketch</code></td>
</tr>
<tr>
<td align="center" width="33%"><img src="design/screens/draw-which.jpg" width="280" alt="Which one"><br>Which one<br><code>draw-which</code></td>
<td align="center" width="33%"><img src="design/screens/draw-moved.jpg" width="280" alt="The page moved"><br>The page moved<br><code>draw-moved</code></td>
</tr>
</table>

**Code and tests.** [overlay.js](app/overlay.js), [label.js](app/label.js) and [label.css](app/label.css) draw the marks. [drawing.js](app/drawing.js) checks a drawing and notices when it has to go, and [ink.js](app/ink.js) draws it. [map.js](app/controls/map.js) finds a button by its name. [pointing.js](app/pointing.js) and its [worker](app/label-worker.js) read text in a picture, on your computer. Tests: [drawing](test/drawing.test.js), [pointing pool](test/pointing-pool.test.js), [control guard](test/control-guard.test.js), and the [smoke test](scripts/smoke-draw.js) in real windows.

## Numbers

A way to click by voice without describing anything. Say “Show numbers” and the visible buttons TB recognizes in the target window get numbers. Say “Click 7”, check the picture and allow it. It doesn’t need an AI.

### Rules

| Rule | What must stay true |
| --- | --- |
| **NUM-1** | Up to 48 numbers, for 20 seconds. |
| **NUM-2** | A number is used once. After that, or if the window changes, ask for new ones. Hiding the numbers or asking for a new list cancels any earlier lookup or pending preview. |
| **NUM-3** | Clicking a number always asks first and shows which button it is. Speech can mishear a number. |
| **NUM-4** | A number that isn’t there is never guessed, and never passed on to an AI. **Try again** and **Carry on** keep a numbered selection local even after the numbers disappear. Without numbers on the screen, a request that names something, such as “Click three dots”, “Click one of the results” or “Click 10:30”, is no selection and goes to the AI. |
| **NUM-5** | Buttons with an unclear position are left out instead of getting a wrong number. |

### Screens

<table>
<tr>
<td align="center" width="33%"><img src="design/screens/mark-numbers.jpg" width="280" alt="Numbers"><br>Numbers<br><code>mark-numbers</code></td>
</tr>
</table>

**Code and tests.** [numbers.js](app/controls/numbers.js). Tests: [numbers](test/numbers.test.js).

## Workflows

For something you do every day. Save up to eight built-in commands under a name, then run them together. You can leave a gap for something that changes, such as what to search for.

```text
save workflow find-text ["find on page","type {{query}}"]
run workflow find-text with ferry tickets
```

Besides the built-in commands, a workflow can `wait`, `wait for` a button to appear, `expect` that it’s there, and `click` it by name. Control names can have up to 96 characters. TB checks fixed names when you save and values you fill in when you run the workflow.

Each run starts at the first step. If you’ve already advanced a page by hand, a check such as `expect Current page 1` can prevent a second click on **Next**. Choose a control unique to that page or check which tab is selected.

To start from a task, type `learn workflow find-text`, then ask TB to do the steps. The bar counts up to eight. Type `review workflow` to see and edit the proposed command. Enter saves the draft. **Stop**, Escape or `cancel workflow` discards it. If a step fails, can’t be verified or can’t be included, TB discards the whole draft. Learning ends after five idle minutes before review.

When all the page tabs stay visible, save `["expect selected Page 1","click Next","wait for selected Page 2"]`. Running this again from Page 2 stops before the click. Use `checked` or `unchecked` for a checkbox or switch, `selected` or `unselected` for a tab or radio button, and `expanded` or `collapsed` for a submenu. A missing state never means “off”. `expect named Selected photos` looks for the literal label.

### Rules

| Rule | What must stay true |
| --- | --- |
| **FLOW-1** | Workflows run on your computer and never go to an AI, not even a misspelled one. |
| **FLOW-2** | What you fill in is always treated as plain text. It can’t turn into a command. |
| **FLOW-3** | Clicks, typing and other sensitive steps ask every time, whatever you chose under **Ask before**. |
| **FLOW-4** | A step that names a control needs one match in a completed search. If a step fails, the rest is skipped. Steps that are done stay done. |
| **FLOW-5** | Saving and deleting only work by typing. Running and listing also work by voice. |
| **FLOW-6** | The steps are saved as plain text. What you fill in isn’t saved. |
| **FLOW-7** | Before input, including after approval, confirm that each required state still belongs to one matching control in the same window. On Windows a separate read-only helper repeats the named search during replay. A partial list cannot pass it. Preserve older saved labels literally. |
| **FLOW-8** | A sentence ending after a workflow name can be ignored. Preserve punctuation in typed values, and never turn a punctuation-only voice input after `with` into a different workflow name. |
| **FLOW-9** | Learning starts only from the bar. It keeps supported actions in memory as templates. Typed values and click targets become fresh inputs. It never records personal keystrokes, screen content, requests or replies. Editing is local, even when the command is incomplete. Only a separate, valid save can write a file. |

**Code and tests.** [Workflows](app/workflows.js) and [learning](app/workflow-learning.js) have [replay tests](test/workflows.test.js), [bar command tests](test/typed-command.test.js) and a [smoke test](scripts/smoke-workflows.js) in a real window. [How to write one](docs/commands.md#save-and-replay-a-workflow)

## Screenshots and recordings

`screenshot` copies the shared screen to the clipboard. With ChatGPT and local transcription, saying “Take a screenshot” keeps both the words and the image on your computer. On Windows, “start screen recording” and “stop screen recording” use the recorder that comes with Windows. On Mac and Linux, `record 5` records the screen for 5 seconds and saves a video in Movies, or in Videos on Windows and Linux.

### Rules

| Rule | What must stay true |
| --- | --- |
| **REC-1** | On Mac and Linux, a recording lasts 1 to 15 seconds and never has sound. |
| **REC-2** | On Mac and Linux, the bar shows red while it records. Red is kept for recording and deleting, so it always means something. |
| **REC-3** | If an AI wants to record, TB asks you first, unless you chose **Never**. If you asked for it yourself with the built-in command, it starts. |
| **REC-4** | Both stay on your computer. TB doesn’t upload them. |
| **REC-5** | On Windows, TB opens the Snipping Tool with Windows+Shift+R, marks the screen in use and presses its Start and Stop buttons, found by their internal names. The video goes to Videos, Screen Recordings. |
| **REC-6** | “With microphone” and “without microphone” set the recorder’s own switch before it starts. If Windows doesn’t let the Snipping Tool use the microphone, nothing is recorded and TB says where to allow it. TB never changes that setting. The switch can’t change during a recording. |
| **REC-7** | Starting or stopping a recording during other work doesn’t end that work. TB goes back to it, also to scrolling that goes on by itself. |

### Screens

<table>
<tr>
<td align="center" width="33%"><img src="design/screens/bar-recording.jpg" width="280" alt="Recording"><br>Recording<br><code>bar-recording</code></td>
</tr>
</table>

**Code and tests.** `copy_region` and `record` in [main.js](app/main.js), and the recorder in [bar.js](app/bar.js). Tests: [share](test/share.test.js), [smoke test](scripts/smoke.js).

## Command line

`tb-cli` runs a request from a terminal or a script, without the bar. It’s for people who automate things. For now it runs from the source code.

```sh
npm run cli -- "open the downloads folder"
```

### Rules

| Rule | What must stay true |
| --- | --- |
| **CLI-1** | It uses the same commands and the same checks as the app. Built-in commands still run when the CLI detects a custom gateway without a model. Explicit provider and model options are checked before any command runs. The CLI rejects workflows, numbered controls and commands for the app’s browser locally. You can still open your default browser. |
| **CLI-2** | It asks in your terminal, with a new four-digit code each time. No answer within 24 seconds means no. The question makes hidden characters visible, including line separators and Hangul fillers. A script can’t answer, so piping `yes` into it approves nothing. |
| **CLI-3** | Where it can’t ask or can’t tell which window is in front, it does nothing. It never types into the terminal that asks. On Linux you can answer over SSH from another computer. Then the window in front may get the text, unless it could show a terminal too. |
| **CLI-4** | Keys come from the environment. It never reads the ones saved in the app. |
| **CLI-5** | The built-in `type` command keeps spaces and tabs in the supplied text, including at the end. The videos folder is Movies on a Mac and Videos on Windows. On Linux the CLI reads the desktop’s folder names from `user-dirs.dirs`. A missing entry uses the usual English name. A configured path must point to an existing folder. |
| **CLI-6** | With `--json`, a provider selection error produces one error event on stdout before any action. In plain text mode the same error goes to stderr. |
| **CLI-7** | If PowerShell explicitly reports a security block while capturing the screen, the CLI explains the block without printing helper output or retrying capture. |
| **CLI-8** | When asked to scroll at a specific point, the CLI can correct a small positioning error. It checks the exact point again before scrolling once. Stop or a changed target prevents the scroll. |

On X11 it sends a picture of all your displays, not only the main one. There’s no voice, recording, numbers or workflows yet. Typing by an AI doesn’t work on a Mac or on Windows, and nothing that needs your approval works on Windows. [The full guide](docs/cli.md)

**Code and tests.** [tb-cli.js](bin/tb-cli.js) starts [cli.js](app/headless/cli.js), which uses [runner.js](app/headless/runner.js), [approve.js](app/headless/approve.js), [capture.js](app/headless/capture.js), [target.js](app/headless/target.js), [remote.js](app/headless/remote.js) and [open.js](app/headless/open.js). Tests: [CLI](test/headless-cli.test.js), [runner](test/headless-runner.test.js), [approve](test/headless-approve.test.js), [capture](test/headless-capture.test.js), [remote](test/headless-remote.test.js).

## Settings

Settings open inside the bar, one page at a time. If you move the bar to a shorter screen, open pages and replies adjust to fit. You can scroll to the last row and **Back** takes you to the row you left. If the screen size changes, only the list scrolls to keep that row in view. The command bar stays in reach. With Reduce Motion on, the new page appears in place immediately. There’s no Save button, except for your instructions. Changes count right away.

| Page | What you can change | Starts as |
| --- | --- | --- |
| **Your AI** | The account or key, the model, the speed with ChatGPT, live conversation | What you chose in setup |
| **Voice** | On or off, who hears you, listening when the bar opens | On, on your computer, listening. On Linux, the AI hears you if it can |
| **Ask before** | [When TB asks](#asking-first) | Only when it matters |
| **Access** | [Each permission](#permissions), and one test for all of them | |
| **Shortcut** | The keys that open TB | Ctrl + Space |
| **Show TB in** | Menu bar or tray, Dock or taskbar, or both | Both |
| **Open at login** | Whether it starts with your computer | Off |
| **More → What you can say** | Nothing. It’s a list to try | |
| **More → Instructions** | Up to 3,000 characters that go with every request | Empty |
| **More → Screen to share until you quit** | Which display TB sees, marks and records on Mac, Windows or X11 with multiple displays | The screen I’m using |
| **More → One window only** | Limit typed requests to one window on Mac, Windows or X11. Open the bar with the shortcut from that window and type `use this window` | Off |
| **More → Slower mouse** | Moves slowly, so you can follow along | Off |
| **More → Share button names** | Helps your AI find things. Names can include private text. Not shown for Gemini Live from Google AI Studio, which [never gets them](#seeing-the-screen) | Off |
| **More → Pause when I move the mouse** | How much movement counts, during a click and before it. Linux only | Easily |
| **More → Updates** | Automatic updates, and **Check now** | On |
| **More → Set up again** | Opens setup | |

### Rules

| Rule | What must stay true |
| --- | --- |
| **SET-1** | Every row shows its current value, so you don’t have to open it to find out. |
| **SET-2** | A good default is better than another setting. New settings need a reason. |
| **SET-3** | A setting that doesn’t do anything for you isn’t shown. |
| **SET-4** | Anything that changes who gets your voice, screen or words says so on the same page. |
| **SET-5** | An update never changes something you chose, unless it tells you. |
| **SET-6** | One window only remembers the restriction across restarts. Each new selection needs a typed command and a unique native window. Stop forgets the selection. A missing or ambiguous source, a move or a change of focus cannot authorize a display or another window. |

### Screens

<table>
<tr>
<td align="center" width="33%"><img src="design/screens/settings.jpg" width="280" alt="Settings"><br>Settings<br><code>settings</code></td>
<td align="center" width="33%"><img src="design/screens/settings-ai.jpg" width="280" alt="Your AI"><br>Your AI<br><code>settings-ai</code></td>
<td align="center" width="33%"><img src="design/screens/settings-ai-google.jpg" width="280" alt="Your AI with a Google key"><br>Your AI with a Google key<br><code>settings-ai-google</code></td>
</tr>
<tr>
<td align="center" width="33%"><img src="design/screens/settings-switch.jpg" width="280" alt="Switch AI"><br>Switch AI<br><code>settings-switch</code></td>
<td align="center" width="33%"><img src="design/screens/settings-more.jpg" width="280" alt="More"><br>More<br><code>settings-more</code></td>
<td align="center" width="33%"><img src="design/screens/settings-instructions.jpg" width="280" alt="Instructions"><br>Instructions<br><code>settings-instructions</code></td>
</tr>
<tr>
<td align="center" width="33%"><img src="design/screens/settings-shortcut.jpg" width="280" alt="Shortcut"><br>Shortcut<br><code>settings-shortcut</code></td>
<td align="center" width="33%"><img src="design/screens/settings-shortcut-record.jpg" width="280" alt="Shortcut: recording"><br>Shortcut: recording<br><code>settings-shortcut-record</code></td>
<td align="center" width="33%"><img src="design/screens/settings-shortcut-taken.jpg" width="280" alt="Shortcut: already used"><br>Shortcut: already used<br><code>settings-shortcut-taken</code></td>
</tr>
<tr>
<td align="center" width="33%"><img src="design/screens/win-settings.jpg" width="280" alt="Settings"><br>Settings<br><code>win-settings</code></td>
</tr>
<tr>
<td align="center" width="33%"><img src="design/screens/settings-window.jpg" width="280" alt="One window only"><br>One window only<br><code>settings-window</code></td>
</tr>
</table>

**Code and tests.** [Window selection](app/window-only.js) has [scope tests](test/window-only.test.js). [settings.js](app/settings.js) draws the pages. [bar.css](app/bar.css) shares the available height between the command bar and the open page. [options.js](app/options.js) checks each value before it’s saved. See the [setup](test/setup.test.js), [connections](test/connections.test.js), [language](test/i18n.test.js) and [display resize](scripts/smoke.js) tests.

## Menus, shortcut and login

TB lives where you’d look for it: in the menu bar and the Dock on a Mac, or in the tray and the taskbar on Windows. The menu says what’s going on and has the few things people open it for. If something needs you, that comes first.

The shortcut is Ctrl + Space. If that isn’t free, TB tries Alt + Space and then Ctrl + Alt + Space. On GNOME with Wayland, Hyprland, niri and Sway, people set the shortcut [in their desktop](docs/linux.md).

### Rules

| Rule | What must stay true |
| --- | --- |
| **HOME-1** | The menu only shows what works right now. While TB is busy, **Stop** is at the top. If the menu window closes or its contents crash, the next click recreates it with the current choices. A late error from the old menu can’t open another one. |
| **HOME-2** | If something is off, the way to fix it comes first. |
| **HOME-3** | Back, Escape, Cancel, Close and a failed save keep the previous shortcut working. If another app takes those keys while you’re recording, Settings shows **Not set**. TB warns you about keys already in use. Shift as the only modifier works with F1 through F24, so typing a capital letter won’t open the bar. |
| **HOME-4** | Opening at login is your choice. TB then waits quietly: no bar, no microphone, no sharing. |
| **HOME-5** | **Quit TB** really quits, including its speech and AI programs. |
| **HOME-6** | There’s only ever one TB running. Opening it again brings back the bar. |
| **HOME-7** | On Mac, **Dock** and **Both** show the full TB app icon at launch and after opening a window. **Menu bar** hides it. If the Dock can’t appear, the menu stays available. |

### Screens

<table>
<tr>
<td align="center" width="33%"><img src="design/screens/menu-mac.jpg" width="280" alt="Menu bar menu"><br>Menu bar menu<br><code>menu-mac</code></td>
<td align="center" width="33%"><img src="design/screens/menu-dock.jpg" width="280" alt="Dock menu"><br>Dock menu<br><code>menu-dock</code></td>
<td align="center" width="33%"><img src="design/screens/menu-working.jpg" width="280" alt="Menu while working"><br>Menu while working<br><code>menu-working</code></td>
</tr>
<tr>
<td align="center" width="33%"><img src="design/screens/menu-mic-off.jpg" width="280" alt="Menu with the microphone off"><br>Menu with the microphone off<br><code>menu-mic-off</code></td>
<td align="center" width="33%"><img src="design/screens/menu-tray.jpg" width="280" alt="Windows tray menu"><br>Windows tray menu<br><code>menu-tray</code></td>
<td align="center" width="33%"><img src="design/screens/menu-taskbar.jpg" width="280" alt="Windows taskbar menu"><br>Windows taskbar menu<br><code>menu-taskbar</code></td>
</tr>
</table>

**Code and tests.** [presence.js](app/presence.js) and [menu.js](app/menu.js) for the menus, [hotkey.js](app/hotkey.js) for the shortcut, [login.js](app/login.js) for opening at login. Tests: [presence](test/presence.test.js), [setup](test/setup.test.js), [login](test/login.test.js).

## When something is off

Things go wrong: the internet drops, a key expires, a plan runs out. TB says what happened, what still works and what to do next, in normal words.

| What happened | What TB offers |
| --- | --- |
| The microphone is off | Turn it on. Typing still works |
| The selected ChatGPT model can’t hear speech | Open Voice settings to turn on local transcription, or type instead |
| There’s no internet | Try again. Built-in commands still work |
| The company didn’t accept your key | Paste a new one |
| You reached your plan’s limit | Use another AI |
| ChatGPT signed you out | Sign in |
| Your Codex is too old for the ChatGPT model | Let TB add its own copy |
| The AI’s service fails or never answers, or ChatGPT’s connector stops during a request | Try again, or use another AI. It isn’t shown as a problem with your internet, key or sign-in |
| Your server doesn’t answer, or answers with an error of its own | Try again, or use another AI |
| Voice stopped or couldn’t start | Try again, or type |
| The speech server you run yourself drops the connection before it answers | Restart it, then try again |
| The model on your computer stopped | Try again, or use another AI |
| The AI sent something TB can’t use | Try again, or use another AI |
| A step isn’t possible, such as opening an app TB doesn’t know | Say it another way, or use another AI |
| TB couldn’t see your screen | Try again. It isn’t shown as a problem with your AI or the internet |
| A click changed nothing | Look again |
| Windows blocked part or all of a step | Check the result and finish the step before you choose **Carry on** |

### Rules

| Rule | What must stay true |
| --- | --- |
| **FIX-1** | Never a dead end. Every problem offers a next step. If Ollama’s model can’t see pictures, TB asks you to choose one that can. If Ollama or Studio takes more than two minutes, it suggests a smaller model or a shorter request. |
| **FIX-2** | No error codes. Name the company or the thing, then the way out. If the local model can’t start, the steps help you with that model. A failed download has its own recovery steps. If a reply contains an error instead of an answer, TB keeps the service’s raw reply private. If the AI sends steps that TB can’t run, people don’t get the technical reason either. |
| **FIX-3** | Messages and logs never contain a key. |
| **FIX-4** | TB offers another AI. It never switches for you. When Google explicitly declines Gemini because of your location, both setup and live voice explain why. You can choose another AI. |

### Screens

<table>
<tr>
<td align="center" width="33%"><img src="design/screens/off-offline.jpg" width="280" alt="Offline"><br>Offline<br><code>off-offline</code></td>
<td align="center" width="33%"><img src="design/screens/off-key.jpg" width="280" alt="Key not accepted"><br>Key not accepted<br><code>off-key</code></td>
<td align="center" width="33%"><img src="design/screens/off-limit.jpg" width="280" alt="Plan limit reached"><br>Plan limit reached<br><code>off-limit</code></td>
</tr>
<tr>
<td align="center" width="33%"><img src="design/screens/off-signed-out.jpg" width="280" alt="Signed out"><br>Signed out<br><code>off-signed-out</code></td>
<td align="center" width="33%"><img src="design/screens/off-server.jpg" width="280" alt="Server not answering"><br>Server not answering<br><code>off-server</code></td>
<td align="center" width="33%"><img src="design/screens/off-signin.jpg" width="280" alt="Closed the sign-in"><br>Closed the sign-in<br><code>off-signin</code></td>
</tr>
<tr>
<td align="center" width="33%"><img src="design/screens/off-old-connector.jpg" width="280" alt="ChatGPT connector too old"><br>ChatGPT connector too old<br><code>off-old-connector</code></td>
<td align="center" width="33%"><img src="design/screens/off-answer.jpg" width="280" alt="The AI’s answer can’t be used"><br>The AI’s answer can’t be used<br><code>off-answer</code></td>
</tr>
</table>

**Code and tests.** [trouble.js](app/trouble.js) has every message and its buttons. Tests: [setup](test/setup.test.js), [i18n](test/i18n.test.js).

## Updates

TB keeps itself up to date. Once a day it asks GitHub whether there’s a new version, downloads it in the background and installs it when you quit.

### Rules

| Rule | What must stay true |
| --- | --- |
| **UPD-1** | Before the very first check, TB tells you that it will contact GitHub, and lets you turn it off. |
| **UPD-2** | It never restarts by itself. |
| **UPD-3** | An update is checked before it’s installed. On a Mac and on Windows, it must also be signed by the same publisher. |
| **UPD-4** | The check contains nothing about you, your settings or what you do. GitHub sees your IP address, as any website does. |
| **UPD-5** | A copy that can’t replace itself, such as the Windows ZIP, offers a release link during both manual and daily checks. |
| **UPD-6** | If the daily check fails, TB doesn’t bother you. It tries again later. |
| **UPD-7** | Leaving an update notice for Settings or another request dismisses it. It never starts a download or restart, and the next manual or daily check can run. |

### Screens

<table>
<tr>
<td align="center" width="33%"><img src="design/screens/update-daily.jpg" width="280" alt="Automatic updates"><br>Automatic updates<br><code>update-daily</code></td>
<td align="center" width="33%"><img src="design/screens/update-getting.jpg" width="280" alt="Downloading"><br>Downloading<br><code>update-getting</code></td>
<td align="center" width="33%"><img src="design/screens/update-ready.jpg" width="280" alt="Ready to restart"><br>Ready to restart<br><code>update-ready</code></td>
</tr>
<tr>
<td align="center" width="33%"><img src="design/screens/update-manual.jpg" width="280" alt="Can’t update itself"><br>Can’t update itself<br><code>update-manual</code></td>
<td align="center" width="33%"><img src="design/screens/update-asks-less.jpg" width="280" alt="Fewer questions"><br>Fewer questions<br><code>update-asks-less</code></td>
<td align="center" width="33%"><img src="design/screens/settings-updates.jpg" width="280" alt="Updates"><br>Updates<br><code>settings-updates</code></td>
</tr>
</table>

**Code and tests.** [updates.js](app/updates.js). Tests: [updates](test/updates.test.js).

## Language

TB is in English: the app, the built-in commands, what it hears and what it answers. You can still ask it to write or translate text in another language, and it can type any characters.

### Rules

| Rule | What must stay true |
| --- | --- |
| **LANG-1** | Every text the app shows goes through one place, including tooltips, screen reader labels and permission messages. Nothing is written straight into a screen. |
| **LANG-2** | There’s room for long text, and a label or a reply in a language that reads from right to left is shown correctly. |
| **LANG-3** | There’s no language to choose. A language saved by an older version is ignored. |

**Code and tests.** [i18n.js](app/i18n.js) fills in the values, and [languages.js](app/languages.js) has what the AI is told. Tests: [i18n](test/i18n.test.js), [languages](test/languages.test.js).

## Privacy and data

[SECURITY.md](SECURITY.md) has every detail. This is the short version.

### What leaves your computer

| You use | Who gets something | What |
| --- | --- | --- |
| Built-in commands, numbers and workflows | Nobody | |
| Separate browser window | The site you opened | HTTPS requests and what you enter on that site. A later screen share can show this window. |
| The private AI on this computer | Nobody | |
| ChatGPT | OpenAI | Your words and pictures of your screen. Your voice only if local transcription is off and the model accepts audio |
| An API key | That company, and for OpenRouter, Vercel and TrustedRouter also the company behind the model | Your words, the recent conversation and pictures of your screen |
| A live conversation | That company, and for OpenRouter also Google | Your voice and your screen, until you stop |
| Your own server | That server | Your words, the recent conversation and pictures of your screen |
| Downloads and updates | Hugging Face, npm or GitHub | Your IP address |

### What stays on your computer

TB keeps these in its own folder.

| File | What’s in it |
| --- | --- |
| `preferences.json` | Your settings and instructions as plain text, and your keys, encrypted. Changes are written to a private temporary file in the same folder, and flushed to the disk, before replacing the saved copy. A failed write or a power cut leaves the previous or the new settings intact. |
| `pauses.json` | Why TB paused or failed the last five times, to find a problem on your own computer: the kind of step, which checks said no, how much of the picture differed and which program was in front. It also has when the AI looked or took a close-up and when it had to correct a plan, what kind of thing a button’s name says, such as send or stop, and whether the screen changed. For a failure, TB’s own short reason. No names, words, pictures or addresses. It’s never sent anywhere, and you can delete it. |
| `workflows.json` | Your workflows, as plain text |
| `models/` | The private AI, if you downloaded it |
| `connector/` | Codex and its desktop tool host for ChatGPT. If an older copy lacks the host, choose ChatGPT in setup to add it from the verified package. |
| `gnome-session` | A token for the screen and remote control you let GNOME remember |

### Rules

| Rule | What must stay true |
| --- | --- |
| **DATA-1** | TB doesn’t collect anything about how you use it. |
| **DATA-2** | Saved keys stay in the main part of the app. Its windows can’t read them back, and apps that TB opens don’t get them. |
| **DATA-3** | A new place that data goes to, a new permission or a new saved value is explained in SECURITY.md in the same change. |
| **DATA-4** | The speech and AI programs inside the app only listen on your own computer, at a secret address. |
| **DATA-5** | TB’s windows can’t open other pages, and have no more access than they need. |

**Code and tests.** [providers.js](app/providers.js), [preload.js](app/preload.js), [setup-preload.js](app/setup-preload.js), [menu-preload.js](app/menu-preload.js) and [review-preload.js](app/controls/review-preload.js). Tests: [preload](test/preload.test.js), [provider environment](test/provider-environment.test.js), [Codex environment](test/codex-environment.test.js).

## Windows, Mac and Linux

| | Mac | Windows | Linux |
| --- | --- | --- | --- |
| Download | Apple Silicon | x64 | x64 |
| Comes as | Installer (DMG) or ZIP | Installer or ZIP | AppImage or archive |
| Signed | Yes, and checked by Apple | Yes | No, use the checksums |
| Sends clicks and keys with | macOS itself | Windows itself | `xdotool` on X11, `wlrctl` and `wtype` on Hyprland, the system’s portal on GNOME |
| Reads button names with | Accessibility | UI Automation | AT-SPI, on X11 |

On Windows, a small signed program inside TB reads and presses other apps’ buttons. It’s ready when the app is, so nothing has to be put together on the person’s computer first.

The published Windows download is x64, and Windows on ARM runs it too. Speech and the private AI would be several times slower that way, so the download carries both programs for ARM as well. If a processor can’t run them, TB uses the x64 ones. The x64 package also keeps its second speech program for older PCs.

The [Windows ARM check](.github/workflows/windows-arm.yml) builds a separate development package on Windows 11 ARM. It checks the processor type of the app, input library and both local servers before testing speech and a question about a sample picture. It does not publish an installer.

**Linux isn’t one system.** What works depends on the desktop:

| Desktop | What works |
| --- | --- |
| X11 | Everything that Linux has |
| Hyprland and Omarchy | TB starts its windows on X11, while native Wayland tools handle input and capture. One display. No numbers, and people set their own shortcuts |
| GNOME with Wayland | TB starts its windows on X11 and uses the system portal for sharing. It reads the picture and the pointer’s place straight from PipeWire, which GNOME shares them with. The AppImage starts its replacement before exiting so the app can open after the first mount goes away. GNOME asks before sharing and shows an indicator. No numbers |
| niri and Sway | An experiment with four commands: `scroll`, `screenshot`, `open` and `label` |
| Others with Wayland, such as KDE Plasma and COSMIC | Not supported yet. A request that would pause there says so instead, because **Carry on** would only lead to the same pause again. If the login screen offers an X11 session, that works |

On X11, GNOME’s newer apps, such as Files, Text Editor and Calculator, only say where things are inside their own window. TB asks X11 where that window is, so it looks in the right place. The older Text Editor in Ubuntu 22.04 can’t say what’s at a point, so its buttons have no names, and TB clicks what it sees in the picture.

[How to set up each Linux desktop](docs/linux.md)

**Code and tests.** [native.js](app/native.js), [linux.js](app/linux.js) with [its connection to X11](app/x11.js) and [the keys it borrows](app/x11-keys.js), [gnome.js](app/gnome.js) with [its helper](app/gnome-portal.py) and [the screen it reads](app/pipewire.py), and [wayland.js](app/wayland.js) for niri and Sway. Tests: [Linux](test/linux.test.js), [X11 keys](test/x11-keys.test.js), [GNOME](test/gnome.test.js), [Wayland](test/wayland.test.js), [Windows keys](test/windows-extended-keys.test.js).

## How the app is put together

TB is an [Electron](https://www.electronjs.org) app in plain JavaScript. There’s no framework and no build step for the code. One main process decides and acts. The windows only show things and report what you pressed.

```mermaid
flowchart LR
  subgraph W["Windows. They show and report"]
    bar["Bar and settings"]
    review["Question"]
    overlay["Marks and pointer"]
    setup["Setup and practice"]
    menu["Menu"]
  end
  subgraph M["Main process. It decides and acts"]
    main["main.js"]
    commands["Commands"]
    guard["Checks and questions"]
    client["The AI you chose"]
  end
  subgraph C["Your computer"]
    driver["Mouse, keyboard, screen"]
    whisper["Speech program"]
    model["Private AI"]
  end
  bar <--> main
  setup <--> main
  menu <--> main
  main --> overlay
  main --> commands
  main --> guard
  guard <--> review
  guard --> driver
  main <--> client
  client <--> whisper
  client <--> model
  client <-->|"if you chose one online"| cloud["OpenAI, Google and others"]
```

**One idea to know: the epoch.** [main.js](app/main.js) has a number called `epoch`. Every Stop and every new request raises it. Work that takes time remembers the number it started with, and checks it again before doing anything. If it’s different, the work is out of date and ends there. That’s how Stop really stops things.

### The files

| Part | Files |
| --- | --- |
| Where everything comes together | [main.js](app/main.js) |
| Understanding a request | [commands.js](app/commands.js), [shortcuts.js](app/shortcuts.js), [languages.js](app/languages.js), [conversation.js](app/conversation.js), [workflows.js](app/workflows.js) |
| Checks, questions and numbers | Everything in [app/controls](app/controls) |
| Mouse, keyboard and screen | [native.js](app/native.js), [pointer.js](app/pointer.js), [input-guard.js](app/input-guard.js), [paste.js](app/paste.js), [share.js](app/share.js), [linux.js](app/linux.js), [gnome.js](app/gnome.js), [wayland.js](app/wayland.js), [windows-apps.js](app/windows-apps.js), [start-apps.js](app/start-apps.js), [open-windows.js](app/open-windows.js), [which-window.js](app/which-window.js) |
| Voice | [audio.js](app/audio.js), [speech.js](app/speech.js), [whisper.js](app/whisper.js), [voices.js](app/voices.js), [voice-cloud.js](app/voice-cloud.js), [voice-model.js](app/voice-model.js), [voice-worker.js](app/voice-worker.js), [local-services.js](app/local-services.js) |
| Choosing an AI | [ai.js](app/ai.js), [providers.js](app/providers.js), [connections.js](app/connections.js), [connector.js](app/connector.js), [on-device.js](app/on-device.js), [download.js](app/download.js), [certificates.js](app/certificates.js), [proxy.js](app/proxy.js), [gateway-url.js](app/gateway-url.js) |
| ChatGPT | [codex.js](app/codex.js) |
| API keys and your own server | [chat-completions.js](app/chat-completions.js) and [chat-stream.js](app/chat-stream.js) are shared. Then [openai.js](app/openai.js), also for Google without live, [openrouter.js](app/openrouter.js), [vercel.js](app/vercel.js), also for your own server, [deepseek.js](app/deepseek.js), [trustedrouter.js](app/trustedrouter.js), [puku.js](app/puku.js), also for a Puku plan |
| Live conversations | [gemini.js](app/gemini.js), [gemini-wire.js](app/gemini-wire.js), [realtime.js](app/realtime.js), [minicpm.js](app/minicpm.js) |
| Private AI, Ollama and Studio | [local-vision.js](app/local-vision.js) |
| Windows | [bar.js](app/bar.js), [settings.js](app/settings.js), [setup-window.js](app/setup-window.js), [setup.js](app/setup.js), [coach.js](app/coach.js), [helper.js](app/helper.js), [menu.js](app/menu.js), [overlay.js](app/overlay.js), [label.js](app/label.js) |
| The bridge between windows and main | [preload.js](app/preload.js), [setup-preload.js](app/setup-preload.js), [menu-preload.js](app/menu-preload.js), [review-preload.js](app/controls/review-preload.js) |
| Looks | [tokens.css](app/tokens.css), [ui.css](app/ui.css), [ui.js](app/ui.js), [wave.js](app/wave.js), [sky.js](app/sky.js), [examples.js](app/examples.js) |
| Living on your computer | [presence.js](app/presence.js), [hotkey.js](app/hotkey.js), [login.js](app/login.js), [permissions.js](app/permissions.js), [updates.js](app/updates.js), [visibility.js](app/visibility.js), [bar-bounds.js](app/bar-bounds.js), [options.js](app/options.js), [trouble.js](app/trouble.js), [i18n.js](app/i18n.js) |
| Saving files safely | [save-file.js](app/save-file.js) |
| Command line | Everything in [app/headless](app/headless) |

## Testing and releasing

| Check | What it does | When |
| --- | --- | --- |
| `npm run check` | Formatting and all automated tests, with pretend desktops and pretend AIs | Every code change |
| `npm run smoke` | Opens real TB windows with simulated displays. Checks screen selection, delayed capture and Stop with [two screens](scripts/screen-fixture.js). Doesn’t contact an AI | Anything people see, or that touches the desktop |
| `npm run smoke:browser` | Waits for the local page to render. Checks isolation, named controls, missing previews, refusal, page changes, Stop and cleanup | Each desktop CI run |
| `npm run bench:scroll` | [Scroll made-up pages](docs/desktop-benchmarks.md#scrolling) in a hidden window. Real scrolls must be noticed, and nothing else may count as one | Each desktop CI run |
| [X11 screen check](scripts/x11-capture.js) | Open and release a stream twice and verify that both colored panels swap sides on a fresh 1920 × 1200 virtual display | Trusted builds on GitHub-hosted Linux |
| [Windows input checks](scripts/windows-readback.js) | Verify one native click at the center of a local button, wheel movement, arrow events and typed text in temporary Chromium windows. A window change or cancellation must stop typing. | Trusted pull requests and pushes to main on GitHub-hosted Windows |
| [Spoken requests](scripts/spoken-window.js) | The real app with real clicks, keys and pictures of the screen, and a pretend microphone, speech server and AI. Someone speaks, clicks the bar at every moment, moves the mouse, or takes over in another window. The text must land in the right window, or nowhere. With a second display, also requests on that one | Trusted pull requests and pushes to main, on GitHub-hosted Mac, Windows and Linux, and with two pretend displays on Linux |
| `npm run bench:desktop` and `npm run bench:desktop:window` | [Verify task outcomes](docs/desktop-benchmarks.md) in memory and in a hidden Electron window, counting wrong actions and false pauses | Each desktop CI run |
| `npm run test:voice` | [How well it hears spoken requests](docs/fast-voice.md) in a quiet and a noisy room, and what interrupts it. Needs the built speech server and a Mac’s voices | Changes to voice |
| `npm run test:understanding` | [How well a real AI carries out everyday tasks](docs/desktop-benchmarks.md#everyday-tasks-with-a-real-ai) in stand-in apps. Uses your ChatGPT plan | Changes to what the AI is told, run by hand |
| `npm run audit:deps` | Checks the packages we depend on | Changes to packages |
| `npm run pack` | Builds the app on your computer, as **TB Dev** | Changes to packaging |

Every pull request runs these on Mac, Windows and Linux. The same job builds the app and, on Mac and Windows, tries the packaged speech and AI programs. A build command that exits unsuccessfully or is killed must fail the build. The [daily report test](docs/desktop-benchmarks.md#daily-report) sends synthetic speech through Whisper and checks the resulting draft in a hidden editor. Linux builds the same pinned speech server for this test only. Linux downloads still require a separate local speech server for transcription.

What automated tests can’t tell us is how TB feels on a real computer: your microphone, your display, your apps. That’s why a report such as “I tried this on Windows 11 and it worked” is so useful.

For a release, the Mac and Windows downloads are signed, the Mac one is also checked by Apple, and [a separate job](.github/workflows/verify-downloads.yml) downloads what was published and checks it. On the official hosted desktops, the checks compare the downloaded app code and assets with the release source and verify startup. The [release task test](scripts/test-release.sh) runs the hidden editor scenario with the downloaded speech server on Mac and Windows and a separate test server on Linux. Only [the maintainer](GOVERNANCE.md) publishes releases. [Every step](CONTRIBUTING.md#package-a-build)

The [Windows launch check](scripts/test-windows-launch.ps1) uses a fresh temporary profile for each copy. If a helper still has a file open after the app exits, the check gives it up to five seconds to release the file. A profile that can’t be removed fails the check.

## What isn’t done yet

Things we know about. [The roadmap](ROADMAP.md) says what comes next, and [the open issues](https://github.com/asifff113/The-Boss/issues) have the bugs.

| Gap | Where |
| --- | --- |
| Speech isn’t in the Linux download | [Voice](#voice) |
| The 0.9 look needs a try on real Windows and Linux desktops | [Setup](#setup) |
| We need a result from Windows 11 with Smart App Control on | [Windows](#windows-mac-and-linux) |
| On Windows, the private AI runs on the processor only. With two processor cores, an answer takes about 70 seconds, or 30 with a smaller picture | [Your AI](#your-ai) |
| On Windows and Linux, the ChatGPT connector arrives on a new computer and starts. Signing in with it needs a try there | [Your AI](#your-ai) |
| The tile you drag into System Settings stays at the bottom of the screen. It should follow the window | [Permissions](#permissions) |
| The cursor and highlight ring from the design aren’t built. The pointer mark does both jobs | [Pointing things out](#pointing-things-out) |
| Numbers, and finding a button by its name, don’t work on Wayland | [Numbers](#numbers) |
| TB sees just one display at a time, and needs a new picture for a window on another one. GNOME shares the display picked in its dialog. Hyprland needs a single one | [Seeing the screen](#seeing-the-screen) |

## Your first day

1. **Use it.** [Download TB](README.md#download), go through setup and do the three practice tasks. Then try “Show numbers”, and press Stop in the middle of something.
2. **Read [what happens when you ask for something](#what-happens-when-you-ask-for-something)** and [asking first](#asking-first). Those two explain most decisions in the code.
3. **Look through [every screen](design/SCREENS.md)**, or open [the prototype](design/prototype.html) in your browser and click around.
4. **Run it yourself.** You need Node.js 24. [CONTRIBUTING.md](CONTRIBUTING.md#run-a-local-copy) has the commands.
5. **Follow one request through the code.** Start at `run` in [main.js](app/main.js) with “scroll down”, then with something only an AI can do.
6. **Read [the security page](SECURITY.md)** before you change anything that clicks, types, asks or sends.
7. **Pick a focused change.** Start with a reproducible bug or an improvement from the [roadmap](ROADMAP.md).

## Words we use

| Word | What we mean |
| --- | --- |
| Bar | The small strip where you talk or type to TB |
| Built-in command | A request TB understands without an AI |
| Batch | The 1 to 8 steps an AI sends at once |
| Step or action | One thing TB does, such as a click |
| Question, review or approval | The window that asks before something that matters. The code says review |
| Mark | A label, box or line on your screen. It never clicks |
| Drawing | A circle, arrow or sketch that stays on your screen until you clear it |
| Overlay | The see-through window that marks are drawn in |
| Control | A button, link, tab or similar that TB knows by name |
| Frame | One picture of the screen |
| Live conversation | An AI that hears you directly and follows along |
| Connection or provider | The AI you chose, and how TB reaches it. The code says both |
| Connector | OpenAI’s Codex program, which handles signing in with ChatGPT |
| Driver | The code that sends clicks and keys on one system |
| Takeover | You open the bar or use an input the task needs, so TB pauses |

## Keeping this guide true

A guide like this is only useful if you can trust it, so it changes together with the app.

- **You changed how something behaves?** Update its rule and table here in the same pull request.
- **You built something new?** Give it a section with the same parts, a row in [everything at a glance](#everything-at-a-glance) and its files in [the list](#the-files).
- **You fixed a gap?** Remove it from [what isn’t done yet](#what-isnt-done-yet).
- **You found something here that isn’t true?** That’s a bug, either in the guide or in the app. [Tell us](https://github.com/asifff113/The-Boss/issues/new?template=bug.yml).

`npm run check` makes sure that every screen is in this guide, that every link to a file works and that no two rules share a name. It can’t tell whether a sentence is still right. That’s up to us.
