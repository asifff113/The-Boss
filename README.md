# TB

**TB is a free AI desktop agent for macOS, Windows and Linux.** Tell it what to do by voice or text. It can open apps, point to buttons, click, scroll and type across windows. Sign in with ChatGPT, use your own API key, or [keep everything on your computer](docs/local.md). Voice works as soon as you install it on Mac and Windows.

**[Download TB](#download)** · [Watch the walkthrough](#see-tb-in-action) · [Quick start](#quick-start) · [FAQ](#frequently-asked-questions)

[Community discussions](https://github.com/asifff113/The-Boss/discussions) · [Roadmap](ROADMAP.md) · [Product guide](PRODUCT.md) · [Contributing](CONTRIBUTING.md) · [Security and privacy](SECURITY.md)

<p align="center">
  <a href="#see-tb-in-action"><img src="docs/social.png" width="800" alt="The TB command bar above a sample monthly budget, with the question Where did I go over budget?"></a>
</p>

<p align="center">
  <a href="https://github.com/asifff113/The-Boss/actions/workflows/ci.yml"><img alt="Build and test" src="https://github.com/asifff113/The-Boss/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/asifff113/The-Boss/releases"><img alt="GitHub release" src="https://img.shields.io/github/v/release/asifff113/The-Boss?color=2768ed&amp;label=download"></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-1767d6"></a>
  <a href="docs/linux.md"><img alt="Omarchy setup" src="https://img.shields.io/badge/Omarchy-Hyprland-165d74"></a>
</p>

## Download

**[Find published installers and checksums on GitHub Releases](https://github.com/asifff113/The-Boss/releases)** · [Build from source](#build-from-source)

| Desktop | What to look for | First launch |
| --- | --- | --- |
| Windows · x64 | Setup EXE or ZIP | Run Setup. For the ZIP, extract the whole folder and open `TB.exe`. |
| macOS · Apple Silicon | DMG or ZIP | Open the DMG and drag TB to Applications. |
| Linux · x64 | AppImage or tar.gz | Install the [desktop tools](docs/linux.md) and make the AppImage executable. For the archive, extract it and run `./tb`. |

**Updating from 0.8.0 or earlier?** Your AI, keys and settings stay. The app looks different and setup is new, so you may want to run **Settings → More → Set up again**. Leave Smart App Control enabled on Windows.

**Try it without an account or API key.** When setup asks you to choose an AI, press **Decide later** and finish. Type `label Hello` in the bar and press Enter. A label appears on your screen. Next, type `open downloads` to open your Downloads folder. Both commands run on your computer.

**Voice is included on Mac and Windows.** Setup asks for your microphone and tries it with you. By default, speech becomes text on your computer. With a live conversation, your voice goes to the AI you chose. **Settings → Voice** shows who hears you, so check it before you speak. If you said no to the microphone, open **Settings → Access → Microphone**. On Linux, [add Whisper yourself](docs/local.md#add-voice-with-whisper) or let an AI that understands speech hear you.

**Using Omarchy?** Follow the [Hyprland guide](docs/linux.md) to float the bar and bind shortcuts to show and stop it. Use one active display on Hyprland. X11 uses `xdotool`.

**Using GNOME on Wayland?** [Set up the desktop portal](docs/linux.md#gnome-on-wayland). Approve GNOME’s permission dialog when it opens.

**Using niri or Sway?** Try the [experimental mode](docs/linux.md#niri-and-sway) for `scroll`, `screenshot`, `open` and `label` on one active display. Keyboard commands, voice and model requests are disabled.

### Updates

TB keeps itself up to date. Once a day, it gets new versions from GitHub in the background, about 130 to 190 MB each, and installs them when you quit. If you’d rather not wait, press **Restart** when the bar says an update is ready. It never restarts by itself. Before the first check, a message tells you about this and lets you turn it off. You can change it under **Settings → More → Updates**, or choose **Check for updates** there or in the menu bar or tray.

On 0.9.0 or earlier, choose **Check for updates** once to get this. If you’re on Windows 0.6.0, quit TB from the tray and run the latest installer once.

Keep the AppImage in a folder you can write to. The Windows ZIP, the Linux archive and an app that runs from the disk image can’t replace themselves, so TB shows you a link to the new version.

## Quick start

Open TB and follow setup. It tries your microphone, helps you choose an AI, turns on what your computer needs to allow and lets you practice three short requests.

| Choose | What it means |
| --- | --- |
| **Use ChatGPT** | Sign in with the account you have. Requests count toward your plan. Best for most people. |
| **Use Claude** | Uses your Claude plan through [Claude Code](https://code.claude.com/docs/en/setup). On Windows, setup has buttons to install it and sign in. Elsewhere, install it and run `claude auth login` once. Text and screenshots go to Anthropic. |
| **Use Gemini** | Uses your Google plan through the [Antigravity CLI](https://antigravity.google/docs/cli). On Windows, setup has buttons to install it and sign in. Elsewhere, install it and run `agy login` once. Text and screenshots go to Google. |
| **Use Puku** | Uses your Puku plan through the [Puku CLI](https://puku.sh/docs/puku-cli/installation), which needs [Node.js](https://nodejs.org) 20 or later. On Windows, setup has buttons to install it and sign in. Elsewhere, install it and run `puku-cli auth login` once. Text and screenshots go to Puku. |
| **Keep it on this Mac** or **this PC** | Private and free after one 1.9 GB download. Nothing you say or show leaves your computer. On Mac and Windows. |
| **Use an API key** | Paste a key from OpenAI, Google, OpenRouter, Vercel, DeepSeek, TrustedRouter or Puku. TB recognizes whose it is. You pay that company. |
| **Connect your own server** | Enter the address of Ollama, MonstarX Studio, LM Studio, vLLM, Azure OpenAI or anything else that speaks the OpenAI API. |

[More about each one](#choose-a-connection) · [Costs](#what-does-it-cost) · [Screenshots](#inside-tb) · [What each company receives](SECURITY.md#what-leaves-your-computer)

Press <kbd>Ctrl</kbd> + <kbd>Space</kbd> (<kbd>⌃</kbd> <kbd>Space</kbd> on a Mac) or choose **Ask TB** from the menu bar or tray. Press the microphone to give one command. TB closes it when you finish speaking. To give another instruction while it works, press the microphone again. You can also hold it and release when you finish speaking. Typing in the bar ends the current spoken command. Drag the bar to move it. Point at it to see the settings button. If another app already uses the shortcut, press a new one under **Settings → Shortcut**.

For hands-free commands, turn on **Settings → Voice → Listen for “Hey TB”**. This is off by default. Say **“Hey TB”** followed by one command, or say both together. TB checks for the phrase on this computer. Conversation without it leaves the current task alone. **Stop** or hiding the bar turns the listener off until you reopen the bar.

On Windows, long tasks can continue across model round limits while TB has recent verified progress in the same window. Type **Pause** and use **Carry on** to resume when you’re ready. When you reopen TB after quitting, it can offer to recover unfinished work. A task with an uncertain result waits for you to check it.

With several displays, TB works on the one you’re using. To keep it on one, choose **Settings → More → Screen to share until you quit**. You can [keep typing in another app](docs/commands.md#your-mouse-and-tb) while TB reads the screen or presses a supported button.

To have TB ready when you sign in, turn on **Settings → Open at login**. It starts quietly and waits for the shortcut. Starting at login doesn’t turn on the microphone or screen sharing, and TB doesn’t listen until you open the bar. To close it completely, choose **Quit TB** in the menu bar or tray.

After quitting, open TB from the Windows Start menu or the Mac Applications folder. On Linux, set up a [launcher shortcut](docs/linux.md#4-open-tb-from-a-launcher). The [Omarchy shortcuts](docs/linux.md#3-set-up-shortcuts-on-omarchy) let you start TB with **Super + Alt + O**.

> [!IMPORTANT]
> Press **Stop** to end what TB is doing. With the microphone open and local speech recognition on, you can also say **Stop** on its own. On Mac and Windows, TB turns speech into text locally by default and starts listening when you open the bar. Hiding it stops listening. When the AI hears you directly, press the microphone to start or turn on **Settings → Voice → Start listening when TB opens**. **A live connection shares audio while the microphone is open and can still use the selected screen to finish your request.** Close private windows and watch each action. [What leaves your computer?](SECURITY.md)

Where global shortcuts work, press <kbd>Esc</kbd> during a task to stop. Press it again within a second to hide the bar. On Hyprland, use the [stop shortcut](packaging/omarchy/tb.lua) or run `tb --stop`.

**Try “point to the Search button.”** TB checks the active window locally first. When it finds a matching control, it can point without sending a new screenshot to the model. For supported buttons, it can perform a requested click without moving your mouse. [How targeting works](docs/commands.md#how-tb-checks-a-target)

**When does it ask first?** Before it sends, buys, deletes, moves or records something, TB shows exactly what it’s about to do. Use the review buttons or the keyboard. If the review offers a spoken answer, you can say **Allow** or decline aloud. Paying and deleting need a click or a key. Prefer to approve every click and keystroke? Choose that under **Settings → Ask before**. [What it asks about](SECURITY.md#when-tb-asks-first)

**Prefer to choose by number?** On Mac, Windows or X11, type `show numbers` to label the controls in the active window. If the one you want has a 2 beside it, type `click 2` and check the preview before approving. [Choose a control by number](docs/commands.md#choose-a-control-by-number)

**Doing the same thing every day?** [Save a workflow](docs/commands.md#save-and-replay-a-workflow) to repeat a short sequence of local commands. For example, save the steps for searching a page, then tell TB what to find each time.

**Working with a small button?** On supported connections, your AI can ask for a close-up. TB checks the same spot again before clicking. In a saved workflow, try `expect selected Page 1` before `click Next` to keep a second run from skipping a page.

**Want to fill a web form by name?** Type `open browser https://example.org/` to try a [separate browser window](docs/browser.md). You choose the site and approve each click or replacement. These typed commands work without an AI. To see how we test for wrong clicks and missed stops, see the [desktop benchmarks](docs/desktop-benchmarks.md).

**Want to use your mouse while it works?** Go ahead. On Mac and Windows, TB shows its own blue pointer, and moving your mouse doesn’t stop it. Typing does, and so does **Stop**. [How it shares the mouse](docs/commands.md#your-mouse-and-tb)

### English only

TB listens in English, answers in English and shows only English. It always reads speech as English, so a short request is never taken for another language. You can still ask it to write or translate text in another language.

[See how well the speech models recognize short commands](docs/benchmarks/whisper.md).

## See TB in action

[![TB checks a sample budget, then shows the optional wake phrase and the Carry on prompt](docs/demo/tb-walkthrough.gif)](docs/demo/tb-walkthrough.mp4?raw=true)

[Watch the 17-second MP4](docs/demo/tb-walkthrough.mp4?raw=true). This silent walkthrough uses TB’s Windows interface and sample data.

## Inside TB

<table>
<tr><td width="50%"><img src="docs/screenshots/bar-typing.png" alt="The small bar with a typed question about a budget"></td><td width="50%"><img src="docs/screenshots/bar-reply.png" alt="The bar with a short answer below it"></td></tr>
<tr><td align="center">Type or say what you want</td><td align="center">Read the answer and ask more</td></tr>
<tr><td><img src="docs/screenshots/settings-voice.png" alt="TB Voice settings with Listen for Hey TB and local transcription enabled"></td><td><img src="docs/screenshots/task-recovery.png" alt="TB asks whether to carry on with the last task and offers Dismiss and Carry on"></td></tr>
<tr><td align="center">Choose how TB listens</td><td align="center">Resume unfinished work</td></tr>
</table>

The screenshots show TB on Windows with sample data.

## How fast is it?

In the [published scroll benchmark](docs/fast-voice.md), **“Scroll down” took 266 ms** on a Mac with local Whisper and a ChatGPT subscription connected. The test measured from the last voiced audio block to the first changed pixels in an offscreen Electron window. The scroll itself used **zero screenshots, zero model calls and no OpenAI API key**. With just Whisper, the median was 267 ms.

All 20 warm scrolls went the right way in **262–271 ms**. The test used generated speech on an M3 Max. A real microphone, OS input and physical display add work. Finding a button or finishing a task takes a different test.

**[Rerun the benchmark](docs/fast-voice.md)** · [Raw data](docs/benchmarks/README.md) · [Engineering notes](docs/inside-tb/README.md)

### Which setup should I use?

| Goal                                  | Setup                                                                                                                                               | Benchmark                                                                                                            |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Get started with live screen sharing  | A [Google AI Studio key](https://aistudio.google.com/apikey) with **Live conversation** turned on. One connection handles voice and screen updates.                 | **1.31 s** to request a label after a color change.                                                                  |
| Navigate with a ChatGPT plan | **ChatGPT**, with **Turn speech into text on this computer** on. Select Terra if your account offers it. | **266 ms** to see a scroll in the test window. A request that needs ChatGPT takes longer. |
| Keep speech and images on your computer | **Keep it on this Mac** or **this PC**, which uses Qwen3-VL 2B. The benchmark used the same model in [Ollama](docs/local.md#ollama). | **1.14 s** for the 2B model to point at a control from a screenshot. Built-in scroll commands skip the vision model. |

[How each task was timed](docs/latency.md)

### What if the screen changes while I talk?

The test asked Gemini Live to label the background color on a simulated desktop. Halfway through the voice clip, the screen switched from blue to red. **All eight runs came back red**, four per model.

| Live model                       | Time to connect | End of speech to first action request |
| -------------------------------- | --------------: | ------------------------------------: |
| Gemini 4 Live · Google AI Studio |          0.83 s |                            **1.31 s** |
| Gemini 3.8 Live · OpenRouter     |          3.47 s |                            **1.16 s** |

These are medians from real API calls with generated speech. Setup happens once per session. The second timer starts at the end of the clip and stops when an action is ready, before any click or keystroke. [See all eight runs and try the test yourself](docs/latency.md).

### How fast are local models?

Each model had to point at seven controls in the [original screenshots](docs/benchmarks/screenshots/). The clock starts with an image in memory and stops when TB has checked the proposed mark. Every attempt counts, including misses.

| Vision model                                                                    | Median wait | Points inside the control |
| ------------------------------------------------------------------------------- | ----------: | ------------------------: |
| Qwen3-VL 2B · Ollama                                                            |  **1.14 s** |                       7/7 |
| Gemma 3 4B · Ollama                                                             |      1.58 s |                       1/7 |
| Qwen4 35B-A3B · [MonstarX Studio](https://github.com/saadkamal/monstarx-studio) |      1.77 s |                       7/7 |
| Qwen3-VL 4B · Ollama                                                            |      2.33 s |                       7/7 |
| Qwen3-VL 8B · Ollama                                                            |      4.94 s |                       7/7 |

**MiniCPM Live** was tested with a circle that changed colors during speech. It named the new color in all six warm trials, with a median wait of **1.31 s** for text. Studio’s Memory Saver reduced the server’s sampled peak from **11.47 to 9.89 GiB** in a separate session. MiniCPM can answer questions on its own. For desktop actions, choose a vision model and Whisper.

[Run locally](docs/local.md) · [Timing and scoring](docs/latency.md#local-models) · [Raw results](docs/benchmarks/)

### How do local commands run?

For “scroll down,” Whisper starts transcribing while TB waits for the pause at the end of the command. If you keep talking, TB throws away that early transcript. When you stop and the words match a built-in command, it can scroll immediately.

![TB starts local transcription during the pause. An exact command scrolls locally. Requests that need vision take a separate route.](docs/voice-paths.svg)

## Choose a connection

Choose an AI in setup, or change it later under **Settings → Your AI**. The one you have stays until the new one works. [Compare three setups](docs/fast-voice.md)

| In setup | How it works | What you need |
| --- | --- | --- |
| Use ChatGPT | On Mac and Windows, speech becomes text on your computer by default, and exact navigation and screenshot commands stay there. Other requests send the text and a screenshot. If [speech to text is off](#who-hears-my-voice), as it is at first on Linux, ChatGPT gets your voice clip instead. | A ChatGPT account. TB gets OpenAI’s sign-in program for you if you don’t have Codex or yours is too old. |
| Keep it on this Mac or this PC | Qwen3-VL 2B and speech recognition both run on your computer. | A 1.9 GB download, once. Mac and Windows. |
| API key · OpenAI | Sends text and a screenshot on demand, with storage turned off. Starts with `gpt-6.1-terra`. **Live conversation** uses `gpt-realtime-2.1`. | [OpenAI API key](https://platform.openai.com/api-keys). Billed separately from ChatGPT. |
| API key · Google | Starts with Gemini 4 Live, which streams your voice and screen while you talk. Turn off **Live conversation** to send text and a screenshot on demand with `gemini-4-neon`. | [Google Gemini API key](https://aistudio.google.com/apikey) |
| API key · OpenRouter | Sends text and a screenshot on demand. Starts with `openai/gpt-6.1-terra`. **Live conversation** uses `google/gemini-3.8-live`. | [OpenRouter key](https://openrouter.ai/settings/keys) |
| API key · Vercel AI Gateway | Sends text and a screenshot on demand. Starts with `openai/gpt-6.1-terra`. | [AI Gateway key](https://vercel.com/d?to=%2F%5Bteam%5D%2F%7E%2Fai-gateway%2Fapi-keys) |
| API key · DeepSeek | Sends text and a screenshot on demand. Starts with `deepseek-flash`, with thinking off. | [DeepSeek API key](https://platform.deepseek.com/api_keys) |
| API key · TrustedRouter | Sends text and a screenshot on demand. Starts with `anthropic/claude-haiku-5.5`. | [TrustedRouter key](https://trustedrouter.com/console/api-keys) |
| API key · Puku | Sends text and a screenshot on demand. Starts with `puku-ai-2.8`, with thinking off. | [Puku API key](https://puku.sh/user-keys) |
| Connect your own server | Sends text and screenshots to your address, and nowhere else. | An address, a model that can see pictures and use tools, and a key if your server needs one. [Ollama and MonstarX Studio](docs/local.md) work this way. |

On Linux, the app doesn’t include speech recognition yet. [Add Whisper](docs/local.md#add-voice-with-whisper), use a live conversation, or let ChatGPT hear you if its model understands speech.

<details>
<summary>Signing in, changing models and tuning voice speed</summary>

- **ChatGPT.** Press **Use ChatGPT** and sign in. If you already use Codex, TB uses that sign-in. On supported models such as [GPT-6.3 Astra](https://developers.openai.com/api/docs/models/gpt-6.3-astra), **Settings → Your AI → Speed → Fast** shortens the pause before sending a direct voice clip from 1.2 to 0.9 seconds. It uses more of your plan. A failed request never switches you to API billing.
- **Another model.** Open **Settings → Your AI**. TB suggests a few. Choose **More models** to browse the rest. **Effort** sets how long the model thinks before each step. Low is the quickest. On a local server, TB checks a new model when you select it.
- **Live conversation.** Turn it on under **Settings → Your AI**. Your voice and screen go to that company until you stop, and it costs more. **Stop** ends both. Replies appear as text in the bar.
- **Your own server.** For a server on this computer, use an address like `http://127.0.0.1:8080/v1`. On a trusted network, HTTP also works with a private IP such as `http://192.168.1.20:8080/v1` or a device name such as `http://studio.local:1234/v1`. HTTP is unencrypted. Use HTTPS for public addresses and other hostnames such as `gateway.example.com`, even if they resolve to a private IP. For a server on this computer, a private IP or a `.local` address, **Connect** just lists the models. Choose one and press **Continue** to test it with a tiny picture. For other addresses, TB tests up to four models while building the list. If yours isn’t listed, type its name. [What the server receives and how to set an environment key](SECURITY.md#custom-gateways).
  For Azure OpenAI, enter `https://<resource>.openai.azure.com` and type your deployment name as the model.
- **API keys.** Paste your key in setup, or set `GEMINI_API_KEY`, `OPENROUTER_API_KEY`, `TRUSTEDROUTER_API_KEY`, `AI_GATEWAY_API_KEY`, `DEEPSEEK_API_KEY` or `OPENAI_API_KEY` before you open TB. If you do both, TB uses the key you paste. One OpenRouter key works for both ways of using it.
- **Ollama, MonstarX Studio and MiniCPM from 0.8.0.** If you connected one of these before, it keeps working. New connections to Ollama and Studio go through **Connect your own server**. MiniCPM Live can’t be chosen in the new setup.

</details>

## What does it cost?

TB is free. Built-in commands and [local models](docs/local.md) have no API fees. ChatGPT uses your plan’s allowance.

The paid API estimates assume 30 six-second voice commands per hour, one action and a follow-up per command, and a new session every three commands.

| Connection                               | 1 hour | 5 hours | 8 hours |
| ---------------------------------------- | -----: | ------: | ------: |
| OpenAI · GPT-Realtime-2.1 mini           |  $0.22 |   $1.10 |   $1.76 |
| OpenAI · GPT-Realtime-2.1                |  $1.33 |   $6.63 |  $10.61 |
| Vercel AI Gateway · Gemini 4 Neon Fast   |  $0.92 |   $4.58 |   $7.34 |
| DeepSeek · V4.1 Flash, off-peak          |  $0.02 |   $0.12 |   $0.20 |
| OpenRouter · Gemini 4 Neon               |  $0.55 |   $2.76 |   $4.41 |
| Gemini Live · 10 min of sharing per hour |  $1.03 |   $5.14 |   $8.23 |
| Gemini Live · 60 min of sharing per hour |  $5.09 |  $25.45 |  $40.73 |

Both Gemini Live estimates cover the same 30 commands. The difference is how long you leave sharing on between requests. DeepSeek charges double during peak hours (01:00–04:00 and 06:00–10:00 UTC on weekdays, except Chinese public holidays). [See the rates and adjust the estimate for your own use](docs/costs.md). All amounts are in USD.

## Local commands

Type one command at a time to skip the model. If you’re already sharing your screen or mic, press **Stop** first to end that stream.

Try `open downloads`, `next tab`, `zoom in`, `double click` and `bold the selection`. For a follow-up, enter `scroll down a bit`, then `a little more` within 15 seconds. The same shortcuts work by voice whenever speech is turned into text on your computer.

[Browse the local commands and see what stays on your computer →](docs/commands.md)

| Type this                                         | What happens                                                 |
| ------------------------------------------------- | ------------------------------------------------------------ |
| `open calculator` · `open files` · `open browser` | Open an app. The available apps depend on your desktop.      |
| `scroll down` · `scroll up 400`                   | Scroll under the pointer.                                    |
| `click`                                           | Click at the pointer. Submit with Enter.                     |
| `type Hello`                                      | Type `Hello` into the active app.                            |
| `press primary+a`                                 | Send Command+A on Mac or Ctrl+A on Windows and Linux.        |
| `label Look here`                                 | Show a temporary label on the screen.                        |
| `screenshot`                                      | Copy the screen to the clipboard, replacing its contents.    |
| `start screen recording`                          | On Windows, start the Windows recorder. Say `stop screen recording` to save. |
| `record 3`                                        | On Mac and Linux, save a silent WebM in Movies or Videos. Choose 1–15 seconds. |

The benchmark ran `label` 20 times on an Apple Silicon Mac with the bar already open. The median was **7.7 ms** and the 95th percentile was **10.1 ms** from submission to the overlay update, before the screen refreshed. Try `npm run smoke` on your machine.

## Frequently asked questions

### Can I use TB without ChatGPT?

Yes. Type [built-in commands](docs/commands.md) with no account, [run a model locally](docs/local.md) or connect another [provider](#choose-a-connection). A ChatGPT subscription is optional.

### Can voice control work offline?

Yes. Choose **Keep it on this Mac** or **this PC** in setup. After one 1.9 GB download, you can disconnect from the internet and ask TB to scroll, find a button or explain what’s on screen. On Linux, or to use your own model, [set up offline voice control](docs/local.md).

### Who hears my voice?

Open **Settings → Voice** before you speak. It shows where your voice goes with the AI you’re using.

- **Your computer.** This is the default on Mac and Windows, and the only way with your own server, DeepSeek, Vercel or TrustedRouter. Your AI gets the text.
- **A live conversation.** Your voice goes to that AI while you talk.
- **ChatGPT.** If **Turn speech into text on this computer** is off, ChatGPT gets a voice clip of each request, provided the model understands speech. It starts off on Linux. If you turned it off in an earlier version, it stays off after an update. Turn it on to keep the sound on your computer. Linux also needs [Whisper](docs/local.md#add-voice-with-whisper) for that. Starting Whisper doesn’t turn it on for you.
- **OpenRouter on Linux.** If the model you picked understands speech, OpenRouter and that model’s provider get a voice clip of each request. On Mac and Windows they get the text.

If speech recognition on your computer fails, voice stops. TB never sends the sound somewhere else instead.

### Does my own server hear my voice?

No. TB turns speech into text on your computer, even when your model accepts audio. On Linux, [start Whisper](docs/local.md#add-voice-with-whisper) first.

If the transcript matches a built-in command like `scroll down`, TB runs it locally. For requests that need the model, TB sends the text and any required screenshots to your server. [What leaves your computer?](SECURITY.md#what-leaves-your-computer)

### Why does my custom gateway show JSON instead of taking an action?

If the bar shows `{"steps": ...}` or `</tool_call>`, the model may have written an action as plain text. TB displays text in `message.content` and only considers actions sent through `message.tool_calls`. In **Settings → Your AI**, choose a model that supports both images and native tool calls. If you run the gateway, check that it forwards tool calls in the Chat Completions response.

### Can I ask TB to show me where to click?

Try **“Point to the mute button.”** TB can mark the control on screen. It can also press the button for you. If that could cost something, it asks first. [When TB asks](docs/commands.md#reviewing-an-action).

## Build from source

Use Node.js 24 and npm. On Linux, install the [desktop tools](docs/linux.md) first.

```sh
git clone https://github.com/asifff113/The-Boss.git tb
cd tb
node scripts/check-lockfile.js
npm ci --ignore-scripts
npm start
```

| Command                        | Purpose                                                                                                                                 |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run check`                | Check formatting and run the offline tests.                                                                                             |
| `npm run audit:deps`           | [Check dependencies](SECURITY.md#dependency-checks) for known vulnerabilities and verify registry signatures. Requires internet access. |
| `npm run test:scroll`          | Time a spoken scroll in an isolated window with [local Whisper](docs/fast-voice.md#run-the-test).                                       |
| `npm run test:gemini`          | Time a [Gemini Live request](docs/latency.md#run-it-yourself) with a simulated desktop. API charges may apply.                          |
| `npm run smoke`                | Launch an isolated graphical test with synthetic screen data.                                                                           |
| `npm run cli -- "request"`     | Run a text request from the [command line](docs/cli.md) without the app window.                                                         |
| `npm run pack`                 | Build and inspect an unpacked app for this OS.                                                                                          |
| `npm run dist`                 | Build installers and archives for your platform.                                                                                        |
| `npm run test:local -- ollama` | [Test a local model](docs/latency.md#local-models) on the sample screenshots.                                                           |

When you report a problem, include your platform, TB version, and the command you tried. [Report a bug](https://github.com/asifff113/The-Boss/issues/new?template=bug.yml) or [find your way around the code](CONTRIBUTING.md).

## License

TB is an independent project. You can use, change and fork the app under the [MIT license](LICENSE). The desktop drivers, tests and artwork are here too. You don’t need a TB account or a private backend. Third-party tools, models and hosted services have their own terms. [Benchmark credits](demo/README.md#credits).

Copyright 2026 Saad Kamal and TB contributors.
