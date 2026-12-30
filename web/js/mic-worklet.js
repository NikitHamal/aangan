// Collects mono microphone frames off the main thread and posts batched Float32Array chunks.
class MicCaptureProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.size = options?.processorOptions?.size || 4096;
    this.buf = new Float32Array(this.size);
    this.at = 0;
    this.alive = true;
    this.port.onmessage = e => { if (e.data === 'stop') this.alive = false; };
  }
  process(inputs) {
    if (!this.alive) return false;
    const input = inputs[0]?.[0];
    if (!input || !input.length) return true;
    let offset = 0;
    while (offset < input.length) {
      const take = Math.min(input.length - offset, this.size - this.at);
      this.buf.set(input.subarray(offset, offset + take), this.at);
      this.at += take;
      offset += take;
      if (this.at >= this.size) {
        this.port.postMessage(this.buf, [this.buf.buffer]);
        this.buf = new Float32Array(this.size);
        this.at = 0;
      }
    }
    return true;
  }
}
registerProcessor('mic-capture', MicCaptureProcessor);
