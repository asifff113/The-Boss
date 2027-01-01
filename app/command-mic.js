const { Speech } = require("./speech");

// One microphone opening belongs to one request. Its ID travels with each
// block so delayed renderer messages cannot enter a replacement capture.
class CommandMic {
  constructor(closed = () => {}) {
    this.closed = closed;
    this.sequence = 0;
  }
  get id() {
    return this.current?.id;
  }
  get held() {
    return !!this.current?.speech.pushToTalk;
  }
  arm(client, rate, held = false) {
    this.cancel();
    const id = ++this.sequence;
    // Live clients stream on their own. Keep a local endpoint as a fallback
    // if a provider takes too long to report the end of speech.
    const streaming = !client.speech;
    const speech =
      client.speech ??
      new Speech(
        () => {},
        () => {},
        null,
        rate,
      );
    speech.reset();
    speech.pushToTalk = held;
    speech.onEnd = () => {
      if (this.id !== id) return;
      if (streaming) this.release(id);
      else this.complete(client);
    };
    this.current = { id, client, speech, rate, streaming };
    return id;
  }
  audio(id, bytes) {
    const capture = this.current;
    if (
      !capture ||
      capture.id !== id ||
      !(bytes instanceof ArrayBuffer || ArrayBuffer.isView(bytes)) ||
      bytes.byteLength !== capture.rate / 25
    )
      return;
    capture.client.audio(bytes, id);
    if (capture.streaming && this.current === capture)
      capture.speech.push(bytes);
  }
  complete(client, id = this.id) {
    const capture = this.current;
    if (!capture || capture.client !== client || capture.id !== id) return;
    this.current = undefined;
    capture.speech.onEnd = undefined;
    capture.speech.pushToTalk = false;
    this.closed(capture.id);
    return capture;
  }
  release(id) {
    const capture = this.current;
    if (!capture || capture.id !== id) return;
    if (!capture.streaming && capture.speech.active) {
      capture.speech.end();
      return "submitted";
    }
    this.complete(capture.client);
    if (!capture.streaming) {
      capture.speech.reset();
      return "empty";
    }
    capture.client.endMicrophone?.(id);
    return capture.speech.active ? "submitted" : "empty";
  }
  cancel(id = this.id) {
    const capture = this.current;
    if (capture && capture.id === id) {
      this.complete(capture.client);
      capture.speech.reset();
    }
  }
}

module.exports = { CommandMic };
