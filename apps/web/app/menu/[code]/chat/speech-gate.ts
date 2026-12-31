const learnFrames = 25;

// AudioWorklet frames contain 40 ms of mono PCM at 16 kHz.
export function speechGate() {
  let floor = 100;
  let onset = 0;
  let quiet = 0;
  let speaking = false;
  let pending: ArrayBuffer[] = [];
  let replyFrames = 0;
  let echo = 0;
  let recent: boolean[] = [];
  return (frame: ArrayBuffer, overReply = false): ArrayBuffer[] => {
    const samples = new Int16Array(frame);
    let power = 0;
    for (const sample of samples) power += sample * sample;
    const rms = Math.sqrt(power / samples.length);
    const voiced = rms > Math.max(450, floor * 3);
    // Echo cancellation makes a guest quieter and choppier during a reply. The
    // first second shows how much of the reply leaks into this microphone.
    // After that, accept anything clearly louder than the leak. Gemini still
    // decides whether the sound is speech.
    if (!overReply) replyFrames = echo = 0;
    else if (replyFrames < learnFrames) {
      replyFrames++;
      echo = Math.max(echo, rms);
    }
    const learned = replyFrames === learnFrames;
    const overEcho = learned && rms > Math.max(250, echo * 1.4);
    if (!speaking && !voiced) floor += (rms - floor) * 0.05;
    if (!speaking) {
      pending.push(frame);
      if (pending.length > 20) pending.shift();
      onset = voiced ? onset + 1 : 0;
      recent = [...recent, overEcho].slice(-8);
      // Require 240 ms of sustained input, or 160 ms within 320 ms over a reply.
      // The frames kept above retain the first word.
      if (onset < 6 && recent.filter(Boolean).length < 4)
        return [new ArrayBuffer(frame.byteLength)];
      speaking = true;
      quiet = 0;
      const opening = pending;
      pending = [];
      return opening;
    }
    quiet = voiced || overEcho ? 0 : quiet + 1;
    if (quiet >= 50) {
      speaking = false;
      onset = 0;
      recent = [];
    }
    // Preserve quiet syllables and word endings throughout the speech hangover.
    return [speaking ? frame : new ArrayBuffer(frame.byteLength)];
  };
}
