// The voice models people can choose between, download and delete. One of them
// always stays, unless its files disappear from outside.
const { OnDevice } = require("./on-device");
const { parakeet } = require("./voice-model");
const { model, modelDigest } = require("./whisper");

// The same file that scripts/whisper.js puts in the installer.
const base = {
  id: "whisper",
  source:
    "https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/",
  needs: { memory: 0, storage: 0.3 },
  files: [{ name: model, size: 59707625, digest: modelDigest }],
};

class Voices {
  constructor({
    whisper,
    better,
    folders,
    config,
    save,
    use,
    changed = () => {},
    // Only an installed TB has a copy of Whisper that may be deleted.
    installed = true,
    ...options
  }) {
    Object.assign(this, { whisper, better, config, save, use, changed });
    this.installed = installed;
    const files = (id, server, set) =>
      new OnDevice({
        ...options,
        folder: folders[id],
        server,
        set,
        changed: ({ state }) => state === "ready" && this.arrived(id),
      });
    this.files = {
      whisper: files("whisper", whisper, base),
      parakeet: files("parakeet", better, parakeet),
    };
  }
  // Tells which model reads speech from now on. Only that one stays in memory.
  choose() {
    const { whisper, better } = this;
    const { voiceModel, whisperDeleted } = this.config();
    const here = whisper.available();
    whisper.incomplete = !here;
    whisper.deleted = !here && !!whisperDeleted;
    better.spare = here ? whisper : null;
    this.chosen =
      better.ready() && (voiceModel === "parakeet" || !here)
        ? "parakeet"
        : "whisper";
    const [now, other] =
      this.chosen === "parakeet" ? [better, whisper] : [whisper, better];
    this.use(now);
    other.stop();
  }
  // An update brings back every file of TB. Delete Whisper again if somebody
  // did, but never the only model that's left.
  async start() {
    this.choose();
    if (!this.config().whisperDeleted || !this.whisper.available()) return;
    if (!this.better.ready()) return this.save({ whisperDeleted: false });
    await this.files.whisper.remove().catch(() => {});
    this.choose();
  }
  arrived(id) {
    // Whoever downloads Parakeet wants to use it. Whisper is there if needed.
    this.save(
      id === "parakeet"
        ? { voiceModel: "parakeet" }
        : { whisperDeleted: false },
    );
    this.choose();
    this.changed();
  }
  check(value) {
    if (value ? !this.better.ready() : !this.whisper.available())
      throw Error("Download this voice model first.");
  }
  state() {
    if (!this.better.available()) return null;
    const read = (id, here) => {
      const { state, done, total, storage, needs } = this.files[id].state();
      return {
        state,
        done,
        total,
        here,
        room: storage >= needs.storage,
        needs: needs.storage,
      };
    };
    const whisper = read("whisper", this.whisper.available());
    const better = read("parakeet", this.better.ready());
    return {
      chosen: this.chosen,
      whisper: {
        ...whisper,
        removable:
          this.installed && whisper.done > 0 && (better.here || !whisper.here),
      },
      parakeet: {
        ...better,
        // FreeVoice's copy belongs to FreeVoice. TB only reads it.
        shared: better.here && better.state !== "ready",
        removable:
          better.done > 0 &&
          (whisper.here || better.state !== "ready" || this.better.borrows()),
      },
    };
  }
  async act(action, id) {
    if (!Object.hasOwn(this.files, id)) throw Error("Unknown voice model.");
    const files = this.files[id];
    if (action === "download") files.download();
    else if (action === "cancel") await files.cancel();
    else if (action === "remove") {
      if (!this.state()?.[id].removable)
        throw Error(
          "This is the only voice model. Download the other one first.",
        );
      if (id === "whisper") {
        const before = this.config();
        this.save({ whisperDeleted: true });
        // Speech goes to the other one before this one is gone.
        if (this.better.ready()) this.use(this.better);
        try {
          await files.remove();
        } catch (error) {
          this.save({ whisperDeleted: !!before.whisperDeleted });
          this.choose();
          throw error;
        }
      } else {
        if (this.whisper.available()) this.use(this.whisper);
        await files.remove();
        if (!this.better.ready()) this.save({ voiceModel: "" });
      }
      this.choose();
      this.changed();
    }
    return this.state();
  }
  close() {
    this.files.whisper.close();
    this.files.parakeet.close();
  }
}
module.exports = { Voices, base };
