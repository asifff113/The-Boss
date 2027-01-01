// The voice models people can choose between, download and delete. One of them
// always stays, unless its files disappear from outside.
const { OnDevice } = require("./on-device");
const { parakeet } = require("./voice-model");
const { tinyasr } = require("./tinyasr");
const { model, modelDigest } = require("./whisper");

const source =
  "https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/";
// The same file that scripts/whisper.js puts in the installer.
const base = {
  id: "whisper",
  source,
  needs: { memory: 0, storage: 0.3 },
  files: [{ name: model, size: 59707625, digest: modelDigest }],
};
// Almost as accurate as Parakeet at less than a third of the size, but slower.
const small = {
  id: "small",
  source,
  needs: { memory: 0, storage: 0.5 },
  files: [
    {
      name: "ggml-small.en-q5_1.bin",
      size: 190098681,
      digest:
        "bfdff4894dcb76bbf647d56263ea2a96645423f1669176f4844a1bf8e478ad30",
    },
  ],
};
const sets = { whisper: base, tinyasr, parakeet, small };
// Which one takes over if the chosen one isn't here or can't start.
const order = Object.keys(sets);

class Voices {
  constructor({
    // One server for each of the models above.
    servers,
    // Models at a service, which need a key. See voice-cloud.js.
    cloud = {},
    folders,
    config,
    save,
    use,
    changed = () => {},
    // Only an installed TB has a copy of Whisper that may be deleted.
    installed = true,
    ...options
  }) {
    Object.assign(this, { servers, cloud, config, save, use, changed });
    this.installed = installed;
    this.files = {};
    this.order = order.filter((id) => servers[id]);
    for (const id of this.order)
      this.files[id] = new OnDevice({
        ...options,
        folder: folders[id],
        server: servers[id],
        set: sets[id],
        changed: ({ state }) => state === "ready" && this.arrived(id),
      });
  }
  ready(id) {
    const server = this.servers[id];
    return !!server && (server.ready ? server.ready() : server.available());
  }
  // The first one that's here, apart from `except`.
  other(except) {
    return this.order.find((id) => id !== except && this.ready(id));
  }
  // The model on this computer that was in use before a service was chosen.
  behind() {
    const { voiceBackup: id } = this.config();
    return Object.hasOwn(sets, id ?? "") && this.ready(id) ? id : this.other();
  }
  // Tells which model reads speech from now on. Only that one stays in memory.
  choose() {
    const { whisper } = this.servers;
    const { voiceModel, whisperDeleted } = this.config();
    const wanted = voiceModel || "whisper";
    // A model on this computer stands behind one at a service: the one that
    // was in use before, if it's still here.
    const online = Object.hasOwn(this.cloud, wanted) && this.cloud[wanted];
    const behind = online ? this.behind() : this.other();
    const chosen =
      !online && this.ready(wanted) ? wanted : (behind ?? "whisper");
    whisper.incomplete = !this.ready("whisper");
    whisper.deleted = whisper.incomplete && !!whisperDeleted;
    this.chosen = chosen;
    for (const id of this.order) this.servers[id].spare = null;
    // Whisper is what the others fall back on, so it has nothing behind it.
    if (chosen !== "whisper")
      this.servers[chosen].spare = this.servers[this.other(chosen)] ?? null;
    this.service = online && online.ready() ? wanted : "";
    if (this.service) {
      online.spare = behind ? this.servers[behind] : null;
      this.use(online);
    } else this.use(this.servers[chosen]);
    // Whisper Small needs seconds, so a quicker one shows the words meanwhile.
    const quick = ["tinyasr", "whisper", "parakeet"].find((id) =>
      this.ready(id),
    );
    const { small } = this.servers;
    if (small) small.helper = quick ? this.servers[quick] : null;
    const helper = chosen === "small" && !this.service && quick;
    for (const id of this.order)
      if (id !== chosen && id !== helper) this.servers[id].stop();
  }
  // An update brings back every file of TB. Delete Whisper again if somebody
  // did, but never the only model that's left.
  async start() {
    this.choose();
    if (!this.config().whisperDeleted || !this.ready("whisper")) return;
    if (!this.other("whisper")) return this.save({ whisperDeleted: false });
    await this.files.whisper.remove().catch(() => {});
    this.choose();
  }
  arrived(id) {
    // Whoever downloads a better one wants to use it. Whisper is there if needed.
    this.save(
      id === "whisper" ? { whisperDeleted: false } : { voiceModel: id },
    );
    this.choose();
    this.changed();
  }
  check(value) {
    const online = Object.hasOwn(this.cloud, value) && this.cloud[value];
    if (online) {
      if (!online.ready())
        throw Error(`Add your ${online.name} API key first.`);
      return online.fresh();
    }
    if (!this.ready(value || "whisper"))
      throw Error("Download this voice model first.");
  }
  state() {
    // Choosing is only offered where TB brings the programs for another voice model.
    if (
      !this.servers.parakeet?.available() &&
      !this.servers.tinyasr?.available()
    )
      return null;
    const found = { chosen: this.service || this.chosen, cloud: {} };
    for (const [id, voice] of Object.entries(this.cloud))
      found.cloud[id] = {
        name: voice.name,
        ready: voice.ready(),
        problem: voice.problem,
      };
    for (const id of this.order) {
      const { state, done, total, storage, needs } = this.files[id].state();
      const here = this.ready(id);
      // FreeVoice's copy belongs to FreeVoice. TB only reads it.
      const borrows = !!this.servers[id].borrows?.();
      found[id] = {
        state,
        done,
        total,
        here,
        room: storage >= needs.storage,
        needs: needs.storage,
        shared: here && state !== "ready",
        removable:
          done > 0 &&
          (id !== "whisper" || this.installed) &&
          // A part of a download can always go.
          (state !== "ready" || borrows || !!this.other(id)),
      };
    }
    return found;
  }
  async act(action, id) {
    if (!Object.hasOwn(this.files, id)) throw Error("Unknown voice model.");
    const files = this.files[id];
    if (action === "download") files.download();
    else if (action === "cancel") await files.cancel();
    else if (action === "remove") {
      if (!this.state()?.[id].removable)
        throw Error(
          "This is the only voice model. Download another one first.",
        );
      const { whisperDeleted = false } = this.config();
      if (id === "whisper") this.save({ whisperDeleted: true });
      // Speech goes to another one before this one is gone.
      const next = this.chosen === id && this.other(id);
      if (next && !this.service) this.use(this.servers[next]);
      try {
        await files.remove();
        if (this.config().voiceModel === id && !this.ready(id))
          this.save({ voiceModel: "" });
      } catch (error) {
        if (id === "whisper") this.save({ whisperDeleted });
        throw error;
      } finally {
        this.choose();
      }
      this.changed();
    }
    return this.state();
  }
  close() {
    for (const id of this.order) this.files[id].close();
  }
}
module.exports = { Voices, base, small };
