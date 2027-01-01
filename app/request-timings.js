const type = "tb-request-timing";
const phases = ["providerMs", "screenMs", "planMs", "verifiedActionMs"];
const outcomes = ["finished", "paused", "failed", "stopped"];

class RequestTimings {
  constructor({ now = () => performance.now(), report }) {
    this.now = now;
    this.report = report;
  }

  start(epoch) {
    this.active = { epoch, started: this.now(), times: {} };
  }

  transfer(previous, next) {
    if (this.active?.epoch === previous) this.active.epoch = next;
  }

  elapsed(active) {
    return Math.round((this.now() - active.started) * 10) / 10;
  }

  mark(epoch, phase) {
    const { active } = this;
    if (active?.epoch !== epoch || !phases.includes(phase)) return;
    active.times[phase] ??= this.elapsed(active);
  }

  finish(epoch, outcome) {
    const { active } = this;
    if (active?.epoch !== epoch || !outcomes.includes(outcome)) return;
    this.active = null;
    this.report({
      type,
      outcome,
      ...active.times,
      totalMs: this.elapsed(active),
    });
  }
}

module.exports = { RequestTimings, type, phases, outcomes };
