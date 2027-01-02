const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const {
  LIMITS,
  TaskStore,
  VERSION,
  matchTaskWindow,
} = require("../app/task-store");

function fakeStorage({
  available = true,
  backend = "dpapi",
  key = crypto.randomBytes(32),
} = {}) {
  return {
    isEncryptionAvailable: () => available,
    getSelectedStorageBackend: () => backend,
    encryptString(plaintext) {
      const iv = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
      const body = Buffer.concat([
        cipher.update(plaintext, "utf8"),
        cipher.final(),
      ]);
      return Buffer.concat([iv, cipher.getAuthTag(), body]);
    },
    decryptString(buffer) {
      const iv = buffer.subarray(0, 12);
      const tag = buffer.subarray(12, 28);
      const body = buffer.subarray(28);
      const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(body), decipher.final()]).toString(
        "utf8",
      );
    },
  };
}

function makeTempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tb-task-store-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const sampleTask = (overrides = {}) => ({
  id: "task-1",
  text: "Complete rows 1-20",
  connection: '["chatgpt","gpt-6.1-terra","",""]',
  target: {
    handle: "461",
    file: "fixture.exe",
    exePath: "C:\\fixture\\fixture.exe",
    pid: 1234,
    started: "133800000000000000",
    title: "Checklist",
  },
  since: [],
  steps: [{ action: "click", observed: true }],
  pending: [],
  unverified: 0,
  completed: 10,
  segments: 1,
  elapsedMs: 42_000,
  offered: false,
  ...overrides,
});

test("saves and loads an encrypted, bounded checkpoint without leaking plaintext", (t) => {
  const dir = makeTempDir(t);
  const file = path.join(dir, "tasks.json");
  const storage = fakeStorage();
  const store = new TaskStore({ file, storage });

  assert.deepEqual(store.load(), { status: "empty", state: null });

  const saveResult = store.save({
    active: sampleTask({
      screenshot: "data:image/png;base64,SECRET",
      clipboard: "PRIVATE_CLIPBOARD",
      apiKey: "sk-secret",
      permissionGrant: true,
      pending: [
        {
          id: "disp-1",
          action: "click",
          effect: "send",
          observed: true,
          at: 1000,
        },
      ],
    }),
    paused: [sampleTask({ id: "task-paused", text: "Paused item" })],
    next: [{ id: "q-1", text: "Second task" }],
  });
  assert.equal(saveResult.ok, true);

  const onDisk = fs.readFileSync(file, "utf8");
  assert(!onDisk.includes("Complete rows 1-20"));
  assert(!onDisk.includes("SECRET"));
  assert(!onDisk.includes("PRIVATE_CLIPBOARD"));
  assert(!onDisk.includes("sk-secret"));
  assert(!onDisk.includes("permissionGrant"));
  const envelope = JSON.parse(onDisk);
  assert.equal(envelope.version, VERSION);
  assert.equal(envelope.encoding, "safeStorage");

  const loaded = store.load();
  assert.equal(loaded.status, "ok");
  assert.equal(loaded.state.active.id, "task-1");
  assert.equal(loaded.state.active.completed, 10);
  assert.equal(loaded.state.active.pending.length, 1);
  // Pending records are always restored as unobserved.
  assert.equal(loaded.state.active.pending[0].observed, false);
  assert.equal(loaded.state.active.unverified, 1);
  assert.equal("screenshot" in loaded.state.active, false);
  assert.equal("clipboard" in loaded.state.active, false);
  assert.equal("apiKey" in loaded.state.active, false);
  assert.equal("permissionGrant" in loaded.state.active, false);
  assert.equal(loaded.state.paused[0].id, "task-paused");
  assert.equal(loaded.state.next[0].text, "Second task");

  assert.equal(store.clear().ok, true);
  assert.deepEqual(store.load(), { status: "empty", state: null });
});

test("keeps visibly changed sensitive actions, including from older checkpoints", (t) => {
  const store = new TaskStore({
    file: path.join(makeTempDir(t), "tasks.json"),
    storage: fakeStorage(),
  });
  const send = { action: "click", effect: "send", observed: true };
  const load = (overrides) => {
    assert.equal(store.save({ active: sampleTask(overrides) }).ok, true);
    return store.load().state.active;
  };
  const many = Array.from({ length: 15 }, (_, i) => ({
    ...send,
    id: "sent-" + i,
    at: i,
    text: "PRIVATE",
  }));
  const kept = load({ sent: many }).sent;
  assert.equal(kept.length, 12);
  assert.deepEqual(kept.at(-1), { ...send, id: "sent-14", at: 14 });

  // Before 0.9.49, only the recent steps told that something was sent.
  const older = load({ steps: [send, { action: "scroll", observed: true }] });
  assert.equal(older.sent.length, 1);
  assert.equal(older.sent[0].effect, "send");
  assert.equal(
    load({ steps: [{ ...send, checked: true }], sent: [] }).sent.length,
    0,
  );
});

test("rejects unavailable or basic_text encryption and preserves prior valid checkpoint", (t) => {
  const dir = makeTempDir(t);
  const file = path.join(dir, "tasks.json");
  const goodStorage = fakeStorage();
  const goodStore = new TaskStore({ file, storage: goodStorage });
  assert.equal(goodStore.save({ active: sampleTask() }).ok, true);
  const prior = fs.readFileSync(file, "utf8");

  const unavailable = new TaskStore({
    file,
    storage: fakeStorage({ available: false }),
  });
  const r1 = unavailable.save({ active: sampleTask({ completed: 11 }) });
  assert.equal(r1.ok, false);
  assert.equal(r1.reason, "encryption_unavailable");
  assert.equal(fs.readFileSync(file, "utf8"), prior);

  const basicText = new TaskStore({
    file,
    storage: fakeStorage({ backend: "basic_text" }),
  });
  const r2 = basicText.save({ active: sampleTask({ completed: 12 }) });
  assert.equal(r2.ok, false);
  assert.equal(r2.reason, "encryption_unavailable");
  assert.equal(fs.readFileSync(file, "utf8"), prior);
});

test("reports corrupt, truncated, oversized, incompatible, and wrong-key records as unreadable", (t) => {
  const dir = makeTempDir(t);
  const file = path.join(dir, "tasks.json");
  const storage = fakeStorage();
  const store = new TaskStore({ file, storage });

  fs.writeFileSync(file, "");
  assert.equal(store.load().status, "unreadable");

  fs.writeFileSync(file, "{not json");
  assert.equal(store.load().status, "unreadable");

  fs.writeFileSync(
    file,
    JSON.stringify({ version: 99, encoding: "safeStorage", data: "AAAA" }),
  );
  assert.equal(store.load().status, "unreadable");

  fs.writeFileSync(file, "x".repeat(LIMITS.fileBytes + 1));
  assert.equal(store.load().reason, "oversized");

  assert.equal(store.save({ active: sampleTask() }).ok, true);
  const otherKeyStore = new TaskStore({ file, storage: fakeStorage() });
  assert.equal(otherKeyStore.load().reason, "decrypt_failed");

  const badPayload = storage
    .encryptString(JSON.stringify({ version: 1, paused: "oops", next: [] }))
    .toString("base64");
  fs.writeFileSync(
    file,
    JSON.stringify({
      version: VERSION,
      encoding: "safeStorage",
      data: badPayload,
    }),
  );
  assert.equal(store.load().reason, "invalid_schema");
});

test("queued tasks keep their IDs, and a checkpoint without them still loads", (t) => {
  const file = path.join(makeTempDir(t), "tasks.json");
  const storage = fakeStorage();
  const store = new TaskStore({ file, storage });
  const next = [{ id: "queued-1", text: "send summary report" }];
  assert.equal(store.save({ active: sampleTask(), next }).ok, true);
  const loaded = store.load();
  assert.equal(loaded.state.active.id, "task-1");
  assert.deepEqual(loaded.state.next, next);

  // Written by hand, as saving always adds an ID.
  const write = (queued) => {
    const data = storage.encryptString(
      JSON.stringify({
        version: VERSION,
        savedAt: 1,
        active: null,
        paused: [],
        next: queued,
      }),
    );
    fs.writeFileSync(
      file,
      JSON.stringify({
        version: VERSION,
        encoding: "safeStorage",
        data: data.toString("base64"),
      }),
    );
    return store.load();
  };
  const old = write([{ text: "send summary report" }]);
  assert.equal(old.status, "ok");
  assert.equal(old.state.next[0].text, "send summary report");
  assert.match(old.state.next[0].id, /^[0-9a-f-]{36}$/);
  assert.equal(write([{ id: "", text: "x" }]).status, "unreadable");
  assert.equal(write([{ id: 5, text: "x" }]).status, "unreadable");
});

test("work queued behind a task keeps that task’s ID", (t) => {
  const file = path.join(makeTempDir(t), "tasks.json");
  const store = new TaskStore({ file, storage: fakeStorage() });
  const next = [{ id: "b", text: "email it", after: "a" }];
  assert.equal(store.save({ active: sampleTask(), paused: [], next }).ok, true);
  assert.deepEqual(store.load().state.next, next);
  for (const after of [5, ""]) {
    store.save({
      active: sampleTask(),
      paused: [],
      next: [{ id: "b", text: "email it", after }],
    });
    assert.deepEqual(store.load().state.next, [], String(after));
  }
});

test("a task keeps its title, and a damaged title never costs the task", (t) => {
  const file = path.join(makeTempDir(t), "tasks.json");
  const store = new TaskStore({ file, storage: fakeStorage() });
  for (const [name, kept] of [
    ["June billing", "June billing"],
    [undefined, undefined],
    [5, undefined],
    ["", undefined],
    ["x".repeat(LIMITS.name + 1), "x".repeat(LIMITS.name)],
  ]) {
    store.save({
      active: sampleTask({ name }),
      paused: [],
      next: [{ id: "b", text: "email it", name }],
    });
    const { status, state } = store.load();
    assert.equal(status, "ok");
    assert.equal(state.active.name, kept);
    assert.equal(state.active.text, sampleTask().text);
    assert.equal(state.next[0].name, kept);
  }
});

test("every place for a task fits in the checkpoint, however long the words", (t) => {
  const file = path.join(makeTempDir(t), "tasks.json");
  const store = new TaskStore({ file, storage: fakeStorage() });
  const long = (length) => "অ".repeat(length);
  const task = (id) => ({
    ...sampleTask(),
    id: String(id),
    text: long(LIMITS.text),
    name: long(LIMITS.name),
    connection: long(LIMITS.connection),
    target: {
      handle: long(LIMITS.handle),
      file: long(LIMITS.file),
      exePath: long(LIMITS.exePath),
      pid: 4242,
      started: long(LIMITS.started),
      title: long(LIMITS.title),
    },
    since: Array(LIMITS.since).fill(long(LIMITS.sinceText)),
    steps: Array(LIMITS.steps).fill({
      action: long(LIMITS.label),
      effect: long(LIMITS.label),
      observed: true,
    }),
  });
  const saved = store.save({
    active: task("active"),
    paused: Array.from({ length: LIMITS.tasks }, (_, i) => task(i)),
    next: Array.from({ length: LIMITS.queue }, (_, i) => ({
      id: "queued-" + i,
      text: long(LIMITS.text),
      name: long(LIMITS.name),
      after: "0",
    })),
  });
  assert.equal(saved.ok, true, saved.reason);
  const loaded = store.load();
  assert.equal(loaded.status, "ok", loaded.reason);
  assert.equal(loaded.state.paused.length, LIMITS.tasks);
  assert.equal(loaded.state.next.length, LIMITS.queue);
});

test("window matching rejects handle-only, title-only, process-only, and duplicate candidates", () => {
  const saved = sampleTask().target;
  const exact = { ...saved };

  assert.equal(matchTaskWindow(saved, [exact]).status, "matched");
  assert.equal(matchTaskWindow(saved, []).status, "missing");
  assert.equal(
    matchTaskWindow(saved, [{ ...exact, file: "other.exe" }]).status,
    "missing",
  );
  // Handle alone (restarted process / recycled HWND) is insufficient.
  assert.equal(
    matchTaskWindow(saved, [{ ...exact, pid: 9999, started: "2" }]).status,
    "ambiguous",
  );
  // Title + file alone (new window handle) is insufficient.
  assert.equal(
    matchTaskWindow(saved, [{ ...exact, handle: "999" }]).status,
    "ambiguous",
  );
  // Same process + handle with changed title requires confirmation.
  assert.equal(
    matchTaskWindow(saved, [{ ...exact, title: "Other Doc" }]).status,
    "ambiguous",
  );
  // Duplicate matches are ambiguous.
  assert.equal(
    matchTaskWindow(saved, [exact, { ...exact }]).status,
    "ambiguous",
  );
  // Saved descriptor missing process start time cannot auto-match.
  assert.equal(
    matchTaskWindow({ ...saved, started: "" }, [exact]).status,
    "ambiguous",
  );
});

test("records lastError consistently on every unreadable load path", (t) => {
  const dir = makeTempDir(t);
  const file = path.join(dir, "tasks.json");
  const storage = fakeStorage();
  const store = new TaskStore({ file, storage });

  fs.writeFileSync(file, "");
  assert.equal(store.load().reason, "empty_or_invalid");
  assert.equal(store.lastError, "empty_or_invalid");

  fs.writeFileSync(file, "{not json");
  assert.equal(store.load().reason, "corrupt_json");
  assert.equal(store.lastError, "corrupt_json");

  fs.writeFileSync(file, "x".repeat(LIMITS.fileBytes + 1));
  assert.equal(store.load().reason, "oversized");
  assert.equal(store.lastError, "oversized");

  assert.equal(store.save({ active: sampleTask() }).ok, true);
  assert.equal(store.lastError, null);
  const otherKeyStore = new TaskStore({ file, storage: fakeStorage() });
  assert.equal(otherKeyStore.load().reason, "decrypt_failed");
  assert.equal(otherKeyStore.lastError, "decrypt_failed");
});
