/** Hands the microphone over in pieces of 1024 samples. */
registerProcessor("mic", class extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buf = new Float32Array(1024);
    this.n = 0;
  }
  process([input]) {
    for (const s of input[0] ?? []) {
      this.buf[this.n++] = s;
      if (this.n === 1024) {
        this.port.postMessage(this.buf.slice());
        this.n = 0;
      }
    }
    return true;
  }
});
