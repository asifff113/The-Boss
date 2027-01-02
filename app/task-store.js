const fs = require("node:fs");
const { randomUUID } = require("node:crypto");
const { saveFile } = require("./save-file");

const VERSION = 1;
const ENCODING = "safeStorage";
const LIMITS = {
  // Room for every place for a task, with each field as long as it may be.
  fileBytes: 2 * 1024 * 1024,
  plaintextBytes: 1024 * 1024,
  tasks: 20,
  queue: 20,
  text: 2000,
  name: 200,
  connection: 1024,
  id: 64,
  since: 10,
  sinceText: 500,
  steps: 12,
  pending: 12,
  label: 64,
  title: 512,
  file: 260,
  exePath: 1024,
  handle: 64,
  started: 64,
  unverified: 1000,
  completed: 1_000_000,
  segments: 1000,
  elapsedMs: 2 * 60 * 60 * 1000,
};

const isPlainObject = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const boundString = (value, max, { allowEmpty = true } = {}) => {
  if (typeof value !== "string") return null;
  const trimmed = value.length > max ? value.slice(0, max) : value;
  if (!allowEmpty && !trimmed) return null;
  return trimmed;
};

const boundInt = (value, min, max, fallback = min) => {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.trunc(value)));
};

function isEncryptionUsable(storage) {
  return (
    !!storage &&
    typeof storage.isEncryptionAvailable === "function" &&
    typeof storage.encryptString === "function" &&
    typeof storage.decryptString === "function" &&
    storage.isEncryptionAvailable() === true &&
    !(
      typeof storage.getSelectedStorageBackend === "function" &&
      storage.getSelectedStorageBackend() === "basic_text"
    )
  );
}

// Strict allowlist for window identity. Never stores screenshots, raw buffers,
// credentials, clipboard contents, or permission grants.
function sanitizeTarget(raw, { strict = false } = {}) {
  if (raw === null || raw === undefined) return null;
  if (!isPlainObject(raw)) return strict ? undefined : null;
  const file = boundString(raw.file ?? "", LIMITS.file);
  const exePath = boundString(raw.exePath ?? "", LIMITS.exePath);
  const handle = boundString(raw.handle ?? "", LIMITS.handle);
  const started = boundString(raw.started ?? "", LIMITS.started);
  const title = boundString(raw.title ?? "", LIMITS.title);
  if (
    file === null ||
    exePath === null ||
    handle === null ||
    started === null ||
    title === null
  )
    return strict ? undefined : null;
  const pid =
    raw.pid === undefined || raw.pid === null
      ? 0
      : boundInt(raw.pid, 0, 0xffffffff, -1);
  if (pid < 0) return strict ? undefined : null;
  if (!file && !handle && !title && !pid) return null;
  return { file, exePath, pid, started, title, handle };
}

function sanitizeStep(raw, { forceUnobserved = false } = {}) {
  if (!isPlainObject(raw)) return null;
  const action = boundString(raw.action, LIMITS.label, { allowEmpty: false });
  if (!action) return null;
  const effect =
    raw.effect === undefined || raw.effect === null || raw.effect === ""
      ? ""
      : boundString(raw.effect, LIMITS.label);
  if (effect === null) return null;
  const observed = forceUnobserved ? false : raw.observed === true;
  const step = { action, observed };
  if (effect) step.effect = effect;
  if (effect && raw.checked === true) step.checked = true;
  return step;
}

function sanitizePending(raw, { observed = false } = {}) {
  if (!isPlainObject(raw)) return null;
  const id = boundString(raw.id ?? randomUUID(), LIMITS.id, {
    allowEmpty: false,
  });
  const action = boundString(raw.action, LIMITS.label, { allowEmpty: false });
  if (!id || !action) return null;
  const effect =
    raw.effect === undefined || raw.effect === null || raw.effect === ""
      ? ""
      : boundString(raw.effect, LIMITS.label);
  if (effect === null) return null;
  const at = boundInt(raw.at, 0, Number.MAX_SAFE_INTEGER, 0);
  const record = { id, action, observed, at };
  if (effect) record.effect = effect;
  return record;
}

// The title someone gave a task. A damaged one isn't worth losing the task for.
function cleanName(raw) {
  const name = boundString(raw.name, LIMITS.name, { allowEmpty: false });
  return name ? { name } : {};
}

function sanitizeTask(raw, { strict = false } = {}) {
  if (!isPlainObject(raw)) return null;
  const id = boundString(raw.id ?? (strict ? null : randomUUID()), LIMITS.id, {
    allowEmpty: false,
  });
  const text = boundString(raw.text, LIMITS.text, { allowEmpty: false });
  const connection = boundString(raw.connection ?? "", LIMITS.connection);
  if (!id || !text || connection === null) return null;
  const target = sanitizeTarget(raw.target, { strict });
  if (target === undefined) return null;
  if (strict && raw.since !== undefined && !Array.isArray(raw.since))
    return null;
  const since = [];
  for (const item of Array.isArray(raw.since)
    ? raw.since.slice(-LIMITS.since)
    : []) {
    const clean = boundString(item, LIMITS.sinceText, { allowEmpty: false });
    if (clean === null) {
      if (strict) return null;
      continue;
    }
    since.push(clean);
  }
  if (strict && raw.steps !== undefined && !Array.isArray(raw.steps))
    return null;
  const steps = [];
  for (const item of Array.isArray(raw.steps)
    ? raw.steps.slice(-LIMITS.steps)
    : []) {
    const clean = sanitizeStep(item);
    if (!clean) {
      if (strict) return null;
      continue;
    }
    steps.push(clean);
  }
  if (strict && raw.pending !== undefined && !Array.isArray(raw.pending))
    return null;
  const pending = [];
  for (const item of Array.isArray(raw.pending)
    ? raw.pending.slice(-LIMITS.pending)
    : []) {
    const clean = sanitizePending(item);
    if (!clean) {
      if (strict) return null;
      continue;
    }
    pending.push(clean);
  }
  if (strict && raw.sent !== undefined && !Array.isArray(raw.sent)) return null;
  // Checkpoints up to 0.9.48 only kept these among the recent steps.
  const rawSent = Array.isArray(raw.sent)
    ? raw.sent
    : steps.filter((step) => step.effect && step.observed && !step.checked);
  const sent = [];
  for (const item of rawSent.slice(-LIMITS.pending)) {
    const clean = sanitizePending(item, { observed: true });
    if (!clean) {
      if (strict) return null;
      continue;
    }
    sent.push(clean);
  }
  const unverified = Math.max(
    pending.length,
    boundInt(raw.unverified, 0, LIMITS.unverified, 0),
  );
  const completed = boundInt(raw.completed, 0, LIMITS.completed, 0);
  const segments = boundInt(raw.segments, 0, LIMITS.segments, 0);
  const elapsedMs = boundInt(raw.elapsedMs, 0, LIMITS.elapsedMs, 0);
  const offered = raw.offered === true;
  return {
    id,
    text,
    ...cleanName(raw),
    connection,
    target,
    since,
    steps,
    pending,
    sent,
    unverified,
    completed,
    segments,
    elapsedMs,
    offered,
  };
}

function sanitizeQueueItem(raw) {
  if (!isPlainObject(raw)) return null;
  const text = boundString(raw.text, LIMITS.text, { allowEmpty: false });
  if (!text) return null;
  // Queued tasks saved without an ID get one.
  const id = boundString(raw.id ?? randomUUID(), LIMITS.id, {
    allowEmpty: false,
  });
  if (!id) return null;
  const item = { id, text, ...cleanName(raw) };
  if (raw.after === undefined) return item;
  // The task this one waits for.
  const after = boundString(raw.after, LIMITS.id, { allowEmpty: false });
  return after ? { ...item, after } : null;
}

function sanitizeState(raw, { strict = false } = {}) {
  if (!isPlainObject(raw)) return null;
  if (raw.version !== VERSION) return null;
  if (strict && raw.active !== null && raw.active !== undefined) {
    if (!isPlainObject(raw.active)) return null;
  }
  const active =
    raw.active === null || raw.active === undefined
      ? null
      : sanitizeTask(raw.active, { strict });
  if (strict && raw.active !== null && raw.active !== undefined && !active)
    return null;
  if (strict && !Array.isArray(raw.paused)) return null;
  if (strict && !Array.isArray(raw.next)) return null;
  const rawPaused = Array.isArray(raw.paused) ? raw.paused : [];
  const rawNext = Array.isArray(raw.next) ? raw.next : [];
  if (strict && rawPaused.length > LIMITS.tasks) return null;
  if (strict && rawNext.length > LIMITS.queue) return null;
  const paused = [];
  for (const item of rawPaused.slice(-LIMITS.tasks)) {
    const clean = sanitizeTask(item, { strict });
    if (!clean) {
      if (strict) return null;
      continue;
    }
    paused.push(clean);
  }
  const next = [];
  for (const item of rawNext.slice(0, LIMITS.queue)) {
    const clean = sanitizeQueueItem(item);
    if (!clean) {
      if (strict) return null;
      continue;
    }
    next.push(clean);
  }
  const savedAt = boundInt(raw.savedAt, 0, Number.MAX_SAFE_INTEGER, 0);
  return { version: VERSION, savedAt, active, paused, next };
}

const hasTasks = (state) =>
  !!state &&
  (!!state.active || state.paused.length > 0 || state.next.length > 0);

const lower = (value) => (typeof value === "string" ? value.toLowerCase() : "");

// Match a saved target descriptor against freshly described live windows.
// A previous handle, title, or process name alone is never sufficient.
function matchTaskWindow(saved, candidates) {
  if (!saved || !saved.file || !Array.isArray(candidates))
    return { status: "missing", window: null, candidates: [] };
  const savedFile = lower(saved.file);
  const savedExe = lower(saved.exePath);
  const sameFile = candidates.filter((candidate) => {
    if (!candidate || lower(candidate.file) !== savedFile) return false;
    if (savedExe && candidate.exePath && lower(candidate.exePath) !== savedExe)
      return false;
    return true;
  });
  if (!sameFile.length)
    return { status: "missing", window: null, candidates: [] };
  const exact = sameFile.filter((candidate) => {
    const sameProcess =
      saved.pid > 0 &&
      !!saved.started &&
      candidate.pid === saved.pid &&
      candidate.started === saved.started;
    const sameHandle = !!saved.handle && candidate.handle === saved.handle;
    const sameTitle = !saved.title || candidate.title === saved.title;
    return sameProcess && sameHandle && sameTitle;
  });
  if (exact.length === 1)
    return { status: "matched", window: exact[0], candidates: exact };
  return { status: "ambiguous", window: null, candidates: sameFile };
}

class TaskStore {
  constructor({
    file,
    storage,
    maxFileBytes = LIMITS.fileBytes,
    maxPlaintextBytes = LIMITS.plaintextBytes,
  }) {
    this.file = file;
    this.storage = storage;
    this.maxFileBytes = maxFileBytes;
    this.maxPlaintextBytes = maxPlaintextBytes;
    this.lastError = null;
  }

  load() {
    const unreadable = (reason) => {
      this.lastError = reason;
      return { status: "unreadable", state: null, reason };
    };
    let stat;
    try {
      stat = fs.statSync(this.file);
    } catch (error) {
      if (error.code === "ENOENT") {
        this.lastError = null;
        return { status: "empty", state: null };
      }
      this.lastError = error.code || "read_error";
      return { status: "unreadable", state: null, reason: "read_error" };
    }
    if (!stat.isFile() || stat.size === 0)
      return unreadable("empty_or_invalid");
    if (stat.size > this.maxFileBytes) return unreadable("oversized");
    if (!isEncryptionUsable(this.storage))
      return unreadable("encryption_unavailable");
    let raw;
    try {
      raw = fs.readFileSync(this.file);
    } catch {
      return unreadable("read_error");
    }
    if (raw.length === 0 || raw.length > this.maxFileBytes)
      return unreadable("oversized");
    let envelope;
    try {
      envelope = JSON.parse(raw.toString("utf8"));
    } catch {
      return unreadable("corrupt_json");
    }
    if (
      !isPlainObject(envelope) ||
      envelope.version !== VERSION ||
      envelope.encoding !== ENCODING ||
      typeof envelope.data !== "string" ||
      !envelope.data ||
      !/^[A-Za-z0-9+/]+=*$/.test(envelope.data)
    )
      return unreadable("incompatible");
    let plaintext;
    try {
      plaintext = this.storage.decryptString(
        Buffer.from(envelope.data, "base64"),
      );
    } catch {
      return unreadable("decrypt_failed");
    }
    if (
      typeof plaintext !== "string" ||
      Buffer.byteLength(plaintext, "utf8") > this.maxPlaintextBytes
    )
      return unreadable("oversized");
    let parsed;
    try {
      parsed = JSON.parse(plaintext);
    } catch {
      return unreadable("corrupt_payload");
    }
    const state = sanitizeState(parsed, { strict: true });
    if (!state) return unreadable("invalid_schema");
    this.lastError = null;
    if (!hasTasks(state)) return { status: "empty", state: null };
    return { status: "ok", state };
  }

  save(snapshot, now = Date.now()) {
    const clean = sanitizeState(
      {
        version: VERSION,
        savedAt: now,
        active: snapshot?.active ?? null,
        paused: Array.isArray(snapshot?.paused) ? snapshot.paused : [],
        next: Array.isArray(snapshot?.next) ? snapshot.next : [],
      },
      { strict: false },
    );
    if (!clean) {
      this.lastError = "invalid_state";
      return {
        ok: false,
        reason: "invalid_state",
        error: Error("Invalid task checkpoint."),
      };
    }
    if (!hasTasks(clean)) return this.clear();
    if (!isEncryptionUsable(this.storage)) {
      this.lastError = "encryption_unavailable";
      return {
        ok: false,
        reason: "encryption_unavailable",
        error: Error("System encryption is unavailable."),
      };
    }
    const plaintext = JSON.stringify(clean);
    if (Buffer.byteLength(plaintext, "utf8") > this.maxPlaintextBytes) {
      this.lastError = "oversized";
      return {
        ok: false,
        reason: "oversized",
        error: Error("Task checkpoint is too large."),
      };
    }
    let encrypted;
    try {
      encrypted = this.storage.encryptString(plaintext);
    } catch (error) {
      this.lastError = "encrypt_failed";
      return { ok: false, reason: "encrypt_failed", error };
    }
    if (!Buffer.isBuffer(encrypted) && !(encrypted instanceof Uint8Array)) {
      this.lastError = "encrypt_failed";
      return {
        ok: false,
        reason: "encrypt_failed",
        error: Error("Encryption returned invalid data."),
      };
    }
    const payload = JSON.stringify({
      version: VERSION,
      encoding: ENCODING,
      data: Buffer.from(encrypted).toString("base64"),
    });
    if (Buffer.byteLength(payload, "utf8") > this.maxFileBytes) {
      this.lastError = "oversized";
      return {
        ok: false,
        reason: "oversized",
        error: Error("Task checkpoint is too large."),
      };
    }
    try {
      saveFile(this.file, payload);
      this.lastError = null;
      return { ok: true };
    } catch (error) {
      this.lastError = error.code || "write_failed";
      return { ok: false, reason: "write_failed", error };
    }
  }

  clear() {
    try {
      fs.rmSync(this.file, { force: true });
      this.lastError = null;
      return { ok: true };
    } catch (error) {
      this.lastError = error.code || "clear_failed";
      return { ok: false, reason: "clear_failed", error };
    }
  }
}

module.exports = {
  ENCODING,
  LIMITS,
  TaskStore,
  VERSION,
  hasTasks,
  isEncryptionUsable,
  matchTaskWindow,
  sanitizePending,
  sanitizeState,
  sanitizeTarget,
  sanitizeTask,
};
