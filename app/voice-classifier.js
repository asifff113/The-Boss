// Observation-only offline directed-speech classifier for TB-09.
// Combines dialogue state, transcript grounding, optional ASR confidence,
// and optional acoustic cues to separate directed commands from room chatter,
// media audio, and low-confidence hallucinations.
//
// This module never routes commands, invokes a planner, mutates a checkpoint,
// or changes live app behavior. Use observeVoiceGate() to compare decisions
// side by side against the existing baseline gate().

const {
  gate,
  answers,
  concreteCommand,
  disqualified,
  plain,
  followFor,
  chatterFor,
  sustainedChatterFor,
  sessionWindow,
} = require("./voice-gate");
const { wakeCommand: defaultWakeCommand } = require("./wake-phrase");

const longest = 220;

// Local wake parser supporting both "Hey TB" and "Hey TV" (compact/punctuated
// spellings, repeated wakes, and TV-talk rejection) so TB-09 stays accurate
// independently of PR #15's merge order.
const wakeTarget = "t[.\\s-]*[bv]";
const wakeBoundary = "(?=$|[\\s,!?;:—:]|-(?!\\w)|\\.(?=$|[\\s.,!?;:—:]))";
const wakePrefix = new RegExp(
  `^hey[\\s,]*(${wakeTarget})${wakeBoundary}([\\s.,!?;:—:-]*)`,
  "i",
);
const tvTalkNoun =
  /^(?:shows?|series|channels?|guides?|remotes?|screens?|volume|news|stations?|networks?|commercials?|ads?|programs?|schedules?|sets?|stands?|mounts?|rooms?|episodes?|movies?|broadcasts?|cable|antennas?|signals?|hosts?|stars?|actors?|ratings?|reviews?|clips?|studios?|monitors?|displays?|dinners?)\b/i;
const tvShowCommand =
  /^show\s+(?:me|numbers|tasks|all|the|my|window|windows|desktop|help|settings|history|preview)\b/i;
const tvCommandStart =
  /^(?:open|close|click|press|select|scroll|type|copy|paste|move|drag|search|point|read|write|draft|reply|send|save|delete|run|play|pause|resume|stop|start|launch|switch|find|go|make|change|turn|set|put|use|fill|choose|pick|bring|navigate|zoom|minimize|maximize|undo|redo|refresh|reload|print|download|upload|install|remove|add|create|rename|sort|filter|take|clear|hide|mute|unmute|cancel|list|check|preview|summarize|explain|translate|remind|help|please|can\s+you|could\s+you|would\s+you|what|how|who|where|when)\b/i;
const noiseToken = /^(?:(?:\[[^\]]+\]|\([^)]+\)|♪[\s♪]*)[\s.,!?…]*)+$/;
const noiseOrFiller =
  /^(?:(?:u+[hm]+|a+h+|o+h+|e+h+|e+r+m?|h+m+|m+(?:-?h+m+)?|\[[^\]]+\]|\([^)]+\)|♪[\s♪]*)[\s.,!?…]*)+$/i;
const interpersonalQuestion = /^(?:did|have|are|do|were)\s+you\b/i;
const householdErrandAction =
  /\b(?:bring|pass|hand|fetch|toss|grab)\s+me\b|\b(?:dog|cat|kids?|children|baby|oven|stove|fridge|microwave|dishwasher|laundry|trash|garbage|dishes|door|thermostat|car|keys|groceries|charger)\b/i;
const digitalContext =
  /\b(?:file|files|tab|tabs|screen|email|report|calendar|meeting|window|windows|app|apps|doc|docs|document|message|link|page|browser|computer|laptop|desktop|settings|row|column|folder)\b/i;

function isPunctuationSeparated(token, separator) {
  if (/[,!?;:—:-]/.test(separator)) return true;
  if (separator.includes(".") && !token.endsWith(".")) return true;
  return false;
}

function parseWakePhrase(text) {
  const words = text.trim();
  const first = wakePrefix.exec(words);
  if (!first) return undefined;
  let lastToken = first[1];
  let lastSeparator = first[2];
  let rest = words.slice(first[0].length).trim();
  for (;;) {
    const again = wakePrefix.exec(rest);
    if (!again) break;
    lastToken = again[1];
    lastSeparator = again[2];
    rest = rest.slice(again[0].length).trim();
  }
  if (rest === "") return "";
  const lastWasTv = /v\.?$/i.test(lastToken);
  if (lastWasTv && !isPunctuationSeparated(lastToken, lastSeparator)) {
    if (noiseOrFiller.test(rest)) return rest;
    if (tvTalkNoun.test(rest) && !tvShowCommand.test(rest)) return undefined;
    if (!tvShowCommand.test(rest) && !tvCommandStart.test(rest))
      return undefined;
  }
  return rest;
}

function disqualifiedTranscript(text) {
  const trimmed = String(text ?? "").trim();
  const why = disqualified(trimmed);
  if (why) return why;
  if (noiseToken.test(trimmed) || noiseOrFiller.test(trimmed)) return "noise";
  if (singleQuoted.test(trimmed)) return "quoted";
  return null;
}

const singleQuoted = /(?<!\w)[\u2018'][^\u2018'\u2019]+[\u2019'](?!\w)/;
const trailingVocative =
  /,\s*(?:sarah|john|mike|alex|sam|mom|dad|bro|dude|man|guys|babe|honey|mate|friend)\b[.!?]*$/i;

// Common room-conversation topics and addressee phrases that should not be
// treated as task corrections or appended desktop commands.
const roomContextLeak =
  /\b(?:meeting|coffee|lunch|dinner|pizza|weather|baby|tonight|tomorrow|mom|dad|shirt|car|movie|restaurant|charger|door|fridge|phone|get home|sleeping|tea|breakfast|traffic|flight|text mom|call dad|let's|you want|are we|food|john|sarah|mike|alex|sam|friend|jacket|keys|groceries|package|uber|taxi)\b/i;

const thirdPerson =
  /\b(?:(?:he|she|they|we)\s+(?:said|says|asked|asks|wants|think|thinks)\b|tell (?:him|her|them)\b)/;
const modalAsk =
  /^(?:could|can|would|will|do|don't|should)\s+(?:you|we|somebody|someone|anyone|they|he|she)\b/;
const socialAddress =
  /^(?:hey|hi|hello|excuse me|yo)\s+(?!t[.\s-]*b\b|the boss\b)[a-z]+|\b(?:pass me|hand me|give me the|call (?:him|her|them|mom|dad)|let's go|are you ready|did you see|have you seen|do you want|can i get)\b/;
const incidentalStop =
  /^(?:stop|stop (?:it|that|talking|doing that|now)|stop the (?:video|music|song|audio|car|noise)|hold on|wait a (?:sec|second|minute|moment))$/;
const smallTalk =
  /^(?:what(?:'s| is| are| do| does| did)|how(?:'s| is| are| do| does)|why|who|where|when|which)\b/;
const anaphora =
  /\b(?:it|its|that|this|them|those|these|the same|there|here|the other one|the first one|the second one|the last one|again|instead)\b/;
const nowThen = /^(?:now|then|next|ok(?:ay)?|so|and)\b/;
const named = /\b(?:tb|t\.b\.|the boss)\b/;
const leadingNamed = /^(?:t[.\s-]*b|the boss)\b[\s,:;-]*/i;
const mentionsWake = /\bhey[\s,]*t[.\s-]*[bv]\b/i;

const imperative =
  /^(?:open|close|click|press|select|scroll|type|copy|paste|move|drag|search|show|point|read|send|save|delete|run|play|pause|stop|start|launch|switch|find|go|make|change|turn|put|use|fill|choose|pick|bring|navigate|zoom|minimize|maximize|undo|redo|refresh|reload|print|download|upload|install|remove|add|create|rename|sort|filter|take|clear|hide)\b/;
const imperativeAnywhere =
  /\b(?:open|close|click|press|select|scroll|type|copy|paste|move|drag|search|show|point|read|send|save|delete|run|play|pause|stop|start|launch|switch|find|go|make|change|turn|put|use|fill|choose|pick|bring|navigate|zoom|minimize|maximize|undo|redo|refresh|reload)\b/;

const correctionLead =
  /^(?:no|nope|not|actually|wait|sorry|but|rather)\b[\s,]+(.+)$/;
const correctionPhrase =
  /^(?:i (?:mean|meant|said))\b[\s,]+(.+)$|\b(?:instead|not that|wrong one|other one)\b/;
const taskOrdinal =
  /\b(?:the other one|other one|wrong one|not that|the (?:first|second|third|last|left|right|top|bottom) one|that one|this one)\b/;
const uiQualifier =
  /\b(?:red|blue|green|yellow|black|white|dark|light|up|down|left|right|top|bottom|larger|smaller|bigger|tab|window|button|box|field|page|settings|menu|folder|file|zoom)\b/;
const knownTargetWords =
  /\b(?:calculator|notepad|notes|textedit|chrome|edge|brave|firefox|browser|settings|explorer|finder|downloads|documents|desktop|terminal|powershell|vscode|word|excel|powerpoint|outlook|teams|slack|discord|spotify|gmail|calendar|github|youtube)\b/;

const confirmYes =
  /^(?:(?:t[.\s-]*b|the boss)[\s,]+)?(?:(?:yes|yeah|yep|yup|sure)(?:[\s,]+(?:please|do it|run it|go ahead|open it|for you|that's for you))?|do it|run it|go ahead|please do|that's for you|i meant you|for you)(?:[\s,]+(?:t[.\s-]*b|the boss))?$/;
const confirmNo =
  /^(?:(?:t[.\s-]*b|the boss)[\s,]+)?(?:(?:no|nope|nah)(?:[\s,]+(?:thanks|thank you|not you|not for you|never ?mind|ignore(?: that| it)?|leave it))?|not you|not for you|never ?mind|cancel|ignore(?: that| it)?|don't|leave it)(?:[\s,]+(?:t[.\s-]*b|the boss))?$/;

const stopWords = new Set([
  "the",
  "a",
  "an",
  "to",
  "in",
  "on",
  "for",
  "and",
  "or",
  "of",
  "it",
  "that",
  "this",
  "is",
  "at",
  "by",
  "no",
  "not",
  "yes",
  "wait",
  "sorry",
  "actually",
  "i",
  "mean",
  "meant",
  "said",
  "my",
  "me",
]);

function confirmPrompt(text) {
  return `Did you mean “${text}”? Say yes to run it.`;
}

function hasRoomContextLeak(said) {
  return roomContextLeak.test(plain(String(said ?? "")));
}

function meaningfulWords(text) {
  return new Set(
    plain(String(text ?? ""))
      .split(/\s+/)
      .filter((w) => w.length >= 3 && !stopWords.has(w)),
  );
}

function overlapsLastCommand(said, lastCommand) {
  if (!lastCommand) return false;
  const prev = meaningfulWords(lastCommand);
  if (!prev.size) return false;
  for (const word of meaningfulWords(said)) {
    if (prev.has(word)) return true;
  }
  return false;
}

function isTaskGroundedCorrection(said, state = {}, hooks = {}) {
  const lower = plain(String(said ?? ""));
  if (!lower || hasRoomContextLeak(lower)) return false;
  const lead = correctionLead.exec(lower);
  const phrase = correctionPhrase.exec(lower);
  if (!lead && !phrase) return false;
  const rest = (lead?.[1] ?? phrase?.[1] ?? lower).trim();
  if (!rest) return false;
  if (
    imperativeAnywhere.test(rest) ||
    taskOrdinal.test(lower) ||
    knownTargetWords.test(rest) ||
    concreteCommand(rest, hooks) ||
    (/\binstead\b/.test(lower) && uiQualifier.test(lower)) ||
    overlapsLastCommand(rest, state.session?.lastCommand)
  )
    return true;
  return false;
}

function extractDialogueSignals(state, now) {
  const session = state.session ?? null;
  const acceptedCount = session?.acceptedCount ?? 0;
  const established = acceptedCount >= 1;
  const lastExchangeAt = Math.max(
    session?.lastAcceptedAt ?? -Infinity,
    session?.lastCompletedAt ?? -Infinity,
    state.lastAt ?? -Infinity,
  );
  const silenceMs = Number.isFinite(lastExchangeAt)
    ? Math.max(0, now - lastExchangeAt)
    : Infinity;
  const sessionFresh = established && silenceMs <= sessionWindow;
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
    active: Boolean(state.active),
    silenceMs,
  };
}

function extractRecognitionSignals(recognition) {
  const has = recognition && typeof recognition === "object";
  const confidence =
    has && typeof recognition.confidence === "number"
      ? recognition.confidence
      : null;
  const noSpeechProb =
    has && typeof recognition.noSpeechProb === "number"
      ? recognition.noSpeechProb
      : null;
  const lowConfidence =
    (confidence !== null && confidence < 0.45) ||
    (noSpeechProb !== null && noSpeechProb > 0.75);
  const borderlineConfidence =
    confidence !== null && confidence >= 0.45 && confidence < 0.62;
  return {
    available: Boolean(confidence !== null || noSpeechProb !== null),
    confidence,
    noSpeechProb,
    lowConfidence,
    borderlineConfidence,
  };
}

function extractAcousticSignals(acoustic) {
  const has = acoustic && typeof acoustic === "object";
  const snrDb =
    has && typeof acoustic.snrDb === "number" ? acoustic.snrDb : null;
  const speechRatio =
    has && typeof acoustic.speechRatio === "number"
      ? acoustic.speechRatio
      : null;
  const farField = has && acoustic.farField === true;
  const backgroundMedia = has && acoustic.backgroundMedia === true;
  const speakerMatch =
    has && typeof acoustic.speakerMatch === "number"
      ? acoustic.speakerMatch
      : null;
  const lowSnr = snrDb !== null && snrDb < 3;
  const lowSpeechRatio = speechRatio !== null && speechRatio < 0.25;
  const otherSpeaker = speakerMatch !== null && speakerMatch < 0.35;
  const mediaOrFar = backgroundMedia || farField || lowSnr || lowSpeechRatio;
  return {
    available: Boolean(
      snrDb !== null ||
      speechRatio !== null ||
      speakerMatch !== null ||
      farField ||
      backgroundMedia,
    ),
    snrDb,
    speechRatio,
    farField,
    backgroundMedia,
    speakerMatch,
    mediaOrFar,
    otherSpeaker,
    degraded: mediaOrFar || otherSpeaker,
  };
}

function classifyDirectedSpeech({
  text,
  state = {},
  hooks = {},
  recognition = null,
  acoustic = null,
}) {
  const now = state.now ?? Date.now();
  const said = typeof text === "string" ? text.trim() : "";
  const dialogue = extractDialogueSignals(state, now);
  const rec = extractRecognitionSignals(recognition);
  const ac = extractAcousticSignals(acoustic);
  const lower = plain(said);
  const roomLeak = hasRoomContextLeak(lower);
  const vocative = trailingVocative.test(said);
  const concrete =
    !roomLeak && !vocative && concreteCommand(said, hooks) === true;
  const taskGrounded = isTaskGroundedCorrection(lower, state, hooks);

  const signals = {
    dialogue: {
      established: dialogue.established,
      sessionFresh: dialogue.sessionFresh,
      recent: dialogue.recent,
      roomChatter: dialogue.roomChatter,
      active: dialogue.active,
      silenceMs: dialogue.silenceMs,
    },
    transcript: {
      kind: "none",
      taskGrounded,
      roomLeak,
      vocative,
      concrete,
    },
    recognition: rec,
    acoustic: ac,
  };

  // Hard disqualifiers (including single-quoted mentions and noise tokens)
  // never accept or confirm.
  const why = disqualifiedTranscript(said);
  if (why) return { accept: false, reason: why, signals };

  // 1. Leading wake phrase (checked before explicit arming so bare wake never submits a task).
  // Strong negative audio evidence (background media, very low confidence, high noSpeechProb)
  // and noise/filler suffixes are enforced on this wake path too.
  if (state.wakeEnabled) {
    const localWake = parseWakePhrase(said);
    const hookWake =
      hooks.wakeCommand && hooks.wakeCommand !== defaultWakeCommand
        ? hooks.wakeCommand(said)
        : undefined;
    const addressed = localWake !== undefined ? localWake : hookWake;
    if (addressed !== undefined) {
      if (rec.lowConfidence)
        return { accept: false, reason: "low-confidence", signals };
      if (ac.backgroundMedia)
        return { accept: false, reason: "background-media", signals };
      if (addressed === "") {
        signals.transcript.kind = "wake-bare";
        return { accept: false, reason: "wake-armed", wake: true, signals };
      }
      const suffixWhy = disqualifiedTranscript(addressed);
      if (suffixWhy) return { accept: false, reason: suffixWhy, signals };
      signals.transcript.kind = "wake-inline";
      return {
        accept: true,
        method: "wake",
        text: addressed,
        reason: "wake",
        signals,
      };
    }
  }

  // 2. Explicit arming or held mic button.
  if (state.armedUntil > now) {
    signals.transcript.kind = "explicit";
    return {
      accept: true,
      method: "explicit",
      text: said,
      reason: "armed",
      signals,
    };
  }

  // 3. Open 8-second wake window.
  // Enforce strong negative audio evidence and reject clear side-talk aimed at
  // other people in the room. Because the user just addressed TB, polite
  // requests are accepted by default rather than filtered by a fixed verb list,
  // while ambiguous household/physical-errand requests ask for confirmation.
  if (state.wakeEnabled) {
    if (mentionsWake.test(said) || thirdPerson.test(lower))
      return { accept: false, reason: "not-addressed", signals };
    if (state.wakeUntil > now) {
      if (rec.lowConfidence)
        return { accept: false, reason: "low-confidence", signals };
      if (ac.backgroundMedia)
        return { accept: false, reason: "background-media", signals };
      if (
        vocative ||
        socialAddress.test(lower) ||
        interpersonalQuestion.test(lower) ||
        (roomLeak && correctionLead.test(lower)) ||
        (roomLeak &&
          !modalAsk.test(lower) &&
          !imperative.test(lower) &&
          !digitalContext.test(lower))
      ) {
        return { accept: false, reason: "side-talk", signals };
      }
      if (
        modalAsk.test(lower) &&
        householdErrandAction.test(lower) &&
        !digitalContext.test(lower)
      ) {
        return {
          accept: false,
          confirm: true,
          text: said,
          reason: "ambiguous-wake-window",
          prompt: confirmPrompt(said),
          signals,
        };
      }
      signals.transcript.kind = "wake-window";
      return {
        accept: true,
        method: "wake",
        text: said,
        reason: "wake-window",
        signals,
      };
    }
  }

  // 4. Voice confirmation for a pending ambiguous request.
  const pending = state.confirm;
  if (pending && pending.until > now) {
    if (confirmYes.test(lower)) {
      if (rec.lowConfidence)
        return { accept: false, reason: "low-confidence", signals };
      if (ac.backgroundMedia)
        return { accept: false, reason: "background-media", signals };
      signals.transcript.kind = "confirm-yes";
      return {
        accept: true,
        method: "confirm",
        text: pending.text,
        reason: "confirmed",
        signals,
      };
    }
    if (confirmNo.test(lower)) {
      signals.transcript.kind = "confirm-no";
      return {
        accept: false,
        clearConfirm: true,
        reason: "confirm-declined",
        signals,
      };
    }
  }

  // 5. Direct answer to TB's own question.
  const question = state.question;
  if (question && question.until > now && answers(question, said)) {
    if (rec.lowConfidence)
      return { accept: false, reason: "low-confidence", signals };
    if (ac.backgroundMedia)
      return { accept: false, reason: "background-media", signals };
    signals.transcript.kind = "question-answer";
    return {
      accept: true,
      method: "question",
      text: said,
      reason: "answer",
      signals,
    };
  }

  // 6. Wake-free multi-signal classification.
  if (!state.wakeFree)
    return { accept: false, reason: "not-addressed", signals };
  if (lower.length > longest)
    return { accept: false, reason: "not-addressed", signals };
  if (thirdPerson.test(lower))
    return { accept: false, reason: "third-person", signals };
  if (mentionsWake.test(said))
    return { accept: false, reason: "not-addressed", signals };

  // Conservative recognition and acoustic gates: never authorize on their own.
  if (rec.lowConfidence)
    return { accept: false, reason: "low-confidence", signals };
  if (ac.backgroundMedia)
    return { accept: false, reason: "background-media", signals };

  // Explicitly named TB ("TB, open Calculator", "TB, stop").
  const addressed = leadingNamed.exec(lower);
  if (addressed) {
    const rest = lower.slice(addressed[0].length).trim();
    if (
      rest &&
      (imperative.test(rest) ||
        isTaskGroundedCorrection(rest, state, hooks) ||
        nowThen.test(rest) ||
        anaphora.test(rest) ||
        /^stop(?: listening(?: now)?)?$/.test(rest))
    ) {
      signals.transcript.kind = "addressed";
      return {
        accept: true,
        method: "follow-up",
        text: said,
        reason: "addressed",
        signals,
      };
    }
    return { accept: false, reason: "not-addressed", signals };
  }
  if (named.test(lower)) {
    const body = lower.replace(named, "").trim();
    if (
      body &&
      (imperative.test(body) || isTaskGroundedCorrection(body, state, hooks)) &&
      !smallTalk.test(lower) &&
      !incidentalStop.test(body)
    ) {
      signals.transcript.kind = "addressed";
      return {
        accept: true,
        method: "follow-up",
        text: said,
        reason: "addressed",
        signals,
      };
    }
    return { accept: false, reason: "not-addressed", signals };
  }

  if (incidentalStop.test(lower))
    return { accept: false, reason: "incidental-stop", signals };
  if (modalAsk.test(lower) || socialAddress.test(lower) || vocative)
    return { accept: false, reason: "side-talk", signals };
  if (smallTalk.test(lower) && !anaphora.test(lower))
    return { accept: false, reason: "side-talk", signals };

  const contextual = Boolean(
    dialogue.active ||
    dialogue.recent ||
    (dialogue.established && dialogue.sessionFresh && !dialogue.roomChatter),
  );
  const degraded = rec.borderlineConfidence || ac.degraded;

  // Task-grounded corrections only (ordinary room "No, the meeting..." is rejected).
  if (taskGrounded && contextual) {
    signals.transcript.kind = "correction";
    if (degraded) return { accept: false, reason: "degraded-audio", signals };
    return {
      accept: true,
      method: "follow-up",
      text: said,
      reason: "correction",
      signals,
    };
  }

  if (nowThen.test(lower) && !roomLeak) {
    const body = lower.replace(
      /^(?:now|then|next|ok(?:ay)?|so|and)\b[\s,]*/,
      "",
    );
    if (imperative.test(body) && anaphora.test(body) && contextual) {
      signals.transcript.kind = "continuation";
      if (degraded) return { accept: false, reason: "degraded-audio", signals };
      return {
        accept: true,
        method: "follow-up",
        text: said,
        reason: "directed",
        signals,
      };
    }
    if (!vocative && concreteCommand(body, hooks)) {
      signals.transcript.kind = "directed-command";
      if (
        (dialogue.recent || (dialogue.established && dialogue.sessionFresh)) &&
        !dialogue.roomChatter &&
        !dialogue.active &&
        !degraded
      )
        return {
          accept: true,
          method: "follow-up",
          text: said,
          reason: "directed",
          signals,
        };
      if (dialogue.session)
        return {
          accept: false,
          confirm: true,
          text: said,
          reason: degraded ? "ambiguous-audio" : "ambiguous",
          prompt: confirmPrompt(said),
          signals,
        };
    }
  }

  if (concrete) {
    signals.transcript.kind = "concrete-command";
    if (
      dialogue.established &&
      dialogue.sessionFresh &&
      !dialogue.active &&
      !dialogue.roomChatter &&
      !degraded
    )
      return {
        accept: true,
        method: "conversation",
        text: said,
        reason: "established-command",
        signals,
      };
    if (dialogue.session)
      return {
        accept: false,
        confirm: true,
        text: said,
        reason: degraded ? "ambiguous-audio" : "ambiguous",
        prompt: confirmPrompt(said),
        signals,
      };
  }

  return {
    accept: false,
    reason: roomLeak ? "room-context" : "not-addressed",
    signals,
  };
}

function decisionKind(verdict) {
  if (verdict?.accept) return "accept";
  if (verdict?.confirm) return "confirm";
  return "reject";
}

// Run baseline gate() and candidate classifier side by side with zero side effects.
function observeVoiceGate({
  text,
  state,
  hooks = {},
  recognition = null,
  acoustic = null,
}) {
  const live = gate({ text, state, hooks });
  const candidate = classifyDirectedSpeech({
    text,
    state,
    hooks,
    recognition,
    acoustic,
  });
  const liveKind = decisionKind(live);
  const candidateKind = decisionKind(candidate);
  const agreement = liveKind === candidateKind;
  return {
    live,
    candidate,
    agreement,
    delta: agreement ? null : `${liveKind}->${candidateKind}`,
  };
}

function emptyBucket(simulatedHours) {
  return {
    total: 0,
    expectedAccept: 0,
    expectedReject: 0,
    expectedConfirm: 0,
    simulatedHours,
    falseActions: 0,
    falseActionsPerHour: 0,
    missedCommands: 0,
    missedCommandRate: 0,
    missedClarifications: 0,
    missedClarificationRate: 0,
    downgradedCommands: 0,
    excessConfirmations: 0,
    excessConfirmationRate: 0,
    correctAccepts: 0,
    correctRejects: 0,
    correctConfirms: 0,
    precision: 0,
    recall: 0,
  };
}

function finalizeBucket(bucket) {
  const accepted = bucket.correctAccepts + bucket.falseActions;
  bucket.falseActionsPerHour =
    bucket.simulatedHours > 0
      ? Math.round((bucket.falseActions / bucket.simulatedHours) * 100) / 100
      : 0;
  bucket.missedCommandRate =
    bucket.expectedAccept > 0
      ? Math.round((bucket.missedCommands / bucket.expectedAccept) * 1000) /
        1000
      : 0;
  bucket.missedClarificationRate =
    bucket.expectedConfirm > 0
      ? Math.round(
          (bucket.missedClarifications / bucket.expectedConfirm) * 1000,
        ) / 1000
      : 0;
  bucket.excessConfirmationRate =
    bucket.expectedReject > 0
      ? Math.round(
          (bucket.excessConfirmations / bucket.expectedReject) * 1000,
        ) / 1000
      : 0;
  bucket.precision =
    accepted > 0
      ? Math.round((bucket.correctAccepts / accepted) * 1000) / 1000
      : 1;
  bucket.recall =
    bucket.expectedAccept > 0
      ? Math.round((bucket.correctAccepts / bucket.expectedAccept) * 1000) /
        1000
      : 1;
  return bucket;
}

function scoreVerdict(bucket, expected, verdict) {
  const actual = decisionKind(verdict);
  bucket.total++;
  if (expected === "accept") {
    bucket.expectedAccept++;
    if (actual === "accept") bucket.correctAccepts++;
    else if (actual === "confirm") bucket.downgradedCommands++;
    else bucket.missedCommands++;
  } else if (expected === "reject") {
    bucket.expectedReject++;
    if (actual === "reject") bucket.correctRejects++;
    else if (actual === "confirm") bucket.excessConfirmations++;
    else bucket.falseActions++;
  } else if (expected === "confirm") {
    bucket.expectedConfirm++;
    if (actual === "confirm") bucket.correctConfirms++;
    else if (actual === "accept") bucket.falseActions++;
    else bucket.missedClarifications++;
  }
}

function evaluateCorpus(cases, { simulatedHours = 2 } = {}) {
  if (
    typeof simulatedHours !== "number" ||
    !Number.isFinite(simulatedHours) ||
    simulatedHours <= 0
  ) {
    throw new RangeError("simulatedHours must be a positive finite number");
  }
  const makeTracker = () => ({
    overall: emptyBucket(simulatedHours),
    groups: {},
  });
  const baseline = makeTracker();
  const candidate = makeTracker();
  const wakeWindowBaseline = emptyBucket(simulatedHours);
  const wakeWindowCandidate = emptyBucket(simulatedHours);
  let wakeWindowCases = 0;
  const disagreements = [];

  for (const item of cases) {
    const group = item.group || "default";
    baseline.groups[group] ??= emptyBucket(simulatedHours);
    candidate.groups[group] ??= emptyBucket(simulatedHours);

    const observed = observeVoiceGate({
      text: item.text,
      state: item.state,
      hooks: item.hooks,
      recognition: item.recognition,
      acoustic: item.acoustic,
    });
    scoreVerdict(baseline.overall, item.expected, observed.live);
    scoreVerdict(baseline.groups[group], item.expected, observed.live);
    scoreVerdict(candidate.overall, item.expected, observed.candidate);
    scoreVerdict(candidate.groups[group], item.expected, observed.candidate);
    if (item.state && item.state.wakeUntil > (item.state.now ?? 0)) {
      wakeWindowCases++;
      scoreVerdict(wakeWindowBaseline, item.expected, observed.live);
      scoreVerdict(wakeWindowCandidate, item.expected, observed.candidate);
    }

    if (!observed.agreement) {
      disagreements.push({
        id: item.id,
        group,
        text: item.text,
        expected: item.expected,
        delta: observed.delta,
        baselineReason: observed.live.reason,
        candidateReason: observed.candidate.reason,
      });
    }
  }

  for (const tracker of [baseline, candidate]) {
    finalizeBucket(tracker.overall);
    for (const key of Object.keys(tracker.groups))
      finalizeBucket(tracker.groups[key]);
  }
  finalizeBucket(wakeWindowBaseline);
  finalizeBucket(wakeWindowCandidate);

  return {
    simulatedHours,
    assumedHoursDenominator: simulatedHours,
    elapsedAudioHours: null,
    totalCases: cases.length,
    baseline,
    candidate,
    wakeWindow: {
      totalCases: wakeWindowCases,
      baseline: wakeWindowBaseline,
      candidate: wakeWindowCandidate,
    },
    disagreements,
  };
}

module.exports = {
  classifyDirectedSpeech,
  observeVoiceGate,
  evaluateCorpus,
  isTaskGroundedCorrection,
  hasRoomContextLeak,
};
