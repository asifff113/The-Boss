// End-of-turn pause detection (separate from intent routing), inline and
// multi-segment self-correction resolution, and synthetic model benchmarking
// for TB-10. Zero external dependencies; does not touch live app routing.

const {
  isDictationCommand,
  detectLanguageSupport,
  parseAppCommandSlot,
  resolveTargetAlias,
  resolveCommandAliases,
} = require("./voice-aliases");

const standaloneStop = /^(?:stop|stop\s+listening)(?:[.!?]*)$/i;
const unfinishedEnd =
  /(?:,|…|\.{3}|\b(?:and|or|but|so|then|because|the|an?|my|your|to|of|with|for|from|into|if|when|where|which|also|like|u[mh]+|er+m?|hmm+|open|close|launch|start|switch\s+to|go\s+to|type|click|search\s+for|actually|wait|sorry|no|nope|i\s+mean|i\s+meant)\s*|(?:খোলো|বন্ধ\s+করো|ওপেন))\s*$/i;
const bareVerbOnly =
  /^(?:open|close|launch|start|switch\s+to|go\s+to|type|click|search(?:\s+for)?|actually|wait|sorry|no|nope|i\s+mean|i\s+meant|খোলো|বন্ধ\s+করো|ওপেন)[.!?…]*$/i;

const correctionSplit =
  /^(.*?)(?:…|\.{3}|,|—|-|\s)+(?:\b(?:actually|no|nope|wait|sorry|i\s+mean|i\s+meant|rather)\b[\s,]*)+(.+?)(?:\s+instead)?[.!?。।]*$/i;
const fullCommandStart =
  /^(?:open(?:\s+up)?|launch|start|close|quit|focus|bring\s+up|minimize|maximize|switch\s+to|go\s+to|scroll\s+(?:up|down|left|right)|click|press|type|undo|redo|refresh|reload|stop)\b/i;

function evaluateEndOfTurn({
  text,
  silenceMs = 0,
  basePauseMs = 1200,
  unfinishedExtraMs = 1500,
  maxHoldMs = 4500,
}) {
  const trimmed = String(text ?? "").trim();
  const silence = Math.max(0, Number(silenceMs) || 0);
  if (standaloneStop.test(trimmed)) {
    const requiredSilenceMs = Math.min(basePauseMs, 700);
    return {
      complete: silence >= requiredSilenceMs,
      requiredSilenceMs,
      waitMoreMs: Math.max(0, requiredSilenceMs - silence),
      reason: "standalone-stop",
    };
  }

  const isUnfinished =
    !trimmed || bareVerbOnly.test(trimmed) || unfinishedEnd.test(trimmed);
  const requiredSilenceMs = isUnfinished
    ? Math.min(maxHoldMs, basePauseMs + unfinishedExtraMs)
    : Math.min(maxHoldMs, basePauseMs);
  return {
    complete: silence >= requiredSilenceMs,
    requiredSilenceMs,
    waitMoreMs: Math.max(0, requiredSilenceMs - silence),
    reason: isUnfinished ? "unfinished" : "complete",
  };
}

function groupSegmentsByGap(input, mergeWindowMs) {
  if (typeof input === "string") {
    const trimmed = input.trim();
    return trimmed ? [[{ text: trimmed, startMs: 0, endMs: 0 }]] : [];
  }
  if (!Array.isArray(input) || !input.length) return [];
  const groups = [];
  for (const seg of input) {
    const text = String(seg?.text ?? "").trim();
    if (!text) continue;
    const item = {
      text,
      startMs: Number(seg.startMs ?? 0),
      endMs: Number(seg.endMs ?? seg.startMs ?? 0),
    };
    const current = groups.at(-1);
    if (current && item.startMs - current.at(-1).endMs <= mergeWindowMs) {
      current.push(item);
    } else {
      groups.push([item]);
    }
  }
  return groups;
}

function resolveSingleTurn(segments, options = {}) {
  const {
    customAliases = {},
    installedApps,
    includeDefaults = true,
    modelLanguages = ["en"],
  } = options;
  const firstText = segments[0]?.text ?? "";
  const joined = segments
    .map((s) => s.text)
    .join(" ")
    .trim();

  // Dictation stays strictly literal: zero alias or self-correction rewriting.
  if (isDictationCommand(firstText) || isDictationCommand(joined)) {
    const language = detectLanguageSupport(joined, { modelLanguages });
    return {
      text: joined,
      corrected: false,
      literal: true,
      replacedTarget: null,
      finalTarget: null,
      actionCount: language.supported ? 1 : 0,
      language,
    };
  }

  // Flag unsupported scripts honestly without mangling them.
  const preAlias = resolveCommandAliases(joined, {
    customAliases,
    installedApps,
    includeDefaults,
    modelLanguages,
  });

  const match = correctionSplit.exec(joined);
  if (match) {
    const before = match[1]
      .trim()
      .replace(/[…,—-]+$/g, "")
      .trim();
    const after = match[2].trim();
    if (before && after) {
      // Full command replacement (e.g., "Scroll down… actually scroll up",
      // "Open Edge… sorry, close Notepad").
      const afterSlot = parseAppCommandSlot(after);
      if (fullCommandStart.test(after) || afterSlot) {
        const resolvedAfter = resolveCommandAliases(after, {
          customAliases,
          installedApps,
          includeDefaults,
          modelLanguages,
        });
        const beforeSlot = parseAppCommandSlot(before);
        return {
          text: resolvedAfter.text,
          corrected: true,
          literal: false,
          replacedTarget: beforeSlot?.target ?? null,
          finalTarget: resolvedAfter.target ?? null,
          actionCount: resolvedAfter.language.supported ? 1 : 0,
          language: resolvedAfter.language,
        };
      }

      // Target replacement inside an app command (e.g., "Open Edge… actually Brave").
      const beforeSlot = parseAppCommandSlot(before);
      if (beforeSlot && !beforeSlot.fixed) {
        const resolvedTarget = resolveTargetAlias(after, {
          customAliases,
          installedApps,
          includeDefaults,
        });
        const finalText = `${beforeSlot.verb} ${resolvedTarget.target}`;
        const language = detectLanguageSupport(joined, {
          modelLanguages,
          allowMixedCommand: beforeSlot.mixed,
        });
        return {
          text: finalText,
          corrected: true,
          literal: false,
          replacedTarget: beforeSlot.target,
          finalTarget: resolvedTarget.target,
          actionCount: language.supported ? 1 : 0,
          language,
        };
      }
    }
  }

  return {
    text: preAlias.text,
    corrected: false,
    literal: preAlias.literal,
    replacedTarget: null,
    finalTarget: preAlias.target,
    actionCount: preAlias.language.supported ? 1 : 0,
    language: preAlias.language,
  };
}

function resolveTurnCorrections(input, options = {}) {
  const mergeWindowMs = options.mergeWindowMs ?? 2500;
  const groups = groupSegmentsByGap(input, mergeWindowMs);
  if (!groups.length) {
    return {
      turns: [],
      finalTurn: null,
      text: "",
      corrected: false,
      literal: false,
      replacedTarget: null,
      finalTarget: null,
      actionCount: 0,
      language: detectLanguageSupport("", options),
    };
  }
  const turns = groups.map((segments) => resolveSingleTurn(segments, options));
  const finalTurn = turns.at(-1);
  return {
    turns,
    finalTurn,
    text: finalTurn.text,
    corrected: finalTurn.corrected,
    literal: finalTurn.literal,
    replacedTarget: finalTurn.replacedTarget,
    finalTarget: finalTurn.finalTarget,
    actionCount: turns.reduce((sum, turn) => sum + turn.actionCount, 0),
    language: finalTurn.language,
  };
}

function percentile(values, p) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(
    sorted.length - 1,
    Math.max(0, Math.ceil((p / 100) * sorted.length) - 1),
  );
  return sorted[idx];
}

// Synthetic per-model measurement for end-of-turn cuts, total response delay,
// single-action corrections, literal dictation, and unsupported-language flags.
function measureTurnModels(cases, models) {
  const results = {};
  for (const model of models) {
    let earlyCuts = 0;
    let correctionTotal = 0;
    let singleActionCorrections = 0;
    let dictationTotal = 0;
    let literalDictationPreserved = 0;
    let unsupportedTotal = 0;
    let unsupportedFlagged = 0;
    const delays = [];

    for (const item of cases) {
      const pause = evaluateEndOfTurn({
        text:
          item.pauseCheckText ?? item.segments?.[0]?.text ?? item.text ?? "",
        silenceMs: item.gapMs ?? 0,
        basePauseMs: model.basePauseMs,
        unfinishedExtraMs: model.unfinishedExtraMs ?? 1500,
        maxHoldMs: model.maxHoldMs ?? 4500,
      });

      if (item.expectsWaitThroughPause && pause.complete) earlyCuts++;

      const resolved = resolveTurnCorrections(item.segments ?? item.text, {
        mergeWindowMs: item.mergeWindowMs ?? 2500,
        customAliases: item.customAliases,
        installedApps: item.installedApps,
        modelLanguages: model.languages,
      });

      delays.push(pause.requiredSilenceMs + model.transcribeLatencyMs);

      if (item.isCorrection) {
        correctionTotal++;
        if (resolved.corrected && resolved.actionCount === 1)
          singleActionCorrections++;
      }
      if (item.isDictation) {
        dictationTotal++;
        if (resolved.literal && resolved.text === item.expectedText)
          literalDictationPreserved++;
      }
      if (item.expectUnsupported) {
        unsupportedTotal++;
        if (!resolved.language.supported) unsupportedFlagged++;
      }
    }

    results[model.id] = {
      model: model.id,
      languages: model.languages,
      totalCases: cases.length,
      earlyCuts,
      earlyCutRate:
        cases.length > 0
          ? Math.round((earlyCuts / cases.length) * 1000) / 1000
          : 0,
      medianDelayMs: percentile(delays, 50),
      p95DelayMs: percentile(delays, 95),
      maxDelayMs: delays.length ? Math.max(...delays) : 0,
      singleActionCorrections,
      correctionTotal,
      literalDictationPreserved,
      dictationTotal,
      unsupportedFlagged,
      unsupportedTotal,
    };
  }
  return results;
}

module.exports = {
  evaluateEndOfTurn,
  resolveTurnCorrections,
  measureTurnModels,
};
