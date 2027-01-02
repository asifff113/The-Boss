[← TB](../README.md) · [Local voice setup](local.md#add-voice-with-whisper)

# Local desktop commands

For a first test, type `label Hello` in the bar and press Enter. A label appears for a few seconds. You can do this without an account, API key or installed model.

Try the following in an empty browser window. Submit each line separately.

```text
open a new tab
zoom in
reset zoom
open downloads
```

[TB 0.9.48](../README.md#download) includes [numbered navigation](#choose-a-control-by-number) and [saved workflows](#save-and-replay-a-workflow). Both work with typed commands or local Whisper on supported connections.

## What runs locally?

- **Typed commands.** TB checks the whole phrase before asking a model. Matching commands run directly. For a strict offline test, choose **Decide later** when setup asks for an AI. With a provider connected, a phrase that doesn't match can go to the model. Use **Stop** to end any live sharing session first.
- **Voice.** When speech becomes text on your computer, TB checks for a built-in command before asking your AI or taking a screenshot. Try “go to the next tab” or “zoom in”. Other requests send the text and a screenshot to the AI you chose. This is how Mac and Windows start. If **Settings → Voice** says an AI hears you directly, your voice goes there first. On Linux, [start Whisper](local.md#add-voice-with-whisper), and with ChatGPT also turn on **Turn speech into text on this computer**.
- **Live conversation.** Google or OpenAI hears you directly and can see your screen until you stop. [Privacy details](../SECURITY.md)

Spoken English can include “Hey TB”, “Can you”, “Could you” and “please”. For example, try “Hey TB, can you open Chrome?” The greeting is optional. It won't turn the microphone on.

## Keep other windows private

Turn on **Settings → More → One window only**. Focus the app window, open the bar with your keyboard shortcut, then type `use this window`. After “Using this window only”, type a request. To switch windows, select another with the same steps. If a window moves, loses focus or closes, select it again. Stop clears the selection. The restriction stays on until you turn it off in Settings.

This needs a window the system can identify on Mac, Windows or X11 at 100% scale. It can read the window, point, press verified buttons, type plain text and use navigation keys. Try `page down` to move through a document. Use typed requests. Voice, wheel scrolling, unverified pointer clicks, global shortcuts, recordings, copying, workflow learning and the separate browser are unavailable while restricted. Anything that appears **inside** that window can still be shared with your chosen AI.

## Check my computer

Type `check my computer` to open **Settings → Access**. Choose **Check my computer** to run the local checks, then **Check again** after fixing a problem. The results show display size and scale, capture, focus, pointer and voice readiness separately. No clicks, typing or audio recordings are involved. The test picture is discarded. Screen capture is skipped in One window only.

## Use a separate browser window

Type `open browser https://example.org/` to open a site in a temporary window. On a page with those controls, `browser type Search = ferry tickets` replaces the contents of **Search**, and `browser click Find` activates **Find**. Use `browser select Sort = Most recent` for a drop-down or `browser in May > click Edit` to pick one row. Each action needs its own approval. Type `close browser` to end the session. The shorter `open browser` still opens your usual browser. [Supported controls and privacy](browser.md)

## Save and replay a workflow

Type each line separately in the bar. The first line saves the definition without running it. Bring the browser window you want to search to the front before running the second line.

```text
save workflow find-text ["find on page","type {{query}}"]
run workflow find-text with ferry tickets
list workflows
delete workflow find-text
```

With local Whisper transcription you can also say “Hey TB, could you run workflow find text with ferry tickets?” or “List workflows”. Use the bar to save and delete workflows. Pick a name of up to 48 letters, numbers or hyphens, starting with a letter. Spaces become hyphens. Delete a workflow before reusing its name.

The definition is a JSON array of up to eight local commands. For typing, use a named input like `type {{query}}`. Values stay literal, even if they sound like commands. Supply one value after `with` or pass a JSON object for multiple inputs.

```text
save workflow select-view ["wait for {{section}}","click {{section}}","expect {{heading}}"]
run workflow select-view {"section":"Reports","heading":"Overview"}
```

If the tabs **Page 1**, **Page 2** and **Page 3** stay visible, `expect Page 1` can succeed on any of them. To advance only from the first page, check which tab is selected.

```text
save workflow advance ["expect selected Page 1","click Next","wait for selected Page 2"]
run workflow advance
```

Running this again on Page 2 stops before clicking **Next**. Use the same checks after `expect` or `wait for`.

| Control | Checks |
| --- | --- |
| Tab or radio button | `selected` · `unselected` |
| Checkbox or switch | `checked` · `unchecked` |
| Menu item with a submenu | `expanded` · `collapsed` |

For example, `expect unchecked Preview` needs a unique **Preview** control that the app explicitly reports as off. Missing state, mixed values and duplicate names cannot satisfy a check. TB checks the state again before the next action, including after an approval. You can use an input such as `wait for selected {{section}}`.

To look for a label that starts with a check word or “named”, use `expect named Selected photos` or `wait for named Selected photos`. Existing saved names, values supplied when you run a workflow, and names after `click` keep their literal meaning.

- `wait` pauses for 400 ms. `wait for` looks for a uniquely named accessible control for about four seconds. `expect` checks once.
- `click Reports` looks up the control again before the click. Consecutive conditions and the next action must match the same active window. A search that times out or stops early can’t establish a unique match. If the search can’t finish, try narrowing the view in the app before running the workflow again.
- Clicks, typing, most keyboard shortcuts, recording and copying screen regions require approval even if you’ve reduced prompts for model actions. Press Escape or Stop to interrupt. A failed check skips the remaining steps. Completed steps stay in effect.
- The limited local mode for niri and Sway does not support workflows.

TB stores names and step templates as plain text in `workflows.json` in its app data directory. Keep private text out of names and literal labels. The file excludes runtime inputs, audio and screen images. TB handles recognized typed and local Whisper workflow commands on your computer, including requests for missing workflows. Other voice connections may already be sharing audio and video, so stop live sharing before entering private information.

### Learn a workflow

To build a draft from a task, open a page and type each of these commands separately in the bar. TB actually performs the steps, so use sample text.

```text
learn workflow find-text
find on page
type ferry tickets
review workflow
```

Check the steps below the bar. You can edit the whole command before you save it. For this example the proposed command is `save workflow find-text ["find on page","type {{text}}"]`. Change `{{text}}` to `{{query}}` if you like. Press Enter to save. An invalid edit stays in the bar for correction. Run it later with `run workflow find-text with train times`.

- The bar counts up to eight steps. Learning supports opening known apps, common navigation shortcuts, scrolling at the pointer, waits, typing and single clicks. Unsupported, interrupted or unverified actions discard the entire draft.
- Each typed value and click becomes a separate input, such as `{{text}}`, `{{text2}}` or `{{control}}`. At replay, give the exact visible name of a unique control. You can also edit the draft to use a public label like `click Reports`. Check the names and labels you save.
- **Stop**, Escape or `cancel workflow` discards the draft. Learning also ends after five idle minutes before review. **One window only** and the limited local mode on niri and Sway don’t support learning.
- Learning starts with voice off. It uses only the actions TB performs. It keeps no personal keystrokes, original typed values, model replies, screen images or click coordinates in the draft. The learning commands and edits stay local. If you ask for an AI task during learning, your request and screen can still go to your chosen provider.

## See unfinished tasks

Type `show tasks`, `show my tasks`, `list tasks` or `what tasks are waiting`. TB lists the current task, then paused tasks with the latest first, then the queued ones, in the order they run. For each it shows a short title, the status, how many steps changed something on the screen and what happens next. “A sensitive action needs checking” means that TB couldn’t confirm the result of a step such as a send. Check it yourself before you carry on. A visible change on its own doesn’t prove that a step worked.

The list only reads. It doesn’t contact an AI, take a screenshot, send input or change any task. While TB works, the bar has no text field, so ask with “Hey TB” or **Keep listening until I stop**. Pressing the microphone pauses the work first, as it does for any request. After a restart, the list shows the saved tasks while **Carry on** or **Dismiss** still waits. Close the list with <kbd>Esc</kbd> or open TB again to get back to the question.

This works with typed commands and with speech that becomes text on your computer. If **Settings → Voice** says an AI hears you directly, your words go to that AI.

### Pick a task by name

| Type | What happens |
| --- | --- |
| `resume invoices` · `carry on with the invoices task` · `go back to invoices` | Carry on with the paused task that has all those words. The one that’s running is paused. |
| `queue email Sam after reports` · `after the reports task, email Sam` | Start “email Sam” once the task about reports is finished or dropped. |

- The whole sentence has to match. If no task has the words, as often with `resume the video`, it goes to your AI as usual. TB itself answers `queue … after …` and a sentence that says “task”: it tells you that none matches, and nothing changes.
- `queue email Sam after this` waits for the current task.
- `go back to invoices` leaves the current task out, because it can mean a page in the app you’re using. Say `go back to the invoices task`, or `resume invoices`.
- If more than one task fits, TB lists them and changes nothing. Answer with `resume` and the name, with `number 2` or `the second one` for its place in that list, or with more words, such as `the Sam one`. Your next request ends the question.
- The same AI connection, window and safety checks apply as for `carry on`. Picking a task never approves or repeats a sensitive action.

### Give a task a title

Type `rename the invoices task to June billing`, or `rename this task to June billing` for the current one. The sentence has to say “task”, so `rename the file to invoices` still goes to your AI.

- Only the title in TB’s list changes. Your request, its progress, its place and what’s queued after it stay as they are, and the AI never gets the title.
- The title is saved with the task and can have up to 48 characters. You can find the task by it or by the words of your request.

### When the lists are full

TB keeps up to 20 paused tasks besides the current one, and up to 20 queued ones. When a list is full, it doesn’t take another one. It says so and drops nothing. Say `carry on` to finish the current task, or `never mind` to drop it.

## Open an app or a folder

| Type | Result |
| --- | --- |
| `open browser` · `open chrome` · `open files` | Launch the configured browser, Chrome or the file manager. On Windows, TB checks Chrome’s standard system and per-user install folders. On Linux, `open chrome` starts Google Chrome, or Chromium if Chrome isn’t installed. |
| `open calculator` · `open calendar` · `open notes` · `open discord` | Open the corresponding app if installed. See the [Mac and Windows list](../app/commands.js) or [Linux list](../app/linux.js). |
| `open safari` · `open finder` · `open up the calculator app` | Common names such as Safari, Finder, File Explorer, Google Chrome and System Settings map to the entries above. `open up` and a trailing `app` are optional. |
| `open edge` · `open word` · `open excel` · `open vs code` | On Windows, TB looks in the standard install folders for Edge, Office 16 or Microsoft 365, and VS Code. |
| `open telegram` · `go to the Claude app` · `switch to the Firefox app` | On Windows, any app in the Start menu works by its name, also while the taskbar is hidden. If it's open already, TB goes to its window. Terminals, system tools and uninstallers don't open this way. |
| `go to the first window of ChatGPT` · `switch to the other Chrome window` | On Windows, goes to one of several open windows of an app. The first is the one opened first |
| `open the start menu` · `show the taskbar` | On Windows, also while the taskbar is hidden |
| `show me all the ChatGPT windows` · `press the ChatGPT icon on the taskbar` | On Windows, small pictures of that app’s windows. None of them opens |
| `show me all the windows` · `show all windows and move one by one` | On Windows, every open window at once |
| `next window` · `previous window` | On Windows, one window after the other |
| `open whatsapp` · `open teams` | On Windows, TB opens the packaged version registered for your account. |
| `open downloads` · `open my pictures folder` | Open a standard folder in the system file manager. Desktop, Documents and Videos also work. The command accepts only these five folder names. |

## Move around

| Type | What happens |
| --- | --- |
| `scroll down` · `scroll up 400` | Scroll under the pointer. The default amount is 600. Accepts integers up to 3000. Actual distance depends on the system. |
| `scroll down a bit` · `scroll up a little` | A smaller scroll of 200. |
| `a little more` · `a bit more` | Scroll another 200 in the same direction within 15 seconds of a successful local scroll. An intervening command or **Stop** clears the direction. |
| `keep scrolling up` · `continue scrolling down` · `scroll down slowly` | Keep scrolling under the pointer until you say **stop**, click, press a key or ask for something else, or the page ends. |
| `keep going` · `faster` · `slower` · `the other way` | Go on from the last scroll, within 15 seconds. The last three need scrolling that kept going. |
| `scroll to the top` · `scroll all the way up` · `scroll to the bottom` | Jump to the beginning or end in the focused app. |
| `page up` · `page down` · `press the left arrow key` | Send a page key or any of the four arrows. ChatGPT with local Whisper can send a single arrow key without taking a screenshot. |
| `click` · `double click` · `right click` | Click at the current pointer. Place the pointer first, then submit with Enter. |
| `switch apps` | Send Command+Tab on Mac or Alt+Tab on Windows and Linux. |

## Work in a browser

| Type | What happens |
| --- | --- |
| `new tab` · `reopen closed tab` | Open a tab or restore the most recently closed one. |
| `next tab` · `previous tab` · `switch to tab 3` · `last tab` | Change tabs. Numbers 1–8 select a position. Most browsers use 9 for the last tab. |
| `go back` · `go forward` | Use the browser history. |
| `address bar` · `find on page` | Focus the location field or search within the page. |
| `zoom in` · `zoom out` · `reset zoom` | Change the page scale or return to the default. |

## Work with text

Focus a scratch document before testing. Commands use the active application's keyboard shortcuts, so a browser can interpret `underline the selection` differently from a word processor.

| Type | What happens |
| --- | --- |
| `start of line` · `end of line` | Move the caret. |
| `select previous word` · `select next word` | Extend the selection by a word. |
| `select to the start of the line` · `select to the end of the line` | Select from the cursor to the chosen end. |
| `select all` · `copy selection` | Select everything or copy the selection to the clipboard. |
| `bold the selection` · `italicize the selection` · `underline the selection` | Toggle formatting in a compatible editor. |
| `type Hello, world!` | Type the text after the first space. Start the command with `type` to preserve its content. |
| `press primary+a` | Send Command+A on Mac or Ctrl+A on Windows and Linux. Other modifiers include `ctrl`, `alt`, `shift` and `meta`. |

## Your mouse and TB

On Mac and Windows, TB has its own blue pointer. It shows where TB is about to act. Keep using your mouse. Moving it doesn’t pause anything. On Windows 10, the blue pointer blinks when TB looks at the screen.

- **Buttons it can press directly** don’t involve your mouse at all.
- **Other clicks and scrolling** borrow your mouse for a few hundredths of a second, then put it back. If you’re holding a mouse button, TB waits up to 5 seconds for you to let go, then pauses.
- **A request to hover** moves your real pointer and leaves it there, because a menu closes when the pointer leaves.
- **Typing in another app** can continue during a voice request. TB can read, point or press a visible button directly. If it needs the keyboard or would have to move your mouse, it pauses. Opening the bar during work also pauses it.

**Using two screens.** On Mac, Windows and X11, TB works on the display with the window you’re using. Live video can switch screens as you change windows between requests. Moving your pointer alone leaves it where it is.

To let it work on one screen while you type on the other, or to keep your notes private, place the video editor in the middle of the display you want TB to work on. In **Settings → More → Screen to share until you quit**, choose that display. Leave the editor visible, click into your notes on the other screen and ask “Click the Play button”. TB checks the button and its window again before pressing it. If it needs focus, click the editor and choose **Carry on**. The setting also controls screenshots, live sharing and recordings. Changing it stops the current session. Choose **The screen I’m using** or quit and reopen TB to follow your windows again.

To stop, press or say **Stop**, or press <kbd>Esc</kbd>.

**In a Windows remote desktop that fills the screen,** TB can click, type and scroll, but your own keys all go to the other computer. That includes <kbd>Esc</kbd> and TB’s shortcut. Click TB’s bar to pause it. To use the keys as usual, open **Remote Desktop Connection** before you connect, choose **Show Options → Local Resources** and set **Apply Windows key combinations** to **On this computer**.

### Linux

On Linux, TB drives your real pointer. You can move the mouse while it thinks or types. Before a click or a scroll it waits up to 5 seconds until the pointer has rested for a quarter of a second. Moving the mouse during the click pauses it. If it says “Paused. You took over.” while your hands are off the mouse or stick, open **Settings → More → Pause when I move the mouse**. Changes apply right away.

| Setting | When to use it |
| --- | --- |
| Easily | The default. Pauses beyond 5 logical pixels during a click. Before it, 6 pixels count as movement. |
| Normal | Allows up to 10 logical pixels in both cases. |
| Less | Allows up to 16 logical pixels in both cases. Before a click, slow drift up to 25 pixels per second doesn’t count as movement either, up to 64 pixels. |

## Capture the screen

| Type | Result |
| --- | --- |
| `label Look here` | Show a temporary overlay. The text after `label` is literal. |
| `screenshot` · `take a screenshot` | Copy an image of the shared screen to the clipboard, replacing the previous contents. |
| `go to the second Grok tab in Brave` · `go to the last tab in Chrome` · `open tab 3 in Edge` | On Windows, go to a tab that’s open, by words from its title, its place or both. |
| `start screen recording` · `screen recording with microphone` · `screen recording without microphone` · `stop screen recording` | On Windows, use the Windows recorder. Videos go to Videos, Screen Recordings. |
| `record 3` | On Mac and Linux, save a silent WebM to Movies or Videos. Choose 1–15 seconds. |

If input goes to the wrong window, use **Stop**, refocus the app and try a single shortcut. Open **Settings → Access** and press **Check my computer**. On Windows, keep the target at normal privileges. On Linux, check [desktop tools and Hyprland bindings](linux.md).

[All supported phrases](../app/shortcuts.js) · [Matching and limits](../app/commands.js) · [Tests](../test/shortcuts.test.js)

## Choose a control by number

Try this in a window with several buttons on your shared display. Type the commands or say them. Stop a live conversation first. Typed commands work without a model.

1. Enter `show numbers`. TB numbers up to 48 named controls in the active window for 20 seconds. It skips ambiguous targets and badges that would overlap.
2. Enter `click 2` or say “click number two”. Check the number, name and picture in the question. Press or say **Allow**, or use the keys shown there. **Cancel** dismisses it.
3. Use `hide numbers` to dismiss the badges without selecting anything. A selection uses up the list. If the window changes or a number expires, use `show numbers` again.

Numbering uses the [same desktop support as local pointing](#how-tb-checks-a-target). On Linux it requires X11 at normal display scaling. GNOME Wayland and Hyprland do not support numbering. The review needs screen capture access. Recognized number commands stay local, including a selection that cannot be verified. When no numbers are on the screen, a request such as “click three dots” isn’t a selection and goes to your AI. Whisper can mishear a number, so always check the preview.

## Draw on the screen

On Windows, ask for a circle, an arrow or a simple sketch. This needs an AI that sees your screen.

- `circle the total`
- `draw an arrow from the date to the Save button`
- `sketch how these two numbers compare`
- `also circle the rent` adds to the drawing. Any other drawing replaces it.
- `clear the drawing` removes it and stays local. So does **Clear** in the bar.

The drawing lies on top of your screen and takes no clicks. It isn’t in screenshots, recordings or a shared screen. It goes away when the page under it moves, and TB offers to draw it again. If several things fit, TB asks which one you mean.

## How TB checks a target

Open a window with a visible Search button and type **point to the Search button**. If TB finds a single matching control and can verify its location, it marks it locally. An exact match also works with local Whisper on supported connections. If the lookup fails, your configured model can still receive a screenshot to help locate it. Use **Stop** first to end any live stream.

Pointing and workflows can search past the first 64 controls on Mac and X11 or 96 on Windows. They check for duplicates throughout the supported controls in the window. A partial list can’t establish that a name is unique. Workflows always stay local.

The name must match the button's accessibility label. If the local lookup fails, Ollama and Studio can return coordinates for a marker. TB rejects click instructions from these models for a pointing request.

- **Mac** uses Accessibility. Make sure TB is enabled in **Privacy & Security → Accessibility**.
- **Windows** uses UI Automation through a small program that comes with TB. Elevated windows, slow applications and security software can prevent a match. Windows doesn’t let TB click or type in an app that runs as administrator. Do that step yourself, or close the app and open it normally.
- **Linux** uses AT-SPI on X11 at normal display scaling. It needs system Python 3 with the D-Bus and Xlib modules. On Debian or Ubuntu the packages are `python3-dbus` and `python3-xlib`. Hyprland keeps the existing screenshot and pointer path.

When the model targets the center of a supported button, TB can press it directly without moving your pointer. Your usual approval rules apply. A covered button, a different window or a changed label can cancel the action. An app may open another window when its button is pressed.

### When a step has no visible effect

Check the field before typing again. If a list did not move, check whether you reached the end or move the pointer over the list. TB pauses when it cannot verify a change. **Look again** asks your AI to inspect the result without entering more input. A direct `scroll down` stays local and reports that the scroll was sent.

### Reviewing an action

When TB asks, check the app and exactly what it will click, type or send. **Allow** covers that one action. You can press it, say it or use the keys shown. Paying, deleting, running a command and a shortcut TB doesn’t know need a click or the keys, not your voice. The other button, **Stop** or 24 seconds without an answer cancels. Where global shortcuts work, **Esc** cancels too. After a button press it isn’t sure about, TB stops rather than click twice.

**Settings → Ask before** has three choices. **Only when it matters** is the default for new setups. It asks before a step that could pay, send, share, delete, move or record something, or when TB can’t tell. **Every click and keystroke** asks before nearly everything. **Never** doesn’t ask. If you had **Every click and keystroke** before 0.9.1, the update moves you to **Only when it matters** once and tells you. Choose it again and it stays. [What it can miss](../SECURITY.md#when-tb-asks-first)

Numbered selections always ask. Switching to another AI changes **Never** back to **Only when it matters**. TB still checks the target and pauses if you take control or an action has no visible effect.

After an input that should affect the screen, TB checks for a visible response. For a click with coordinates it checks the area around the click first. If that area stays the same after a second sample, TB skips dependent steps and asks the model to inspect the new image. The click can still count if the rest of the window changed and came to rest, such as the display of a calculator or the next month in a calendar. An animation that keeps moving doesn’t count. A changed image alone cannot prove that a payment, save or other operation succeeded. Check the result in the app.

For a single click, TB also checks whether a checkbox or switch toggled, a tab or radio button is selected, or a submenu opened or closed. This works when the app reports a clear state before the click. If the app can’t confirm the expected result afterward, TB stops. **Look again** lets you check the result without repeating the click.

When a sequence opens a Mac app or directly launches a known Windows executable, TB waits for that app to come forward before continuing. For folders, system links and launchers that can hand off to another program, TB keeps using the window and screen checks.

**Settings → More → Share button names** is optional. It lets your AI choose a named control from the latest view. You won’t see it with Gemini Live from Google AI Studio, which finds buttons better without their names. For example, ask it to “Click the Search button beside the date”. TB checks the same control again before clicking. Your usual approval rules still apply. If the control moves or disappears, TB pauses. Check [what gets shared](../SECURITY.md#active-window-controls) before turning it on.
