// Who a sentence was addressed to, decided on this computer, before anything
// reaches a task. A final local transcript arrives here with what TB knows:
// whether somebody armed the microphone, whether the wake phrase is open,
// whether TB just asked something, and whether work is under way.
//
// The gate never acts. It only says which of its methods, if any, accepts the
// words. The caller routes an accepted sentence through the normal request
// path, and drops everything else without touching the task, the queue, the
// checkpoint, the provider session or screen sharing.
//
// Order of methods, strongest first:
//   1. explicit   - the microphone was armed, or the button is held, for one
//                   utterance.
//   2. wake       - "Hey TB", with or without a request in the same sentence,
//                   and one request in the eight seconds that follow.
//   3. question   - a short window after TB asked an ordinary question, where
//                   only an answer relevant to that question counts.
//   4. follow-up  - a conservative local classifier for a wake-free follow-up.
//
// VAD is not consulted here. It only says whether a sound is a voice; it never
// grants command intent. An imperative verb, loudness, proximity to the
// microphone and a speaker match are each insufficient on their own, so none of
// them can accept a sentence by itself.

// How long an answer to TB's own question stays eligible.
const answerFor = 12000;
// How long after TB spoke or acted a wake-free follow-up may refer to it.
const followFor = 20000;
// A sentence longer than this is a conversation, not a follow-up.
const longest = 220;
const filler =
  /^(?:(?:u+[hm]+|a+h+|o+h+|e+h+|e+r+m?|h+m+|m+(?:-?h+m+)?)[\s.,!?…]*)+$/i;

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
  /[\u201c\u201d"][^\u201c\u201d"]*[\u201c\u201d"]|\b(?:in quotes|quote|quoted|he said|she said|they said|i said|it says|read(?:s|ing)? (?:out|aloud))\b/i;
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
// Someone talking about TB rather than to it.
const thirdPerson =
  /\b(?:(?:he|she|they|we)\s+(?:said|says|asked|asks|wants|think|thinks)\b|tell (?:him|her|them)\b)/;
// A question to the room.
const smallTalk =
  /^(?:what(?:'s| is| are| do| does| did)|how(?:'s| is| are| do| does)|why|who|where|when|which)\b/;
// Names TB as the addressee.
const named = /\b(?:tb|t\.b\.|the boss)\b/;
const leadingNamed = /^(?:t[.\s-]*b|the boss)\b[\s,:;-]*/i;
// "Hey TB" in the middle of a sentence is somebody talking about the phrase,
// not using it.
const mentionsWake = /\bhey[\s,]*t[.\s-]*b\b/i;

// Verbs that start a request. Never enough on their own.
const imperative =
  /^(?:open|close|click|press|select|scroll|type|copy|paste|move|drag|search|show|point|read|send|save|delete|run|play|pause|stop|start|launch|switch|find|go|make|change|turn|put|use|fill|choose|pick|bring|navigate|zoom|minimize|maximize|undo|redo|refresh|reload|print|download|upload|install|remove|add|create|rename|sort|filter)\b/;

// A correction of what TB is doing now.
const correction =
  /^(?:no|nope|not|actually|wait|sorry|but|rather|i (?:mean|meant|said))\b|\b(?:instead|not that|wrong)\b/;

// An answer of one of these shapes needs nothing else to be recognisable.
const yesNo =
  /^(?:yes|yeah|yep|yup|no|nope|nah|sure|ok(?:ay)?|right|correct|exactly|both|either|neither|the (?:first|second|third|last|left|right|top|bottom) one|that one|this one)$/;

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

// Whether a sentence is unmistakably meant for TB, without a wake phrase.
// Every rule here needs more than a verb: a reference to what TB just did, a
// correction of the work under way, or TB addressed directly with a request.
// A bare imperative such as "click that" or "open the other tab" is left alone,
// because in a room it is as likely to belong to somebody else.
function directed(state, text) {
  const said = plain(text);
  if (!said || said.length > longest) return false;
  if (quoted.test(text) || overlap.test(text)) return false;
  if (thirdPerson.test(said)) return false;
  const addressed = leadingNamed.exec(said);
  if (addressed) {
    const rest = said.slice(addressed[0].length).trim();
    if (!rest) return false;
    return (
      imperative.test(rest) ||
      correction.test(rest) ||
      nowThen.test(rest) ||
      anaphora.test(rest)
    );
  }
  if (named.test(said)) {
    const body = said.replace(named, "").trim();
    return Boolean(
      body &&
      (imperative.test(body) || correction.test(body)) &&
      !smallTalk.test(said),
    );
  }
  if (modalAsk.test(said)) return false;
  if (smallTalk.test(said) && !anaphora.test(said)) return false;
  const recent =
    state.lastAt !== undefined && state.now - state.lastAt <= followFor;
  if (correction.test(said) && (state.active || recent)) return true;
  // Only a sentence that picks up where TB left off can be a follow-up, so it
  // has to open with a word that continues what was just said or done.
  if (!nowThen.test(said)) return false;
  const body = said.replace(/^(?:now|then|next|ok(?:ay)?|so|and)\b[\s,]*/, "");
  if (!imperative.test(body)) return false;
  if (!anaphora.test(body)) return false;
  return Boolean(state.active || recent);
}

// Anything that must never be accepted, whatever method would have taken it.
function disqualified(text) {
  const said = plain(text);
  if (!said) return "empty";
  if (filler.test(text.trim())) return "filler";
  if (quoted.test(text)) return "quoted";
  if (overlap.test(text)) return "overlap";
  return null;
}

// text: the final local transcript of one utterance.
// state: { now, armedUntil, wakeEnabled, wakeUntil, wakeFree, active, lastAt,
//          question: { until, text, options } }
// hooks: { wakeCommand(text) }
function gate({ text, state, hooks = {} }) {
  const now = state.now ?? Date.now();
  const said = typeof text === "string" ? text.trim() : "";
  const why = disqualified(said);
  if (why) return { accept: false, reason: why };

  // 1. Explicit arming or a held button. One utterance, then it is spent.
  if (state.armedUntil > now)
    return { accept: true, method: "explicit", text: said, reason: "armed" };

  // 2. The wake phrase, exactly as the wake listener has always read it.
  if (state.wakeEnabled) {
    const addressed = hooks.wakeCommand ? hooks.wakeCommand(said) : undefined;
    if (addressed === "")
      return { accept: false, reason: "wake-armed", wake: true };
    if (typeof addressed === "string" && addressed)
      return { accept: true, method: "wake", text: addressed, reason: "wake" };
    // The phrase inside a sentence is somebody talking about it.
    if (mentionsWake.test(said) || thirdPerson.test(plain(said)))
      return { accept: false, reason: "not-addressed" };
    if (state.wakeUntil > now)
      return {
        accept: true,
        method: "wake",
        text: said,
        reason: "wake-window",
      };
  }

  // 3. TB asked an ordinary question a moment ago.
  const question = state.question;
  if (question && question.until > now && answers(question, said))
    return { accept: true, method: "question", text: said, reason: "answer" };

  // 4. A wake-free follow-up. Off unless the room allows it.
  if (state.wakeFree && directed({ ...state, now }, said))
    return {
      accept: true,
      method: "follow-up",
      text: said,
      reason: "directed",
    };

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
  disqualified,
  plain,
  answerFor,
  followFor,
};
