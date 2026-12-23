import { googleTurn, startGoogleLive } from "./google-actions";

type Turn = Extract<Awaited<ReturnType<typeof googleTurn>>, { reply: string }>;
type LiveMessage = {
  setupComplete?: object;
  error?: unknown;
  toolCallCancellation?: object;
  toolCall?: {
    functionCalls?: {
      id: string;
      name: string;
      args: { text: string; locale: string };
    }[];
  };
  serverContent?: {
    interrupted?: boolean;
    turnComplete?: boolean;
    outputTranscription?: { text?: string };
    modelTurn?: {
      parts?: { inlineData?: { data: string; mimeType: string } }[];
    };
  };
};
export function sameSpeech(expected: string, heard: string) {
  const clean = (s: string) =>
    s
      .normalize("NFKC")
      .toLowerCase()
      .replace(/[^\p{L}\p{M}\p{N}]+/gu, "");
  return !!clean(expected) && clean(expected) === clean(heard);
}
export function googleVoice(
  code: string,
  live: boolean,
  status: (s: string) => void,
  finish: (s: string) => void,
  show: (turn: Turn) => void,
  timing?: (ms: number) => void,
) {
  let lastSpeech = 0;
  let stopped = false,
    epoch = 0,
    ready = !live,
    active = false;
  let socket: WebSocket | undefined,
    stream: MediaStream | undefined,
    node: AudioWorkletNode | undefined;
  let player: AudioBufferSourceNode | undefined;
  const context = new AudioContext();
  const deadline = window.setTimeout(
    () => stop("Voice trial ended after five minutes."),
    300000,
  );
  let idle = 0;
  let checked = "",
    heard = "",
    samples: Uint8Array[] = [],
    size = 0;
  function resetIdle() {
    window.clearTimeout(idle);
    idle = window.setTimeout(
      () => stop("Voice paused after inactivity."),
      60000,
    );
  }
  function interrupt() {
    epoch++;
    player?.stop();
    player = undefined;
    checked = heard = "";
    samples = [];
    size = 0;
    active = false;
  }
  function stop(message = "") {
    if (stopped) return;
    stopped = true;
    interrupt();
    window.clearTimeout(deadline);
    window.clearTimeout(idle);
    node?.disconnect();
    stream?.getTracks().forEach((t) => t.stop());
    socket?.close();
    void context.close();
    finish(message);
  }
  function play(buffer: AudioBuffer) {
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    source.onended = () => {
      if (player === source && !stopped) {
        player = undefined;
        status("Listening…");
        resetIdle();
      }
    };
    player = source;
    status("Speaking · interrupt anytime");
    source.start();
    if (lastSpeech) {
      timing?.(Math.round(performance.now() - lastSpeech));
      lastSpeech = 0;
    }
  }
  async function check(input: Parameters<typeof googleTurn>[1], id?: string) {
    const turnId = ++epoch;
    active = true;
    status("Checking menu…");
    resetIdle();
    const answer = await googleTurn(code, input);
    if (stopped || epoch !== turnId) return;
    if (!("reply" in answer) || !answer.reply) {
      stop(
        answer.status === 429
          ? "Please wait a minute before asking again."
          : answer.status === 422
            ? "Could not transcribe. Try speaking again."
            : "Menu unavailable. Please try typing.",
      );
      return;
    }
    show(answer);
    if (id) {
      checked = answer.reply;
      socket?.send(
        JSON.stringify({
          toolResponse: {
            functionResponses: [
              { id, name: "check_menu", response: { reply: checked } },
            ],
          },
        }),
      );
    } else {
      if (!answer.audio) {
        stop("WaveNet unavailable. Read the reply above.");
        return;
      }
      const buffer = await context.decodeAudioData(
        Uint8Array.from(atob(answer.audio), (c) => c.charCodeAt(0)).buffer,
      );
      if (epoch === turnId && !stopped) {
        active = false;
        play(buffer);
      }
    }
  }
  function receive(message: LiveMessage) {
    if (stopped) return;
    if (message.error) {
      stop("Gemini Live unavailable.");
      return;
    }
    if (message.setupComplete) {
      ready = true;
      status("Listening…");
      return;
    }
    const content = message.serverContent;
    if (message.toolCallCancellation || content?.interrupted) {
      interrupt();
      status("Listening…");
      return;
    }
    const calls = message.toolCall?.functionCalls;
    if (calls) {
      const call = calls[0];
      if (
        calls.length !== 1 ||
        call.name !== "check_menu" ||
        !call.id ||
        active
      ) {
        stop("Please ask one menu question at a time.");
        return;
      }
      void check(call.args, call.id).catch(() =>
        stop("Could not check the menu."),
      );
      return;
    }
    if (!content) return;
    // Never play an unverified model answer. Compare the complete spoken transcript.
    if (checked) {
      heard += content.outputTranscription?.text ?? "";
      for (const part of content.modelTurn?.parts ?? []) {
        const inline = part.inlineData;
        if (!inline?.mimeType.startsWith("audio/pcm")) continue;
        const bytes = Uint8Array.from(atob(inline.data), (c) =>
          c.charCodeAt(0),
        );
        size += bytes.length;
        if (size > 3000000) {
          stop("Reply too long.");
          return;
        }
        samples.push(bytes);
      }
    }
    if (content.turnComplete) {
      // Live can finish the tool request turn while the menu lookup is pending.
      if (active && !checked) return;
      if (checked && size && sameSpeech(checked, heard)) {
        const data = new Uint8Array(size);
        let offset = 0;
        for (const chunk of samples) {
          data.set(chunk, offset);
          offset += chunk.length;
        }
        const pcm = new Int16Array(data.buffer);
        const out = context.createBuffer(1, pcm.length, 24000);
        const channel = out.getChannelData(0);
        for (let i = 0; i < pcm.length; i++) channel[i] = pcm[i] / 32768;
        interrupt();
        play(out);
      } else {
        interrupt();
        status("Listening · audio unverified, see text");
      }
    }
  }
  async function connect() {
    const auth = await startGoogleLive(code);
    if (stopped) return;
    if (!auth) {
      stop("Gemini Live couldn’t start. Check credentials or try again later.");
      return;
    }
    const ws = (socket = new WebSocket(
      "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained?access_token=" +
        encodeURIComponent(auth.token),
    ));
    ws.binaryType = "arraybuffer";
    ws.onopen = () => ws.send(JSON.stringify({ setup: { model: auth.model } }));
    ws.onclose = ws.onerror = () =>
      stop("Live connection ended. Tap Talk to reconnect.");
    ws.onmessage = (event) => {
      try {
        receive(
          JSON.parse(
            typeof event.data === "string"
              ? event.data
              : new TextDecoder().decode(event.data),
          ),
        );
      } catch {
        stop("Could not read the Live response.");
      }
    };
  }
  let frames: ArrayBuffer[] = [],
    talking = false,
    voiceFrames = 0,
    quiet = 0;
  function capture(frame: ArrayBuffer) {
    if (!ready || stopped) return;
    const pcm = new Int16Array(frame);
    let power = 0;
    for (const n of pcm) power += n * n;
    const voiced = power / pcm.length > 450 ** 2;
    if (voiced) lastSpeech = performance.now();
    voiceFrames = voiced ? voiceFrames + 1 : 0;
    if (live) {
      if (socket?.readyState !== WebSocket.OPEN) return;
      if (socket.bufferedAmount > 256000) {
        stop("Network too slow for live audio.");
        return;
      }
      socket.send(
        JSON.stringify({
          realtimeInput: {
            audio: {
              data: btoa(String.fromCharCode(...new Uint8Array(frame))),
              mimeType: "audio/pcm;rate=16000",
            },
          },
        }),
      );
      if (voiceFrames === 3) {
        resetIdle();
        if (player) {
          interrupt();
          status("Listening…");
        }
      }
      return;
    }
    frames.push(frame);
    if (!talking) {
      if (frames.length > 8) frames.shift();
      if (voiceFrames < 3) return;
      talking = true;
      interrupt();
      resetIdle();
      status("Listening…");
    }
    quiet = voiced ? 0 : quiet + 1;
    if (quiet >= 16 || frames.length >= 360) {
      const data = new FormData();
      data.set("pcm", new Blob(frames), "turn.pcm");
      frames = [];
      quiet = voiceFrames = 0;
      talking = false;
      void check(data).catch(() =>
        stop("Could not process audio. Please try again."),
      );
    }
  }
  async function start() {
    status("Starting microphone…");
    resetIdle();
    await context.resume();
    if (stopped) return;
    const mic = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        channelCount: 1,
      },
    });
    if (stopped) {
      mic.getTracks().forEach((t) => t.stop());
      return;
    }
    stream = mic;
    await context.audioWorklet.addModule("/tastemate-mic.js");
    if (stopped) return;
    node = new AudioWorkletNode(context, "tastemate-mic");
    node.port.onmessage = (e) => capture(e.data);
    context.createMediaStreamSource(mic).connect(node);
    node.connect(context.destination);
    if (live) {
      status("Connecting…");
      await connect();
    } else status("Listening…");
  }
  return {
    listen() {
      void start().catch(() =>
        stop("Check microphone permissions and try again."),
      );
    },
    stop,
  };
}
