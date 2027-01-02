// TB-25. Organize a folder reversibly.
//
// Everything here is local and dependency free. The caller supplies the entries
// it already has permission to read, and the plan is produced from that
// manifest alone. Nothing in this module opens a network socket, calls a
// provider, reads the screen or sends desktop input.
//
// The work is three separate stages, so a person can look at the proposed
// result before anything moves:
//
//   1. `plan()` plans and never writes. It returns the proposed operations,
//      the collisions, the duplicates and a reversible manifest.
//   2. `apply()` moves only the operations the person approved, one at a time,
//      never overwriting, and records every move in a journal it can resume.
//   3. `undo()` walks the journal backwards and puts back only the files that
//      are still exactly what this module left them.
//
// Every move is fingerprinted, and every journal record keeps the fingerprint
// of the file as it was moved. A file that changed after the move is never put
// back: it is reported as skipped with `EChanged`, because guessing would risk
// losing someone's work.
const { createHash } = require("node:crypto");
const {
  constants,
  copyFileSync,
  existsSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
} = require("node:fs");
const { isAbsolute, resolve, sep } = require("node:path");

function fail(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function fingerprint(data) {
  return createHash("sha256").update(data).digest("hex");
}

// --- names -----------------------------------------------------------------

// Windows keeps these names for its own devices, with or without an extension.
const RESERVED = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\..*)?$/i;
const FORBIDDEN = '<>:"/|?*';
const BACKSLASH = String.fromCharCode(92);

// Control characters and the characters a file name may not hold.
function illegal(character) {
  const code = character.codePointAt(0);
  return code < 32 || FORBIDDEN.includes(character) || character === BACKSLASH;
}

function cleanName(name) {
  let out = "";
  for (const character of String(name))
    out += illegal(character) ? " " : character;
  return out
    .replace(/\s+/g, " ")
    .replace(/^[. ]+|[. ]+$/g, "")
    .slice(0, 200);
}

function targetName(entry, rule) {
  const base = cleanName(entry.name);
  const match = /^(.*?)(\.[^.]*)?$/.exec(base);
  const stem = match[1] || "untitled";
  const extension = match[2] || "";
  if (rule === "extension")
    return `${stem.toLowerCase()}${extension.toLowerCase()}`;
  if (rule === "lowercase") return `${stem.toLowerCase()}${extension}`;
  if (rule === "date") {
    const day = String(entry.mtime || "").slice(0, 10) || "undated";
    return `${day} ${stem}${extension}`;
  }
  if (rule === "prefix") return `tb-${stem}${extension}`;
  throw fail("EUnknownRule", `Unknown organize rule: ${rule}`);
}

// --- plan ------------------------------------------------------------------

// entries: [{ name, size, mtime, fingerprint, locked }]
// options.rule is one of "extension", "lowercase", "date" or "prefix".
// options.insensitive says the folder treats two names that differ only in
// case as one file. The caller states it, because only the caller knows the
// folder; planning is exact once it is stated, and the mover refuses to
// overwrite whatever the answer was.
//
// Returns { rule, operations, collisions, duplicates, blocked, unchanged,
// manifest }. A target is refused when a different file already holds that
// name, or when an earlier entry in the same manifest claims it, so a plan
// never proposes two moves onto one name. An entry whose own name already
// matches the rule is left alone, and an entry whose target is its own name
// with another spelling is a rename of that file alone.
function plan(entries, options = {}) {
  if (!Array.isArray(entries))
    throw fail("EInvalidManifest", "A plan needs a list of entries.");
  const rule = options.rule || "extension";
  const insensitive = options.insensitive === true;
  const key = (name) => (insensitive ? name.toLowerCase() : name);

  const occupied = new Map();
  for (const entry of entries)
    if (entry && typeof entry.name === "string")
      occupied.set(key(entry.name), entry.name);
  const claimed = new Map();
  const operations = [];
  const collisions = [];
  const duplicates = [];
  const blocked = [];
  const unchanged = [];

  for (const entry of entries) {
    if (!entry || typeof entry.name !== "string")
      throw fail("EInvalidManifest", "Every entry needs a name.");
    if (RESERVED.test(entry.name)) {
      blocked.push({ name: entry.name, code: "EReservedName" });
      continue;
    }
    const to = targetName(entry, rule);
    if (!to) {
      blocked.push({ name: entry.name, code: "EEmptyName" });
      continue;
    }
    if (to === entry.name) {
      unchanged.push(entry.name);
      continue;
    }
    const first = claimed.get(key(to));
    const holder = first ? first.name : occupied.get(key(to));
    if (holder && holder !== entry.name) {
      collisions.push({ from: entry.name, to, code: "ECollision", holder });
      if (first && first.fingerprint && first.fingerprint === entry.fingerprint)
        duplicates.push({ from: entry.name, to, first: first.name });
      continue;
    }
    claimed.set(key(to), entry);
    operations.push({
      from: entry.name,
      to,
      size: entry.size ?? null,
      mtime: entry.mtime ?? null,
      fingerprint: entry.fingerprint ?? null,
      locked: entry.locked === true,
      status: "planned",
    });
  }

  const manifest = {
    rule,
    insensitive,
    total: entries.length,
    planned: operations.length,
    collisions: collisions.length,
    duplicates: duplicates.length,
    blocked: blocked.length,
    unchanged: unchanged.length,
    operations,
  };
  return {
    rule,
    operations,
    collisions,
    duplicates,
    blocked,
    unchanged,
    manifest,
  };
}

// Only the operations the person approved are applied. Approval is by exact
// `from` and `to` pair, so an unapproved or re-planned change is left out.
function approve(planned, approved) {
  if (!Array.isArray(approved))
    throw fail("EInvalidApproval", "Approval must be a list of operations.");
  const wanted = new Set(approved.map((op) => `${op.from} ${op.to}`));
  return planned.operations.filter((op) => wanted.has(`${op.from} ${op.to}`));
}

// --- moving ----------------------------------------------------------------

// A mover confined to one folder. Names are single file names inside that
// folder: anything with a separator, a drive or a parent is refused. A move
// never replaces anything already at the destination, which is the whole
// "never overwrite" rule, and it checks the content it wrote before it removes
// the source.
function createMover(root, options = {}) {
  const base = resolve(root);
  const locked = options.locked || new Set();
  let step = 0;

  const inside = (name) => {
    if (
      typeof name !== "string" ||
      !name ||
      isAbsolute(name) ||
      name === "." ||
      name === ".." ||
      name.includes("/") ||
      name.includes(BACKSLASH)
    )
      throw fail("EOutsideFolder", `Refusing to touch ${name}.`);
    const full = resolve(base, name);
    if (!full.startsWith(base + sep))
      throw fail("EOutsideFolder", `Refusing to touch ${name}.`);
    return full;
  };

  const refuse = (error, what) => {
    const code = error.code === "EEXIST" ? "EExists" : error.code;
    if (["EBUSY", "EPERM", "EACCES"].includes(code))
      throw fail("ELocked", `${what} is locked.`);
    if (code === "ENOENT") throw fail("EMissing", `${what} is not there.`);
    throw fail(code || "EMoveFailed", `Could not move ${what}.`);
  };

  // Two names are the same file when the folder resolves both of them to the
  // same entry. That is the only case in which a destination that already
  // exists is acceptable, and it happens on a folder that ignores case.
  const sameFile = (a, b) => {
    if (!existsSync(a) || !existsSync(b)) return false;
    const one = statSync(a);
    const two = statSync(b);
    return one.dev === two.dev && one.ino === two.ino;
  };

  return {
    root: base,
    read(name) {
      return readFileSync(inside(name));
    },
    move(from, to) {
      const source = inside(from);
      const target = inside(to);
      if (from === to)
        throw fail("EInvalidOperation", "A move needs two different names.");
      if (locked.has(from) || locked.has(to))
        throw fail("ELocked", `${from} is locked.`);
      let data;
      try {
        data = readFileSync(source);
      } catch (error) {
        refuse(error, from);
      }
      const stamp = fingerprint(data);

      // Something already at the destination is only acceptable when it is
      // this very file under another spelling, which happens on a folder that
      // ignores case. Anything else is left untouched.
      const taken = existsSync(target);
      if (taken && !sameFile(source, target))
        throw fail("EExists", `${to} already exists.`);

      if (taken) {
        let way;
        do {
          step += 1;
          way = inside(`${to}.tb-25-${process.pid}-${step}.tmp`);
        } while (existsSync(way));
        renameSync(source, way);
        renameSync(way, target);
      } else {
        try {
          copyFileSync(source, target, constants.COPYFILE_EXCL);
        } catch (error) {
          refuse(error, from);
        }
        const written = readFileSync(target);
        if (fingerprint(written) !== stamp) {
          unlinkSync(target);
          throw fail("EChangedDuringMove", `${from} changed while it moved.`);
        }
        unlinkSync(source);
      }

      const after = readFileSync(target);
      if (fingerprint(after) !== stamp)
        throw fail("EChangedDuringMove", `${from} changed while it moved.`);
      return { fingerprint: stamp, movedFingerprint: fingerprint(after) };
    },
  };
}

// --- apply -----------------------------------------------------------------

// `move(from, to, op)` must refuse to overwrite. A refusal is recorded and the
// run continues, so one locked or taken file never stops the rest. Passing the
// journal of an earlier run resumes it: operations already moved are skipped.
function apply(operations, options = {}) {
  const { move, journal = [], limit = Infinity, shouldStop } = options;
  if (typeof move !== "function")
    throw fail("ENoMove", "An apply run needs a move function.");
  if (!Array.isArray(journal))
    throw fail("EInvalidJournal", "The journal must be a list.");

  const done = new Set(
    journal.filter((record) => record.status === "moved").map((r) => r.from),
  );
  const pending = operations.filter((op) => !done.has(op.from));
  const run = [...journal];
  let moved = 0;
  let failed = 0;
  let stopped = false;

  for (const op of pending) {
    if (moved >= limit || (shouldStop && shouldStop())) {
      stopped = true;
      break;
    }
    if (!op.from || !op.to || op.from === op.to)
      throw fail(
        "EInvalidOperation",
        "An operation needs two different names.",
      );
    let record;
    try {
      record = move(op.from, op.to, op);
    } catch (error) {
      failed += 1;
      run.push({ ...op, status: "failed", code: error.code || "EMoveFailed" });
      continue;
    }
    moved += 1;
    run.push({
      from: op.from,
      to: op.to,
      fingerprint: record?.fingerprint ?? op.fingerprint ?? null,
      movedFingerprint:
        record?.movedFingerprint ??
        record?.fingerprint ??
        op.fingerprint ??
        null,
      status: "moved",
    });
  }

  return { journal: run, moved, failed, stopped, pending: pending.length };
}

// --- undo ------------------------------------------------------------------

// Undo is exact. A file goes back only while its content is still the content
// this module moved; anything else is reported and left where it is.
function undo(journal, options = {}) {
  const { move, read } = options;
  if (typeof move !== "function")
    throw fail("ENoMove", "An undo run needs a move function.");
  if (typeof read !== "function")
    throw fail("ENoRead", "An undo run needs a read function.");

  const restored = [];
  const skipped = [];
  for (const record of [...journal].reverse()) {
    if (record.status !== "moved") continue;
    let current;
    try {
      current = read(record.to);
    } catch {
      skipped.push({ ...record, code: "EMissing" });
      continue;
    }
    const expected = record.movedFingerprint ?? record.fingerprint ?? null;
    if (expected && fingerprint(current) !== expected) {
      skipped.push({ ...record, code: "EChanged" });
      continue;
    }
    try {
      move(record.to, record.from, record);
    } catch (error) {
      skipped.push({ ...record, code: error.code || "EMoveFailed" });
      continue;
    }
    restored.push(record);
  }
  return { restored, skipped };
}

module.exports = {
  RESERVED,
  apply,
  approve,
  cleanName,
  createMover,
  fingerprint,
  plan,
  targetName,
  undo,
};
