import type { Recognition } from "./conversation";

// Record one short utterance. Release the mic before sending audio or playing a reply.
export function recordingEngine(
  hi: boolean,
  transcribe: (data: FormData) => Promise<string>,
  status: (text: string) => void,
) {
  if (
    !navigator.mediaDevices?.getUserMedia ||
    !window.MediaRecorder ||
    !window.AudioContext
  )
    return;
  const mimeType = ["audio/webm;codecs=opus", "audio/mp4"].find((type) =>
    MediaRecorder.isTypeSupported(type),
  );
  if (!mimeType) return;
  return class implements Recognition {
    lang = hi ? "hi-IN" : "mr-IN";
    onresult!: Recognition["onresult"];
    onerror!: Recognition["onerror"];
    onend!: Recognition["onend"];
    private cancelled = false;
    private release = () => {};
    abort() {
      this.cancelled = true;
      this.release();
    }
    start() {
      void this.record().catch((error) => {
        this.release();
        if (!this.cancelled)
          this.onerror({
            error: error.name === "NotAllowedError" ? "not-allowed" : "audio",
          });
      });
    }
    private async record() {
      const context = new AudioContext();
      const session: {
        timer?: number;
        stream?: MediaStream;
        recorder?: MediaRecorder;
      } = {};
      this.release = () => {
        window.clearInterval(session.timer);
        if (session.recorder?.state === "recording") session.recorder.stop();
        session.stream?.getTracks().forEach((track) => track.stop());
        if (context.state !== "closed") void context.close();
      };
      await context.resume();
      if (this.cancelled) return;
      const stream = (session.stream =
        await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true },
        }));
      if (this.cancelled) {
        this.release();
        return;
      }
      const analyser = context.createAnalyser();
      context.createMediaStreamSource(stream).connect(analyser);
      const samples = new Uint8Array(analyser.fftSize);
      const recorder = (session.recorder = new MediaRecorder(stream, {
        mimeType,
        audioBitsPerSecond: 48000,
      }));
      const chunks: Blob[] = [];
      recorder.ondataavailable = (e) => chunks.push(e.data);
      const start = performance.now();
      let lastVoice = 0,
        frames = 0;
      recorder.onerror = () => {
        if (!this.cancelled) this.onerror({ error: "audio" });
      };
      recorder.onstop = async () => {
        this.release();
        if (this.cancelled) return;
        if (!lastVoice) {
          this.onerror({ error: "silence" });
          return;
        }
        status(hi ? "बात समझ रही हूँ…" : "शब्द ओळखत आहे…");
        const data = new FormData();
        data.set(
          "audio",
          new Blob(chunks, { type: mimeType }),
          "question." + (mimeType?.includes("webm") ? "webm" : "mp4"),
        );
        const transcript = await transcribe(data).catch(() => "");
        if (this.cancelled) return;
        if (!transcript) {
          this.onerror({ error: "transcription" });
          return;
        }
        this.onresult({ results: [[{ transcript }]] });
        this.onend();
      };
      recorder.start();
      status(hi ? "सुन रही हूँ…" : "ऐकत आहे…");
      session.timer = window.setInterval(() => {
        analyser.getByteTimeDomainData(samples);
        let power = 0;
        for (const value of samples) power += ((value - 128) / 128) ** 2;
        frames = power / samples.length > 0.012 ** 2 ? frames + 1 : 0;
        const now = performance.now();
        if (frames >= 2) lastVoice = now;
        if (
          now - start > 14000 ||
          (lastVoice ? now - lastVoice > 1050 : now - start > 8000)
        )
          this.release();
      }, 75);
    }
  };
}
