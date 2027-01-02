// Who a sentence was addressed to, decided on this computer, before anything
// reaches a task. A final local transcript arrives here with what TB knows:
// whether somebody armed the microphone, whether the wake phrase is open,
// whether TB just asked something or asked for voice confirmation, whether
// work is under way, and the local exchange state of the active session.
//
// The gate never acts. It only says which of its methods, if any, accepts the
// words, or whether a plausible request is ambiguous and needs voice
// confirmation. The caller routes an accepted sentence through the normal
// request path, and drops everything else without touching the task, the queue,
// the checkpoint, the provider session or screen sharing.
//
// Order of methods, strongest first:
//   1. explicit     - the microphone was armed, or the button is held, for one
//                     utterance.
//   2. wake         - "Hey TB" (including TinyASR variants), with or without a
//                     request in the same sentence, and one request in the
//                     eight seconds that follow.
//   3. confirm      - voice confirmation ("yes" / "no") for a recent ambiguous
//                     plausible request, without touching the mouse.
//   4. question     - a short window after TB asked an ordinary question, where
//                     only an answer relevant to that question counts.
//   5. follow-up /  - a local multi-signal classifier for clearly directed
//      conversation   corrections, follow-ups, and concrete desktop commands
//                     during a clean established session with TB.
//
// VAD is not consulted here. It only says whether a sound is a voice; it never
// grants command intent. A command verb, silence, a timer, loudness, proximity
// to the microphone, and recognizing the speaker are each insufficient on their
// own, so none of them can authorize an action by itself. Identical speech in
// identical room context cannot always be distinguished locally; when local
// evidence is ambiguous, TB leaves the task alone and asks for voice
// confirmation instead of acting silently.

// How long an answer to TB's own question stays eligible.
const {
  wakeCommand: defaultWakeCommand,
  mentionsWake,
} = require("./wake-phrase");
const answerFor = 12000;
// How long after TB spoke or acted a contextual follow-up may refer to it.
const followFor = 20000;
// How long a voice confirmation prompt for an ambiguous request stays open.
const confirmFor = 10000;
// How long recent side conversation keeps the room marked as ambiguous.
const chatterFor = 20000;
// Longer cooldown after sustained side conversation in the room.
const sustainedChatterFor = 60000;
// How long an established persistent conversation stays fresh across pauses.
const sessionWindow = 5 * 60 * 1000;
// A sentence longer than this is a conversation, not a command.
const longest = 220;
const filler =
  /^(?:(?:u+[hm]+|a+h+|o+h+|e+h+|e+r+m?|h+m+|m+(?:-?h+m+)?)[\s.,!?…]*)+$/i;
const noiseToken = /^(?:(?:\[[^\]]+\]|\([^)]+\)|♪[\s♪]*)[\s.,!?…]*)+$/;
const noiseOrFiller =
  /^(?:(?:u+[hm]+|a+h+|o+h+|e+h+|e+r+m?|h+m+|m+(?:-?h+m+)?|\[[^\]]+\]|\([^)]+\)|♪[\s♪]*)[\s.,!?…]*)+$/i;
// Pure reported speech or standalone quoted utterance, rejected even when the
// microphone was explicitly clicked.
const reportedSpeech =
  /\b(?:he|she|they)\s+(?:said|asked|told|read)\b|\bi\s+(?:said|told)\s+(?:him|her|them)\b|\bread(?:s|ing)?\s+(?:out|aloud)\b/i;
const standaloneQuote =
  /^[\u201c\u201d"'\u2018].*[\u201c\u201d"'\u2019][.!?]*$/;

const plain = (text) =>
  text
    .toLowerCase()
    .replaceAll("\u2019", "'")
    .replace(/[\u201c\u201d"]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[.\u3002!\uff01?\uff1f,;:]+$/u, "")
    .trim();

// A command that somebody is reading out or quoting. Nobody asked TB to do it.
const quoted =
  /[\u201c\u201d"][^\u201c\u201d"]*[\u201c\u201d"]|(?<!\w)[\u2018'][^\u2018'\u2019]+[\u2019'](?!\w)|\b(?:in quotes|quote|quoted|he said|she said|they said|i said|it says|read(?:s|ing)? (?:out|aloud))\b/i;
// Two people talking at once, or a sentence that was cut off and continued.
const overlap =
  /\b(?:and then (?:he|she|they) (?:said|asked)|but (?:he|she|they) (?:said|asked))\b/i;

// Words that only make sense to whoever just did something or just asked.
const anaphora =
  /\b(?:it|its|that|this|them|those|these|the same|there|here|the other one|the first one|the second one|the last one|again|instead)\b/;
// "Now open its settings": a sentence that picks up where TB left off.
const nowThen = /^(?:now|then|next|ok(?:ay)?|so|and)\b/;
// A request to somebody in particular. Without a name it could be anyone.
const modalAsk =
  /^(?:could|can|would|will|do|don't|should)\s+(?:you|we|somebody|someone|anyone|they|he|she)\b/;
// Someone talking about TB or another person rather than to TB.
const thirdPerson =
  /\b(?:(?:he|she|they|we)\s+(?:said|says|asked|asks|wants|think|thinks)\b|tell (?:him|her|them)\b)/;
// Social / room-directed speech aimed at people in the room.
const socialAddress =
  /^(?:hey|hi|hello|excuse me|yo)\s+(?!t[.\s-]*b\b|the boss\b)[a-z]+|\b(?:pass me|hand me|give me the|call (?:him|her|them|mom|dad)|let's go|are you ready|did you see|have you seen|do you want|can i get)\b/;
// Bare or incidental "stop" in room speech must never halt TB unaddressed.
const incidentalStop =
  /^(?:stop|stop (?:it|that|talking|doing that|now)|stop the (?:video|music|song|audio|car|noise)|hold on|wait a (?:sec|second|minute|moment))$/;
// A question to the room.
const smallTalk =
  /^(?:what(?:'s| is| are| do| does| did)|how(?:'s| is| are| do| does)|why|who|where|when|which)\b/;
// Names TB as the addressee.
const named = /\b(?:tb|t\.b\.|the boss)\b/;
const leadingNamed = /^(?:t[.\s-]*b|the boss)\b[\s,:;-]*/i;

// Verbs that start a request. Never enough on their own.
const imperative =
  /^(?:open|close|click|press|select|scroll|type|copy|paste|move|drag|search|show|point|read|send|save|delete|run|play|pause|stop|start|launch|switch|find|go|make|change|turn|put|use|fill|choose|pick|bring|navigate|zoom|minimize|maximize|undo|redo|refresh|reload|print|download|upload|install|remove|add|create|rename|sort|filter|take|clear|hide)\b/;

// A correction of what TB is doing now. Requires corrective content, not just
// a bare "no", "wait", or "sorry".
const correctionLead =
  /^(?:no|nope|not|actually|wait|sorry|but|rather)\b[\s,]+(.+)$/;
const correctionPhrase =
  /^(?:i (?:mean|meant|said))\b[\s,]+(.+)$|\b(?:instead|not that|wrong one|other one)\b/;

// An answer of one of these shapes needs nothing else to be recognisable.
const yesNo =
  /^(?:yes|yeah|yep|yup|no|nope|nah|sure|ok(?:ay)?|right|correct|exactly|both|either|neither|the (?:first|second|third|last|left|right|top|bottom) one|that one|this one)$/;

// Voice confirmation answers for a pending ambiguous request.
const confirmYes =
  /^(?:(?:t[.\s-]*b|the boss)[\s,]+)?(?:(?:yes|yeah|yep|yup|sure)(?:[\s,]+(?:please|do it|run it|go ahead|open it|for you|that's for you))?|do it|run it|go ahead|please do|that's for you|i meant you|for you)(?:[\s,]+(?:t[.\s-]*b|the boss))?$/;
const confirmNo =
  /^(?:(?:t[.\s-]*b|the boss)[\s,]+)?(?:(?:no|nope|nah)(?:[\s,]+(?:thanks|thank you|not you|not for you|never ?mind|ignore(?: that| it)?|leave it))?|not you|not for you|never ?mind|cancel|ignore(?: that| it)?|don't|leave it)(?:[\s,]+(?:t[.\s-]*b|the boss))?$/;

// Known desktop apps, system places, and common services used in standalone
// commands. Vague room nouns ("the file", "the other tab", "the door") are
// deliberately excluded.
const knownTargets = new Set([
  "calculator",
  "notepad",
  "notes",
  "textedit",
  "chrome",
  "google chrome",
  "edge",
  "microsoft edge",
  "brave",
  "firefox",
  "browser",
  "web browser",
  "settings",
  "system settings",
  "file explorer",
  "explorer",
  "finder",
  "files",
  "downloads",
  "documents",
  "desktop",
  "pictures",
  "videos",
  "terminal",
  "powershell",
  "command prompt",
  "cmd",
  "vs code",
  "vscode",
  "visual studio code",
  "word",
  "microsoft word",
  "excel",
  "microsoft excel",
  "powerpoint",
  "outlook",
  "teams",
  "microsoft teams",
  "slack",
  "discord",
  "whatsapp",
  "telegram",
  "spotify",
  "music",
  "mail",
  "gmail",
  "calendar",
  "camera",
  "paint",
  "photos",
  "clock",
  "store",
  "task manager",
  "snipping tool",
  "screen recording",
  "start menu",
  "taskbar",
  "antigravity",
  "claude",
  "claude code",
  "chatgpt",
  "gemini",
  "codex",
  "puku",
  "github",
  "youtube",
  "google",
  "google docs",
  "google sheets",
  "google drive",
  "next window",
  "previous window",
  "all windows",
]);

const appAction =
  /^(?:open(?: up)?|launch|start|close|quit|minimize|maximize|focus|bring up|(?:switch|go)(?: back| over)? to)\s+(?:(?:the|my)\s+)?(.+?)(?:\s+(?:and|then)\s+.+)?$/;

const desktopShortcut =
  /^(?:scroll (?:up|down|left|right|to the (?:top|bottom))(?:\s+(?:more|again|a little(?: bit)?|a bit|\d+))?|page (?:up|down)|zoom (?:in|out)|reset zoom|actual size|go (?:back|forward)|(?:open(?: a)? )?new tab|(?:close|next|previous|last) tab|reopen (?:closed|the last) tab|switch apps|(?:take a |copy a )?screenshot|copy screenshot|show numbers|hide numbers|clear(?: the)? drawing|select all|copy selection|find on(?: this)? page|(?:focus |select )?(?:the )?address bar|press (?:the )?(?:enter|escape|tab|backspace|delete|space|up|down|left|right|home|end|page ?up|page ?down|(?:ctrl|control|alt|shift|cmd|command|win|windows)[\s+]+[a-z0-9]+)(?: key)?|undo|redo|refresh|reload)$/;

const desktopSearchOrType =
  /^(?:search (?:google |the web )?for [\w][\s\S]{1,80}|search google [\w][\s\S]{1,80}|type [\w][\s\S]{1,120}|go to [a-z0-9-]+\.[a-z]{2,}(?:\/\S*)?)$/;

const vagueTarget =
  /^(?:it|that|this|them|those|these|one|the other (?:one|tab)|other tab|the file|a file|file|the door|door|the light|lights?|the video|video|the box|the window|window|the tab|tab|something|anything)$/;

function hasCorrection(said) {
  const lead = correctionLead.exec(said);
  if (lead) {
    const rest = lead[1].trim();
    return Boolean(
      rest &&
      (imperative.test(rest) ||
        anaphora.test(rest) ||
        correctionPhrase.test(rest) ||
        /^use\b|^make\b|^do\b|^try\b|^not\b|^the\b|^i\s+(?:mean|meant|said)\b/.test(
          rest,
        )),
    );
  }
  return correctionPhrase.test(said);
}

// Whether an utterance has the concrete, self-contained shape of a desktop
// command (as opposed to a bare verb or vague room phrase). Never sufficient
// on its own — must still be combined with session and channel evidence.
function concreteCommand(text, hooks = {}) {
  const said = plain(text);
  if (!said || said.length > longest) return false;
  if (
    quoted.test(text) ||
    overlap.test(text) ||
    thirdPerson.test(said) ||
    modalAsk.test(said) ||
    socialAddress.test(said) ||
    incidentalStop.test(said) ||
    smallTalk.test(said)
  )
    return false;
  if (desktopShortcut.test(said)) return true;
  if (desktopSearchOrType.test(said) && !/\b(?:him|her|them)\b/.test(said))
    return true;
  if (hooks.knownCommand?.(text.trim())) return true;
  const match = appAction.exec(said);
  if (!match) return false;
  const rawTarget = match[1].trim();
  const target = rawTarget.replace(
    /\s+(?:desktop\s+)?(?:app|folder|window)$/,
    "",
  );
  if (!target || vagueTarget.test(rawTarget) || vagueTarget.test(target))
    return false;
  if (knownTargets.has(target)) return true;
  if (
    /\s+(?:desktop\s+)?app$/.test(rawTarget) &&
    /^[a-z0-9][a-z0-9 .+-]{1,30}$/.test(target)
  )
    return true;
  const installed = hooks.knownApps?.() ?? [];
  for (const app of installed) {
    if (plain(app) === target) return true;
  }
  return false;
}

// Whether an answer is about the question TB asked. Anything that starts an
// action is not an answer to a question, however short.
function answers(question, text) {
  const said = plain(text);
  if (!said) return false;
  if (imperative.test(said) && !yesNo.test(said)) return false;
  if (yesNo.test(said)) return true;
  const options = (question.options ?? []).map(plain).filter(Boolean);
  if (options.some((option) => option === said)) return true;
  // The same words as one of the answers, in a short sentence.
  if (
    said.length <= 60 &&
    options.some((option) => option && said.includes(option))
  )
    return true;
  // A number, when the question offered at least that many answers.
  const number = /^(\d{1,2})$/.exec(said);
  if (number && options.length >= Number(number[1])) return true;
  return false;
}

function sessionSignals(state, now) {
  const session = state.session ?? null;
  const acceptedCount = session?.acceptedCount ?? 0;
  const established = acceptedCount >= 1;
  const lastExchangeAt = Math.max(
    session?.lastAcceptedAt ?? -Infinity,
    session?.lastCompletedAt ?? -Infinity,
    state.lastAt ?? -Infinity,
  );
  const sessionFresh =
    established &&
    Number.isFinite(lastExchangeAt) &&
    now - lastExchangeAt <= sessionWindow;
  const recent = state.lastAt !== undefined && now - state.lastAt <= followFor;
  const chatterLimit =
    (session?.sideTalkCount ?? 0) >= 3 ? sustainedChatterFor : chatterFor;
  const roomChatter = Boolean(
    session &&
    session.lastRejectedAt !== undefined &&
    now - session.lastRejectedAt <= chatterLimit &&
    session.lastRejectedAt >= (session.lastAcceptedAt ?? 0),
  );
  return {
    session,
    acceptedCount,
    established,
    sessionFresh,
    recent,
    roomChatter,
  };
}

function confirmPrompt(text) {
  return `Did you mean “${text}”? Say yes to run it.`;
}

// Whether a sentence is clearly directed at TB without a wake phrase, using
// local evidence about both the utterance and the recent exchange.
function directed(state, text, hooks = {}) {
  const now = state.now ?? Date.now();
  const said = plain(text);
  if (!said || said.length > longest) return false;
  if (quoted.test(text) || overlap.test(text)) return false;
  if (thirdPerson.test(said) || mentionsWake.test(text)) return false;
  const addressed = leadingNamed.exec(said);
  if (addressed) {
    const rest = said.slice(addressed[0].length).trim();
    if (!rest) return false;
    return (
      imperative.test(rest) ||
      hasCorrection(rest) ||
      nowThen.test(rest) ||
      anaphora.test(rest) ||
      /^stop(?: listening(?: now)?)?$/.test(rest)
    );
  }
  if (named.test(said)) {
    const body = said.replace(named, "").trim();
    return Boolean(
      body &&
      (imperative.test(body) || hasCorrection(body)) &&
      !smallTalk.test(said) &&
      !incidentalStop.test(body),
    );
  }
  if (modalAsk.test(said) || socialAddress.test(said)) return false;
  if (incidentalStop.test(said)) return false;
  if (smallTalk.test(said) && !anaphora.test(said)) return false;

  const { established, sessionFresh, recent, roomChatter } = sessionSignals(
    state,
    now,
  );
  const contextual = Boolean(
    state.active || recent || (established && sessionFresh && !roomChatter),
  );
  if (hasCorrection(said) && contextual) return true;

  if (nowThen.test(said)) {
    const body = said.replace(
      /^(?:now|then|next|ok(?:ay)?|so|and)\b[\s,]*/,
      "",
    );
    if (imperative.test(body) && anaphora.test(body) && contextual) return true;
    if (
      concreteCommand(body, hooks) &&
      (recent || (established && sessionFresh)) &&
      !roomChatter &&
      !state.active
    )
      return true;
  }

  return Boolean(
    established &&
    sessionFresh &&
    !state.active &&
    !roomChatter &&
    concreteCommand(text, hooks),
  );
}

function disqualifiedHard(text) {
  const trimmed = text.trim();
  const said = plain(text);
  if (!said) return "empty";
  if (filler.test(trimmed)) return "filler";
  if (noiseToken.test(trimmed) || noiseOrFiller.test(trimmed)) return "noise";
  if (overlap.test(text)) return "overlap";
  return null;
}

// Anything that must never be accepted, whatever method would have taken it.
function disqualified(text) {
  const hard = disqualifiedHard(text);
  if (hard) return hard;
  if (quoted.test(text)) return "quoted";
  return null;
}

// text: the final local transcript of one utterance.
// state: { now, armedUntil, wakeEnabled, wakeUntil, wakeFree, active, lastAt,
//          question: { until, text, options },
//          confirm: { until, text, prompt },
//          session: { acceptedCount, lastAcceptedAt, lastCompletedAt,
//                     lastRejectedAt, sideTalkCount, lastCommand } }
// hooks: { wakeCommand(text), knownCommand(text), knownApps() }
function gate({ text, state, hooks = {} }) {
  const now = state.now ?? Date.now();
  const said = typeof text === "string" ? text.trim() : "";
  const hardWhy = disqualifiedHard(said);
  if (hardWhy) return { accept: false, reason: hardWhy };
  const lower = plain(said);

  // Leading wake phrases run before explicit arming so a bare wake right
  // after clicking the mic arms the eight-second window instead of submitting
  // a task, an inline wake strips its prefix while preserving the rest, and
  // noise/filler after removing the wake prefix never routes as a command.
  const parseWake = hooks.wakeCommand ?? defaultWakeCommand;
  const leadingWake = parseWake(said);
  if (leadingWake !== undefined) {
    if (!state.wakeEnabled) return { accept: false, reason: "not-addressed" };
    if (leadingWake === "")
      return { accept: false, reason: "wake-armed", wake: true };
    const suffixWhy = disqualified(leadingWake);
    if (suffixWhy) return { accept: false, reason: suffixWhy };
    return { accept: true, method: "wake", text: leadingWake, reason: "wake" };
  }

  // 1. Explicit arming or a held button. One utterance, then it is spent.
  // Allow user requests that embed or quote a wake phrase (e.g. "write an
  // email that says hey TV fans welcome"), while still rejecting pure
  // reported speech or standalone quoted utterances.
  if (state.armedUntil > now) {
    if (reportedSpeech.test(said) || standaloneQuote.test(said))
      return {
        accept: false,
        reason: quoted.test(said) ? "quoted" : "not-addressed",
      };
    return { accept: true, method: "explicit", text: said, reason: "armed" };
  }

  if (quoted.test(said)) return { accept: false, reason: "quoted" };
  if (mentionsWake.test(said))
    return { accept: false, reason: "not-addressed" };

  // 2. The eight-second wake window after a bare wake phrase.
  if (state.wakeEnabled) {
    // The phrase inside a sentence is somebody talking about it.
    if (thirdPerson.test(lower))
      return { accept: false, reason: "not-addressed" };
    if (state.wakeUntil > now)
      return {
        accept: true,
        method: "wake",
        text: said,
        reason: "wake-window",
      };
  }

  // 3. Voice confirmation for a recent ambiguous plausible request.
  const pending = state.confirm;
  if (pending && pending.until > now) {
    if (confirmYes.test(lower))
      return {
        accept: true,
        method: "confirm",
        text: pending.text,
        reason: "confirmed",
      };
    if (confirmNo.test(lower))
      return { accept: false, clearConfirm: true, reason: "confirm-declined" };
  }

  // 4. TB asked an ordinary question a moment ago.
  const question = state.question;
  if (question && question.until > now && answers(question, said))
    return { accept: true, method: "question", text: said, reason: "answer" };

  // 5. Wake-free multi-signal classification.
  if (!state.wakeFree) return { accept: false, reason: "not-addressed" };
  if (lower.length > longest) return { accept: false, reason: "not-addressed" };
  if (thirdPerson.test(lower)) return { accept: false, reason: "third-person" };
  if (mentionsWake.test(said))
    return { accept: false, reason: "not-addressed" };

  // Explicitly named TB ("TB, open Calculator", "TB, stop").
  const addressed = leadingNamed.exec(lower);
  if (addressed) {
    const rest = lower.slice(addressed[0].length).trim();
    if (
      rest &&
      (imperative.test(rest) ||
        hasCorrection(rest) ||
        nowThen.test(rest) ||
        anaphora.test(rest) ||
        /^stop(?: listening(?: now)?)?$/.test(rest))
    )
      return {
        accept: true,
        method: "follow-up",
        text: said,
        reason: "addressed",
      };
    return { accept: false, reason: "not-addressed" };
  }
  if (named.test(lower)) {
    const body = lower.replace(named, "").trim();
    if (
      body &&
      (imperative.test(body) || hasCorrection(body)) &&
      !smallTalk.test(lower) &&
      !incidentalStop.test(body)
    )
      return {
        accept: true,
        method: "follow-up",
        text: said,
        reason: "addressed",
      };
    return { accept: false, reason: "not-addressed" };
  }

  if (incidentalStop.test(lower))
    return { accept: false, reason: "incidental-stop" };
  if (modalAsk.test(lower) || socialAddress.test(lower))
    return { accept: false, reason: "side-talk" };
  if (smallTalk.test(lower) && !anaphora.test(lower))
    return { accept: false, reason: "side-talk" };

  const signals = sessionSignals(state, now);
  const contextual = Boolean(
    state.active ||
    signals.recent ||
    (signals.established && signals.sessionFresh && !signals.roomChatter),
  );

  if (hasCorrection(lower) && contextual)
    return {
      accept: true,
      method: "follow-up",
      text: said,
      reason: "correction",
    };

  if (nowThen.test(lower)) {
    const body = lower.replace(
      /^(?:now|then|next|ok(?:ay)?|so|and)\b[\s,]*/,
      "",
    );
    if (imperative.test(body) && anaphora.test(body) && contextual)
      return {
        accept: true,
        method: "follow-up",
        text: said,
        reason: "directed",
      };
    if (concreteCommand(body, hooks)) {
      if (
        (signals.recent || (signals.established && signals.sessionFresh)) &&
        !signals.roomChatter &&
        !state.active
      )
        return {
          accept: true,
          method: "follow-up",
          text: said,
          reason: "directed",
        };
      if (signals.session)
        return {
          accept: false,
          confirm: true,
          text: said,
          reason: "ambiguous",
          prompt: confirmPrompt(said),
        };
    }
  }

  if (concreteCommand(said, hooks)) {
    if (
      signals.established &&
      signals.sessionFresh &&
      !state.active &&
      !signals.roomChatter
    )
      return {
        accept: true,
        method: "conversation",
        text: said,
        reason: "established-command",
      };
    if (signals.session)
      return {
        accept: false,
        confirm: true,
        text: said,
        reason: "ambiguous",
        prompt: confirmPrompt(said),
      };
  }

  return { accept: false, reason: "not-addressed" };
}

// "Stop listening" only counts when it was addressed to TB. A sentence that
// merely contains the word stop does nothing.
function stopListening({ text, method }) {
  const said = plain(text);
  const direct = /^(?:stop listening(?: now)?)$/i.test(said);
  if (direct) return method === "explicit" || method === "wake";
  const addressed = leadingNamed.exec(said);
  if (!addressed) return false;
  return /^(?:stop listening(?: now)?)$/i.test(
    said.slice(addressed[0].length).trim(),
  );
}

module.exports = {
  gate,
  stopListening,
  answers,
  directed,
  concreteCommand,
  disqualified,
  plain,
  answerFor,
  followFor,
  confirmFor,
  chatterFor,
  sustainedChatterFor,
  sessionWindow,
};
