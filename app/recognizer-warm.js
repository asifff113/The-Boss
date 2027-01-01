// TB-19: Warm only the selected local speech recognizer, deduplicate concurrent
// warm calls, cool down on idle timeout or selection switch, and report idle
// resource cost without ever starting unselected engines.
//
// Zero external dependencies; injectable clock/timers/resource sampler for
// deterministic tests. Nothing in app/main.js wires this module yet.

class RecognizerWarmer {
  constructor({
    selected = null,
    recognizers = {},
    idleTimeoutMs = 60000,
    now = () => performance.now(),
    setTimer = (fn, ms) => {
      const handle = setTimeout(fn, ms);
      handle.unref?.();
      return handle;
    },
    clearTimer = (handle) => clearTimeout(handle),
    sampleResource = () => {
      const mem = process.memoryUsage();
      return { rssBytes: mem.rss, cpuMs: 0 };
    },
  } = {}) {
    this.recognizers = { ...recognizers };
    this.selected = selected;
    this.idleTimeoutMs = idleTimeoutMs;
    this.now = now;
    this.setTimer = setTimer;
    this.clearTimer = clearTimer;
    this.sampleResource = sampleResource;

    this.active = null;
    this.inflight = null;
    this.idleTimer = null;
    this.warmedEngines = new Set();
    this.warmCount = 0;
    this.cooldownCount = 0;
    this.unselectedWarmedCount = 0;
    this.lastWarmDurationMs = null;
    this.lastIdleResource = { activeRecognizers: 0, rssBytes: 0, cpuMs: 0 };
  }

  _clearIdleTimer() {
    if (this.idleTimer !== null) {
      this.clearTimer(this.idleTimer);
      this.idleTimer = null;
    }
  }

  _scheduleIdleTimer() {
    this._clearIdleTimer();
    if (!this.active || !(this.idleTimeoutMs > 0)) return;
    this.idleTimer = this.setTimer(() => {
      this.idleTimer = null;
      void this.coolDown("idle");
    }, this.idleTimeoutMs);
  }

  _captureResource() {
    const sample = this.sampleResource({
      selected: this.selected,
      active: this.active,
    }) || { rssBytes: 0, cpuMs: 0 };
    this.lastIdleResource = {
      activeRecognizers: this.active ? 1 : 0,
      rssBytes: sample.rssBytes ?? 0,
      cpuMs: sample.cpuMs ?? 0,
    };
    return this.lastIdleResource;
  }

  async warm() {
    const name = this.selected;
    if (!name || !Object.hasOwn(this.recognizers, name)) {
      return {
        ok: false,
        reason: "no_selected_recognizer",
        active: this.active,
      };
    }
    if (this.active === name) {
      this._scheduleIdleTimer();
      return { ok: true, engine: name, reused: true };
    }
    if (this.inflight?.engine === name) {
      return this.inflight.promise;
    }

    const engine = this.recognizers[name];
    const started = this.now();
    const promise = (async () => {
      if (this.active && this.active !== name) {
        await this.coolDown("switch");
      }
      await engine.warm();
      const duration = Math.round((this.now() - started) * 1000) / 1000;
      this.active = name;
      this.warmedEngines.add(name);
      this.warmCount += 1;
      this.lastWarmDurationMs = duration;
      this._scheduleIdleTimer();
      this._captureResource();
      return { ok: true, engine: name, reused: false, durationMs: duration };
    })().finally(() => {
      if (this.inflight?.promise === promise) this.inflight = null;
    });

    this.inflight = { engine: name, promise };
    return promise;
  }

  touch() {
    if (!this.active) return false;
    this._scheduleIdleTimer();
    return true;
  }

  async coolDown(reason = "manual") {
    this._clearIdleTimer();
    const current = this.active;
    if (!current) {
      this._captureResource();
      return { ok: true, cooled: null, reason };
    }
    this.active = null;
    this.cooldownCount += 1;
    const engine = this.recognizers[current];
    if (engine && typeof engine.coolDown === "function") {
      await engine.coolDown();
    }
    this._captureResource();
    return { ok: true, cooled: current, reason };
  }

  async select(name) {
    if (name !== null && !Object.hasOwn(this.recognizers, name)) {
      return {
        ok: false,
        reason: "unknown_recognizer",
        selected: this.selected,
      };
    }
    if (this.active && this.active !== name) {
      await this.coolDown("switch");
    }
    this.selected = name;
    return { ok: true, selected: this.selected, active: this.active };
  }

  stats() {
    return {
      selected: this.selected,
      active: this.active,
      warmedEngines: [...this.warmedEngines],
      warmCount: this.warmCount,
      cooldownCount: this.cooldownCount,
      unselectedWarmedCount: this.unselectedWarmedCount,
      warmDurationMs: this.lastWarmDurationMs,
      idleResource: { ...this.lastIdleResource },
    };
  }
}

module.exports = { RecognizerWarmer };
