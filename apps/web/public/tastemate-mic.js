// Downsample the device stream to mono signed PCM16, 40 ms per frame.
class TasteMateMic extends AudioWorkletProcessor {
  phase = 0;
  total = 0;
  count = 0;
  frame = new Int16Array(640);
  index = 0;
  process(inputs) {
    const channel = inputs[0]?.[0];
    if (!channel) return true;
    for (const sample of channel) {
      this.phase += 16000;
      this.total += sample;
      this.count++;
      if (this.phase < sampleRate) continue;
      this.phase -= sampleRate;
      this.frame[this.index++] =
        Math.max(-1, Math.min(1, this.total / this.count)) * 32767;
      this.total = this.count = 0;
      if (this.index === this.frame.length) {
        this.port.postMessage(this.frame.buffer, [this.frame.buffer]);
        this.frame = new Int16Array(640);
        this.index = 0;
      }
    }
    return true;
  }
}
registerProcessor("tastemate-mic", TasteMateMic);
