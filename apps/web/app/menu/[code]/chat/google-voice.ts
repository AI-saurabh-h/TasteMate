import { sameSpeech } from "./same-speech";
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
const stopWords = new Set(
  "stop|stop it|stop please|please stop|wait|wait a minute|one minute|hold on|enough|okay stop|ok stop|रुको|रुकिए|रुक जाओ|बस|बस करो|एक मिनट|थांबा|थांब|पुरे|बास|एक मिनिट".split(
    "|",
  ),
);
/** The guest only wants quiet. There is nothing to look up. */
export function onlyStops(text: string) {
  return stopWords.has(
    text
      .normalize("NFKC")
      .toLowerCase()
      .replace(/[^\p{L}\p{M}\s]+/gu, "")
      .replace(/\s+/g, " ")
      .trim(),
  );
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
  let guestSpeaking = false;
  let duckTimer = 0;
  const context = new AudioContext();
  const volume = context.createGain();
  volume.connect(context.destination);
  function fullVolume() {
    window.clearTimeout(duckTimer);
    volume.gain.value = 1;
  }
  // Get quiet at once, then stop when Gemini confirms speech. A cough or a
  // plate only dips the reply.
  function duck() {
    window.clearTimeout(duckTimer);
    volume.gain.value = 0.15;
    duckTimer = window.setTimeout(fullVolume, 1200);
  }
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
  const cues = new Map<string, AudioBuffer>();
  let cue: AudioBufferSourceNode | undefined;
  let cueTimer = 0,
    cueCount = 0,
    lastCue = -Infinity;
  // Waiting lines, recorded in the same voice as the replies. Without them the
  // guest just waits in silence.
  function loadCues() {
    for (const locale of ["en", "hi", "mr"])
      for (const take of [1, 2]) {
        const name = `${locale}-${take}`;
        void fetch(`/voice/${name}.wav`)
          .then((response) => {
            if (!response.ok) throw Error("Missing waiting line");
            return response.arrayBuffer();
          })
          .then((data) => context.decodeAudioData(data))
          .then((buffer) => cues.set(name, buffer))
          .catch(() => undefined);
      }
  }
  function cancelCue() {
    window.clearTimeout(cueTimer);
    cue?.stop();
    cue = undefined;
  }
  function scheduleCue(locale: string, turnId: number) {
    cueTimer = window.setTimeout(() => {
      const buffer = cues.get(`${locale}-${(cueCount % 2) + 1}`);
      if (
        !buffer ||
        stopped ||
        epoch !== turnId ||
        performance.now() - lastCue < 18000
      )
        return;
      cueCount++;
      lastCue = performance.now();
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.connect(volume);
      source.onended = () => {
        if (cue === source) cue = undefined;
      };
      cue = source;
      source.start();
    }, 850);
  }
  let remaining: string[] = [],
    playback: AudioBuffer[] = [];
  let retried = false,
    spoken = false;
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
    fullVolume();
    checked = heard = "";
    samples = [];
    size = 0;
    retried = spoken = false;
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
    source.connect(volume);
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
      guestSpeaking = true;
      status("Hearing you…");
    }
    if (message.voiceActivity?.type === "ACTIVITY_END") guestSpeaking = false;
    if (message.toolCallCancellation || content?.interrupted) {
      interrupt();
      listening();
      if (guestSpeaking) status("Hearing you…");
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
      guestSpeaking = false;
      if (onlyStops(call.args.text)) {
        interrupt();
        // The empty reply closes Gemini's request. Nothing it says is played.
        replyReceived = true;
        socket?.send(
          JSON.stringify({
            toolResponse: {
              functionResponses: [
                { id: call.id, name: "check_menu", response: { reply: "" } },
              ],
            },
          }),
        );
        listening();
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
        retried = false;
        spoken = true;
        checked = remaining.shift() ?? "";
        active = !!checked;
        if (player) playback.push(out);
        else play(out);
        if (checked)
          socket?.send(
            JSON.stringify({ realtimeInput: { text: "READ_NEXT " + checked } }),
          );
      } else if (checked && !retried && (spoken || !approvedAudio)) {
        // Drop the rejected audio and ask once more. Prepared audio is quicker,
        // but it would repeat sentences that the guest has already heard.
        retried = true;
        heard = "";
        samples = [];
        size = 0;
        if (!player) status("Preparing voice…");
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
      } else if (!player && !replyReceived && !guestSpeaking) {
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
      const passed = filterSpeech(frame, !!player);
      // More than one frame means that the filter has just opened.
      if (player && passed.length > 1) duck();
      for (const filtered of passed)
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
      loadCues();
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
