// AudioWorklet frames contain 40 ms of mono PCM at 16 kHz.
export function speechGate() {
  let floor = 100;
  let onset = 0;
  let quiet = 0;
  let speaking = false;
  let pending: ArrayBuffer[] = [];
  return (frame: ArrayBuffer): ArrayBuffer[] => {
    const samples = new Int16Array(frame);
    let power = 0;
    for (const sample of samples) power += sample * sample;
    const rms = Math.sqrt(power / samples.length);
    const voiced = rms > Math.max(450, floor * 3);
    if (!speaking && !voiced) floor += (rms - floor) * 0.05;
    if (!speaking) {
      pending.push(frame);
      if (pending.length > 10) pending.shift();
      onset = voiced ? onset + 1 : 0;
      // Require 240 ms of sustained input, retaining the beginning of the word.
      if (onset < 6) return [new ArrayBuffer(frame.byteLength)];
      speaking = true;
      quiet = 0;
      const opening = pending;
      pending = [];
      return opening;
    }
    quiet = voiced ? 0 : quiet + 1;
    if (quiet >= 50) {
      speaking = false;
      onset = 0;
    }
    // Preserve quiet syllables and word endings throughout the speech hangover.
    return [speaking ? frame : new ArrayBuffer(frame.byteLength)];
  };
}
