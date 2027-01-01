"use strict";

const { performance } = require("node:perf_hooks");

/**
 * Narrowly scoped registry for structured tool adapters (TB-33).
 *
 * Read-only tools are strictly separated from write tools, require explicit
 * read-only scopes, treat network access as opt-in per invocation, and mark
 * every returned payload as untrusted data that cannot issue instructions.
 */

const TOOL_MODES = Object.freeze({
  READ_ONLY: "read_only",
  WRITE: "write",
});

const NETWORK_POLICIES = Object.freeze({
  NONE: "none",
  REVIEWED_READ_ONLY: "reviewed_read_only",
});

const WRITE_SCOPE_RE =
  /(^|:)(write|admin|delete|execute|exec|shell|browser|secrets|workflow)(\b|:|$)/i;
const READ_SCOPE_RE = /^[a-z][a-z0-9_-]*:read$/;
const TOOL_NAME_RE = /^[a-z][a-z0-9_-]{1,63}$/;

function isReadOnlyScope(scope) {
  if (typeof scope !== "string" || !scope) return false;
  if (!READ_SCOPE_RE.test(scope)) return false;
  return !WRITE_SCOPE_RE.test(scope);
}

function freezeDescriptor(tool) {
  return Object.freeze({
    name: tool.name,
    description: tool.description,
    mode: tool.mode,
    scopes: Object.freeze([...tool.scopes]),
    networkAccess: tool.networkAccess,
    readOnly: tool.mode === TOOL_MODES.READ_ONLY,
  });
}

function refuse(reason, detail = null) {
  const result = { ok: false, reason };
  if (detail !== null) result.detail = detail;
  return result;
}

function createToolRegistry({ allowWriteTools = false } = {}) {
  const tools = new Map();

  function register(tool) {
    if (!tool || typeof tool !== "object") {
      return refuse("invalid_tool", "Tool definition must be an object.");
    }
    if (typeof tool.name !== "string" || !TOOL_NAME_RE.test(tool.name)) {
      return refuse(
        "invalid_tool",
        "Tool name must be a lowercase identifier.",
      );
    }
    if (tools.has(tool.name)) {
      return refuse(
        "duplicate_tool",
        `Tool "${tool.name}" is already registered.`,
      );
    }
    if (typeof tool.description !== "string" || !tool.description.trim()) {
      return refuse("invalid_tool", "Tool description is required.");
    }
    if (tool.mode !== TOOL_MODES.READ_ONLY && tool.mode !== TOOL_MODES.WRITE) {
      return refuse("invalid_tool", "Tool mode must be read_only or write.");
    }
    if (tool.mode !== TOOL_MODES.READ_ONLY && !allowWriteTools) {
      return refuse(
        "write_tool_blocked",
        "Write tools cannot be registered in a read-only registry.",
      );
    }
    if (!Array.isArray(tool.scopes) || tool.scopes.length === 0) {
      return refuse("invalid_tool", "Tool must declare at least one scope.");
    }
    if (tool.scopes.some((s) => typeof s !== "string" || !s.trim())) {
      return refuse("invalid_tool", "All scopes must be non-empty strings.");
    }
    if (tool.mode === TOOL_MODES.READ_ONLY) {
      const denied = tool.scopes.filter((s) => !isReadOnlyScope(s));
      if (denied.length > 0) {
        return refuse(
          "scope_denied",
          `Read-only tool cannot request scopes: ${denied.join(", ")}.`,
        );
      }
    }
    if (
      tool.networkAccess !== NETWORK_POLICIES.NONE &&
      tool.networkAccess !== NETWORK_POLICIES.REVIEWED_READ_ONLY
    ) {
      return refuse(
        "invalid_tool",
        "networkAccess must be none or reviewed_read_only.",
      );
    }
    if (typeof tool.execute !== "function") {
      return refuse(
        "invalid_tool",
        "Tool execute callback must be a function.",
      );
    }
    if (typeof tool.validateOutput !== "function") {
      return refuse(
        "invalid_tool",
        "Tool validateOutput callback must be a function.",
      );
    }

    const stored = {
      name: tool.name,
      description: tool.description.trim(),
      mode: tool.mode,
      scopes: [...new Set(tool.scopes)],
      networkAccess: tool.networkAccess,
      execute: tool.execute,
      validateOutput: tool.validateOutput,
    };
    tools.set(stored.name, stored);
    return { ok: true, descriptor: freezeDescriptor(stored) };
  }

  function listReadOnlyTools() {
    const out = [];
    for (const tool of tools.values()) {
      if (tool.mode === TOOL_MODES.READ_ONLY) {
        out.push(freezeDescriptor(tool));
      }
    }
    return Object.freeze(out);
  }

  async function invokeReadOnly(name, input, context = {}) {
    if (context?.signal?.aborted) {
      return refuse("cancelled");
    }

    const tool = tools.get(name);
    if (!tool) {
      return refuse("unknown_tool", `Unknown tool "${String(name)}".`);
    }
    if (tool.mode !== TOOL_MODES.READ_ONLY) {
      return refuse(
        "write_tool_blocked",
        `Tool "${tool.name}" is not read-only and cannot run via invokeReadOnly.`,
      );
    }

    if (context?.requestedScopes !== undefined) {
      if (!Array.isArray(context.requestedScopes)) {
        return refuse("scope_denied", "requestedScopes must be an array.");
      }
      const declared = new Set(tool.scopes);
      const unauthorized = context.requestedScopes.filter(
        (s) => !isReadOnlyScope(s) || !declared.has(s),
      );
      if (unauthorized.length > 0) {
        return refuse(
          "scope_denied",
          `Requested scopes are not permitted: ${unauthorized.join(", ")}.`,
        );
      }
    }

    const usesNetwork = tool.networkAccess !== NETWORK_POLICIES.NONE;
    if (usesNetwork && context?.allowNetwork !== true) {
      return refuse(
        "network_not_approved",
        `Tool "${tool.name}" requires reviewed read-only network approval.`,
      );
    }

    const start = performance.now();
    let raw;
    try {
      raw = await tool.execute(input, {
        signal: context?.signal,
        scopes: Object.freeze([...tool.scopes]),
      });
    } catch (err) {
      if (
        context?.signal?.aborted ||
        err?.name === "AbortError" ||
        err?.code === "ABORT_ERR"
      ) {
        return refuse("cancelled");
      }
      return refuse("tool_error", String(err?.message || err));
    }
    const durationMs = Math.max(0, performance.now() - start);

    if (context?.signal?.aborted) {
      return refuse("cancelled");
    }

    let verdict;
    try {
      verdict = tool.validateOutput(raw);
    } catch (err) {
      return refuse("invalid_output", String(err?.message || err));
    }
    const valid =
      typeof verdict === "boolean"
        ? verdict
        : Boolean(verdict && verdict.ok === true);
    if (!valid) {
      const detail =
        verdict && typeof verdict === "object" && verdict.reason
          ? String(verdict.reason)
          : "Tool output failed schema validation.";
      return refuse("invalid_output", detail);
    }

    return {
      ok: true,
      tool: tool.name,
      mode: TOOL_MODES.READ_ONLY,
      scopesUsed: [...tool.scopes],
      networkUsed: usesNetwork,
      untrustedData: true,
      instructionsAllowed: false,
      durationMs,
      output: raw,
    };
  }

  return Object.freeze({
    register,
    listReadOnlyTools,
    invokeReadOnly,
  });
}

module.exports = {
  TOOL_MODES,
  NETWORK_POLICIES,
  WRITE_SCOPE_RE,
  isReadOnlyScope,
  createToolRegistry,
};
