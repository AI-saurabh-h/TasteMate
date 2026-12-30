import { sentences } from "./sentences";
import { speechGate } from "./speech-gate";
import { googleTurn, startGoogleLive } from "./google-actions";

type Turn = Extract<Awaited<ReturnType<typeof googleTurn>>, { reply: string }>;
type LiveMessage = {
  setupComplete?: object;
  error?: unknown;
  toolCallCancellation?: object;
  voiceActivity?: { type?: string };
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
    inputTranscription?: { text?: string };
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
  inputMeter?: (level: number) => void,
  onMic?: (deviceId: string) => void,
) {
  let lastSpeech = 0;
  let approvedAudio: string | undefined;
  let replyReceived = false;
  let filterSpeech = speechGate();
  let stopped = false,
    epoch = 0,
    ready = !live,
    active = false;
  let socket: WebSocket | undefined,
    stream: MediaStream | undefined,
    node: AudioWorkletNode | undefined;
  let sourceNode: MediaStreamAudioSourceNode | undefined;
  let deviceRequest = 0;
  let player: AudioBufferSourceNode | undefined;
  const context = new AudioContext();
  const deadline = window.setTimeout(
    () => stop("Voice trial ended after five minutes."),
    300000,
  );
  let idle = 0;
  let lastSignal = 0;
  let micWarning = false;
  let waitingForSpeech = false;
  function listening() {
    waitingForSpeech = true;
    lastSignal = performance.now();
    micWarning = false;
    status("Listening…");
  }
  const monitor = window.setInterval(() => {
    if (stopped || !ready || !waitingForSpeech || active || player) return;
    if (!micWarning && performance.now() - lastSignal >= 5000) {
      micWarning = true;
      inputMeter?.(0);
      status("No microphone input. Unmute your mic or try another input.");
    }
  }, 1000);
  let cueTimer = 0,
    cuePlaying = false,
    cueCount = 0,
    lastCue = -Infinity;
  let remaining: string[] = [],
    playback: AudioBuffer[] = [];
  function cancelCue() {
    window.clearTimeout(cueTimer);
    if (cuePlaying) window.speechSynthesis?.cancel();
    cuePlaying = false;
  }
  function scheduleCue(locale: string, turnId: number) {
    const cues =
      locale === "mr"
        ? ["एक क्षण, मेनू पाहते.", "जरा पाहूया."]
        : locale === "hi"
          ? ["एक पल, मेन्यू देख लूँ।", "ज़रा देखती हूँ।"]
          : ["Let me check the menu.", "Give me a moment to check."];
    cueTimer = window.setTimeout(() => {
      const speech = window.speechSynthesis;
      if (
        !speech ||
        stopped ||
        epoch !== turnId ||
        performance.now() - lastCue < 18000
      )
        return;
      const voice = speech
        .getVoices()
        .find((v) => v.lang.split(/[-_]/)[0] === locale);
      if (!voice) return;
      const utterance = new SpeechSynthesisUtterance(
        cues[cueCount++ % cues.length],
      );
      utterance.voice = voice;
      utterance.lang = voice.lang;
      cuePlaying = true;
      lastCue = performance.now();
      utterance.onend = utterance.onerror = () => {
        cuePlaying = false;
      };
      speech.speak(utterance);
    }, 850);
  }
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
    cancelCue();
    remaining = [];
    playback = [];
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
    window.clearInterval(monitor);
    window.clearTimeout(deadline);
    frames = [];
    sourceNode?.disconnect();
    window.clearTimeout(idle);
    node?.disconnect();
    stream?.getTracks().forEach((t) => t.stop());
    socket?.close();
    void context.close();
    finish(message);
  }
  function play(buffer: AudioBuffer) {
    cancelCue();
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    source.onended = () => {
      if (player === source && !stopped) {
        player = undefined;
        const next = playback.shift();
        if (next) play(next);
        else if (active) status("Checking menu…");
        else listening();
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
    replyReceived = false;
    const turnId = ++epoch;
    waitingForSpeech = false;
    active = true;
    if (!(input instanceof FormData)) scheduleCue(input.locale, turnId);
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
    window.clearTimeout(cueTimer);
    show(answer);
    replyReceived = true;
    approvedAudio = answer.audio;
    if (id) {
      // Each model turn contains one sentence, so transcript verification and
      // playback can finish while the next sentence is still being generated.
      remaining = sentences(answer.reply);
      checked = remaining.shift()!;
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
      listening();
      // Preserve speech from the first tap while the Live socket authenticates.
      const opening = frames;
      frames = [];
      for (const frame of opening) capture(frame);
      return;
    }
    const content = message.serverContent;
    if (message.voiceActivity?.type === "ACTIVITY_START") {
      replyReceived = false;
      resetIdle();
      interrupt();
      listening();
    }
    if (message.toolCallCancellation || content?.interrupted) {
      interrupt();
      listening();
      return;
    }
    const calls = message.toolCall?.functionCalls;
    if (calls) {
      const call = calls[0];
      if (calls.length !== 1 || call.name !== "check_menu" || !call.id) {
        stop("Please ask one menu question at a time.");
        return;
      }
      if (active) {
        socket?.send(
          JSON.stringify({
            toolResponse: {
              functionResponses: [
                {
                  id: call.id,
                  name: "check_menu",
                  response: {
                    error:
                      "A reply is already in progress. Wait for the next guest question.",
                  },
                },
              ],
            },
          }),
        );
        return;
      }
      void check(call.args, call.id).catch(() =>
        stop("Could not check the menu."),
      );
      return;
    }
    if (!content) return;
    if (content.inputTranscription?.text?.trim() && !active && !player) {
      lastSignal = performance.now();
      micWarning = false;
      status("Hearing you…");
    }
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
        samples = [];
        size = 0;
        heard = "";
        checked = remaining.shift() ?? "";
        active = !!checked;
        if (player) playback.push(out);
        else play(out);
        if (checked)
          socket?.send(
            JSON.stringify({ realtimeInput: { text: "READ_NEXT " + checked } }),
          );
      } else if (checked) {
        interrupt();
        if (approvedAudio) {
          const turnId = epoch;
          active = true;
          status("Preparing voice…");
          void context
            .decodeAudioData(
              Uint8Array.from(atob(approvedAudio), (c) => c.charCodeAt(0))
                .buffer,
            )
            .then((buffer) => {
              if (stopped || epoch !== turnId) return;
              active = false;
              play(buffer);
            })
            .catch(() => {
              if (stopped || epoch !== turnId) return;
              active = false;
              listening();
              status(
                "Audio unavailable. Read the reply and continue speaking.",
              );
            });
          return;
        }
        listening();
        status("Voice audio unavailable. Please retry your question.");
      } else if (!player && !replyReceived) {
        listening();
        status("I missed that. Please say your question again.");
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
    if (stopped) return;
    lastSignal = performance.now();
    if (!ready) {
      frames.push(frame);
      // 100 × 40 ms. Never retain an unbounded recording on a slow connection.
      if (frames.length > 100) frames.shift();
      return;
    }
    const pcm = new Int16Array(frame);
    let power = 0;
    for (const n of pcm) power += n * n;
    const rms = Math.sqrt(power / pcm.length);
    inputMeter?.(Math.min(1, rms / 3000));
    if (rms > 90) {
      lastSignal = performance.now();
      if (micWarning && !active && !player) listening();
    }
    const voiced = rms > 450;
    if (voiced) lastSpeech = performance.now();
    voiceFrames = voiced ? voiceFrames + 1 : 0;
    if (live) {
      if (socket?.readyState !== WebSocket.OPEN) return;
      if (socket.bufferedAmount > 256000) {
        stop("Network too slow for live audio.");
        return;
      }
      for (const filtered of filterSpeech(frame))
        socket.send(
          JSON.stringify({
            realtimeInput: {
              audio: {
                data: btoa(String.fromCharCode(...new Uint8Array(filtered))),
                mimeType: "audio/pcm;rate=16000",
              },
            },
          }),
        );
      return;
    }
    frames.push(frame);
    if (!talking) {
      if (frames.length > 8) frames.shift();
      if (voiceFrames < 3) return;
      talking = true;
      interrupt();
      resetIdle();
      listening();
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
  async function openMic(deviceId?: string) {
    const request = ++deviceRequest;
    const mic = await navigator.mediaDevices.getUserMedia({
      audio: {
        ...(deviceId && { deviceId: { exact: deviceId } }),
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        channelCount: 1,
      },
    });
    if (stopped || request !== deviceRequest) {
      mic.getTracks().forEach((t) => t.stop());
      return;
    }
    const track = mic.getTracks()[0];
    const previous = stream;
    stream = mic;
    sourceNode?.disconnect();
    previous?.getTracks().forEach((t) => t.stop());
    filterSpeech = speechGate();
    frames = [];
    talking = false;
    voiceFrames = quiet = 0;
    track.onended = () => {
      if (stream === mic)
        stop("Microphone disconnected. Reconnect it and tap Talk.");
    };
    track.onmute = () => {
      if (stream !== mic || stopped) return;
      inputMeter?.(0);
      status("Microphone muted. Check your browser or device.");
    };
    track.onunmute = () => {
      if (stream === mic && !stopped && ready && !active && !player)
        listening();
    };
    sourceNode = context.createMediaStreamSource(mic);
    if (node) sourceNode.connect(node);
    onMic?.(track.getSettings?.().deviceId ?? deviceId ?? "");
    if (node && ready && !active && !player) listening();
  }
  async function start() {
    window.speechSynthesis?.getVoices();
    status("Starting microphone…");
    resetIdle();
    await context.resume();
    if (stopped) return;
    await openMic();
    if (stopped || !sourceNode) return;
    await context.audioWorklet.addModule("/tastemate-mic.js");
    if (stopped) return;
    node = new AudioWorkletNode(context, "tastemate-mic");
    node.onprocessorerror = () =>
      stop("Microphone audio stopped. Tap Talk to restart.");
    node.port.onmessage = (e) => capture(e.data);
    sourceNode.connect(node);
    node.connect(context.destination);
    if (live) {
      status("Connecting…");
      await connect();
    } else listening();
  }
  return {
    listen() {
      void start().catch((err: unknown) => {
        const name = err instanceof Error ? err.name : "";
        if (name === "NotAllowedError")
          stop(
            "Allow microphone access in your browser’s site settings, then tap Talk.",
          );
        else if (name === "NotFoundError" || name === "NotReadableError")
          stop(
            "Microphone unavailable. Connect a mic or close other apps using it.",
          );
        else
          stop(
            "Voice couldn’t start. Open this page in a new browser tab and try again.",
          );
      });
    },
    async switchMic(deviceId: string) {
      if (stopped) return;
      try {
        await openMic(deviceId);
      } catch {
        if (!stopped) status("Couldn’t switch microphones. Try another input.");
      }
    },
    stop,
  };
}
