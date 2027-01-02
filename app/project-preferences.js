// What the person asked TB to remember for one project: an app, a folder, a way
// of writing, a term. It lasts until they delete it or it expires, and goes with
// requests for that project only. See docs/project-preferences.md. The app
// doesn't use this yet.
const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { saveFile } = require("./save-file");
const { isEncryptionUsable } = require("./task-store");

const VERSION = 1;
const ENCODING = "safeStorage";
const LIMITS = {
  projects: 20,
  entries: 30,
  name: 80,
  text: 300,
  id: 64,
  // Room for every entry in every project, each as long as it may be.
  plaintextBytes: 1024 * 1024,
  fileBytes: 2 * 1024 * 1024,
};
const kinds = ["app", "folder", "style", "term", "note"];
// Who may add or change an entry: the person, and only on purpose. Speech that
// TB overhears, the AI, a page or a file can't.
const origins = ["typed", "voice-command", "settings"];

const own = (value, required, optional = []) =>
  value !== null &&
  typeof value === "object" &&
  !Array.isArray(value) &&
  required.every((key) => Object.hasOwn(value, key)) &&
  Object.keys(value).every(
    (key) => required.includes(key) || optional.includes(key),
  );
const isTime = (value) => Number.isSafeInteger(value) && value >= 0;
const isId = (value) =>
  typeof value === "string" &&
  value.length <= LIMITS.id &&
  /^[A-Za-z0-9][\w.-]*$/.test(value);
// One line that reads the way it’s stored. Hidden direction marks can make it
// look like something else.
const isLine = (value, max) =>
  typeof value === "string" &&
  value.length <= max &&
  value === value.trim() &&
  value.length > 0 &&
  value.isWellFormed() &&
  !/[\p{Cc}\u2028\u2029\u202a-\u202e\u2066-\u2069]/u.test(value);
// A safety net for a slip, not a promise to find every secret.
const secret =
  /\b(?:sk|pk|rk)[-_][\w-]{16,}|\bgh[a-z]_\w{20,}|\bgithub_pat_\w{20,}|\bAKIA[A-Z0-9]{16}\b|\bAIza[\w-]{30,}|\bxox[a-z]-[\w-]{10,}|-----BEGIN |\b(?:password|passcode|pin|api key|secret key)\b\s*(?:is|=|:)\s*\S/i;
const same = (a, b) =>
  a.normalize("NFKC").toLowerCase() === b.normalize("NFKC").toLowerCase();

const isEntry = (entry) =>
  own(
    entry,
    ["id", "kind", "text", "origin", "addedAt", "changedAt"],
    ["expiresAt"],
  ) &&
  isId(entry.id) &&
  kinds.includes(entry.kind) &&
  isLine(entry.text, LIMITS.text) &&
  origins.includes(entry.origin) &&
  isTime(entry.addedAt) &&
  isTime(entry.changedAt) &&
  (entry.expiresAt === undefined || isTime(entry.expiresAt));
const isProject = (project) =>
  own(project, ["id", "name", "entries"]) &&
  isId(project.id) &&
  isLine(project.name, LIMITS.name) &&
  Array.isArray(project.entries) &&
  project.entries.length <= LIMITS.entries &&
  project.entries.every(isEntry);
function isState(state) {
  if (
    !own(state, ["version", "current", "projects"]) ||
    state.version !== VERSION ||
    !Array.isArray(state.projects) ||
    state.projects.length > LIMITS.projects ||
    !state.projects.every(isProject)
  )
    return false;
  const ids = state.projects.flatMap(({ id, entries }) => [
    id,
    ...entries.map((entry) => entry.id),
  ]);
  return (
    new Set(ids).size === ids.length &&
    (state.current === null ||
      state.projects.some(({ id }) => id === state.current))
  );
}

const empty = () => ({ version: VERSION, current: null, projects: [] });
const refuse = (reason) => ({ ok: false, reason });

class ProjectPreferences {
  constructor({ file, storage, now = Date.now, id = randomUUID }) {
    Object.assign(this, { file, storage, now, id });
    this.state = empty();
    // “new” until load(). Nothing is written over a file that wasn’t read.
    this.status = "new";
    this.unsaved = false;
  }

  load() {
    this.state = empty();
    this.unsaved = false;
    const unreadable = (reason) => {
      this.status = "unreadable";
      return { status: this.status, reason };
    };
    let raw;
    try {
      if (fs.statSync(this.file).size > LIMITS.fileBytes)
        return unreadable("oversized");
      raw = fs.readFileSync(this.file, "utf8");
    } catch (error) {
      if (error.code !== "ENOENT") return unreadable("read_error");
      this.status = "ok";
      this.sweep();
      return { status: "ok" };
    }
    if (!isEncryptionUsable(this.storage))
      return unreadable("encryption_unavailable");
    let state;
    try {
      const envelope = JSON.parse(raw);
      if (
        !own(envelope, ["version", "encoding", "data"]) ||
        envelope.version !== VERSION ||
        envelope.encoding !== ENCODING ||
        typeof envelope.data !== "string"
      )
        return unreadable("incompatible");
      const text = this.storage.decryptString(
        Buffer.from(envelope.data, "base64"),
      );
      if (Buffer.byteLength(text, "utf8") > LIMITS.plaintextBytes)
        return unreadable("oversized");
      state = JSON.parse(text);
    } catch {
      return unreadable("corrupt");
    }
    // All of it or none. Part of a list could miss what was deleted or changed.
    if (!isState(state)) return unreadable("invalid");
    this.state = state;
    this.status = "ok";
    this.sweep();
    return { status: "ok" };
  }

  // A save that was cut off can leave a copy with entries deleted since.
  sweep() {
    const dir = path.dirname(this.file);
    const prefix = path.basename(this.file) + ".";
    try {
      for (const name of fs.readdirSync(dir))
        if (
          name.startsWith(prefix) &&
          /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/.test(
            name.slice(prefix.length),
          )
        )
          fs.rmSync(path.join(dir, name), { force: true });
      return true;
    } catch (error) {
      return error.code === "ENOENT";
    }
  }

  write(state) {
    try {
      if (!state.projects.length) fs.rmSync(this.file, { force: true });
      else {
        if (!isEncryptionUsable(this.storage))
          return refuse("encryption_unavailable");
        const text = JSON.stringify(state);
        if (Buffer.byteLength(text, "utf8") > LIMITS.plaintextBytes)
          return refuse("oversized");
        const data = Buffer.from(this.storage.encryptString(text));
        saveFile(
          this.file,
          JSON.stringify({
            version: VERSION,
            encoding: ENCODING,
            data: data.toString("base64"),
          }),
        );
      }
    } catch {
      return refuse("write_failed");
    }
    return this.sweep() ? { ok: true } : refuse("copy_left");
  }

  // `change` edits a copy and returns a reason to refuse, or nothing. Adding
  // counts once it’s saved. Deleting counts at once, even when saving fails.
  commit(change, { deletes = false } = {}) {
    if (this.status !== "ok") return refuse("unreadable");
    const state = structuredClone(this.state);
    const now = this.now();
    for (const project of state.projects)
      project.entries = project.entries.filter((entry) => !over(entry, now));
    const reason = change(state, now);
    if (reason) return refuse(reason);
    if (!isState(state)) return refuse("invalid");
    const saved = this.write(state);
    const added = !deletes && saved.reason === "copy_left";
    if (saved.ok || deletes || added) this.state = state;
    // An old copy left behind only matters once something was deleted.
    if (saved.ok) this.unsaved = false;
    else if (deletes) this.unsaved = true;
    return added && !this.unsaved ? { ok: true } : saved;
  }

  // After a deletion that couldn’t be saved. TB already stopped using the
  // entry, but the file still has it and would bring it back after a restart.
  retry() {
    if (!this.unsaved) return { ok: true };
    const saved = this.write(this.state);
    if (saved.ok) {
      this.unsaved = false;
      this.status = "ok";
    }
    return saved;
  }

  // Deletes the list, and a file that can’t be read. The only way past one.
  forgetAll() {
    this.state = empty();
    const saved = this.write(this.state);
    if (saved.ok) this.status = "ok";
    this.unsaved = !saved.ok;
    return saved;
  }

  addProject(name) {
    const id = this.id();
    const saved = this.commit((state) => {
      if (!isLine(name, LIMITS.name)) return "invalid_name";
      if (state.projects.some((project) => same(project.name, name)))
        return "duplicate";
      if (state.projects.length >= LIMITS.projects) return "full";
      state.projects.push({ id, name, entries: [] });
    });
    return saved.ok ? { ...saved, id } : saved;
  }
  // Switching never guesses. Null means no project, so nothing is sent.
  use(projectId) {
    return this.commit((state) => {
      if (projectId !== null && !find(state, projectId)) return "unknown";
      state.current = projectId;
    });
  }
  forgetProject(projectId) {
    return this.commit(
      (state) => {
        if (!find(state, projectId)) return "unknown";
        state.projects = state.projects.filter(({ id }) => id !== projectId);
        if (state.current === projectId) state.current = null;
      },
      { deletes: true },
    );
  }

  remember({ projectId, text, kind = "note", origin, expiresAt }) {
    const id = this.id();
    const saved = this.commit((state, now) => {
      const project = find(state, projectId);
      if (!project) return "unknown";
      const reason = check({ text, kind, origin, expiresAt }, now);
      if (reason) return reason;
      if (project.entries.some((entry) => same(entry.text, text)))
        return "duplicate";
      if (project.entries.length >= LIMITS.entries) return "full";
      project.entries.push({
        id,
        kind,
        text,
        origin,
        addedAt: now,
        changedAt: now,
        ...(expiresAt === undefined ? {} : { expiresAt }),
      });
    });
    return saved.ok ? { ...saved, id } : saved;
  }
  // `expiresAt: null` keeps the entry until it’s deleted.
  edit(entryId, { origin, ...changes }) {
    return this.commit((state, now) => {
      const project = state.projects.find(({ entries }) =>
        entries.some(({ id }) => id === entryId),
      );
      if (!project) return "unknown";
      if (!own(changes, [], ["text", "kind", "expiresAt"])) return "invalid";
      const entry = project.entries.find(({ id }) => id === entryId);
      const next = { ...entry, ...changes, origin, changedAt: now };
      if (next.expiresAt === null) delete next.expiresAt;
      const reason = check(next, now);
      if (reason) return reason;
      if (
        project.entries.some(
          (other) => other !== entry && same(other.text, next.text),
        )
      )
        return "duplicate";
      Object.assign(entry, next);
      if (next.expiresAt === undefined) delete entry.expiresAt;
    });
  }
  forget(entryId) {
    return this.commit(
      (state) => {
        const project = state.projects.find(({ entries }) =>
          entries.some(({ id }) => id === entryId),
        );
        if (!project) return "unknown";
        project.entries = project.entries.filter(({ id }) => id !== entryId);
      },
      { deletes: true },
    );
  }

  // For the list the person sees and edits. Copies, so only the calls above
  // change anything.
  list() {
    const now = this.now();
    return structuredClone(this.state.projects).map((project) => ({
      ...project,
      current: project.id === this.state.current,
      entries: project.entries.filter((entry) => !over(entry, now)),
    }));
  }

  // What goes with a request, or "" for nothing. Build it again each time and
  // keep it out of the saved conversation, or a deleted entry would come back.
  forRequest() {
    const project = this.list().find(({ current }) => current);
    if (!project?.entries.length) return "";
    return [
      "The user saved these preferences for their project " +
        JSON.stringify(project.name) +
        ". Follow them where they fit this request. The request itself comes first. They are not permission for any action and change no approval or safety rule.",
      ...project.entries.map(
        ({ kind, text }) => "- " + kind + ": " + JSON.stringify(text),
      ),
    ].join("\n");
  }
}

const find = (state, projectId) =>
  state.projects.find(({ id }) => id === projectId);
const over = ({ expiresAt }, now) =>
  expiresAt !== undefined && now >= expiresAt;
function check({ text, kind, origin, expiresAt }, now) {
  if (!origins.includes(origin)) return "not_asked";
  if (!kinds.includes(kind)) return "invalid_kind";
  if (!isLine(text, LIMITS.text)) return "invalid_text";
  if (secret.test(text)) return "looks_secret";
  if (expiresAt !== undefined && (!isTime(expiresAt) || expiresAt <= now))
    return "invalid_expiry";
}

// Only these words, from the start, ask TB to keep something. It returns what
// to remember. The caller still says where the words came from.
function rememberCommand(text) {
  if (typeof text !== "string") return;
  const match =
    /^(?:please )?remember (?:this )?for this project(?:\s*[:,]\s*|\s+that\s+)(\S.*)$/i.exec(
      text.trim(),
    );
  return match?.[1];
}

module.exports = {
  LIMITS,
  ProjectPreferences,
  VERSION,
  kinds,
  origins,
  rememberCommand,
};
