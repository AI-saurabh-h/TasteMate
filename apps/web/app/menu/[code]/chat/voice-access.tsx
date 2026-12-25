"use client";

import Script from "next/script";
import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type Ref,
} from "react";
import type { components } from "../../../../../../packages/contracts/generated/ai";
import type { MenuLocale } from "../../guest-data";
import styles from "./chat.module.css";
import type { GuestVoiceAccess } from "./voice-config";
import { requestVoicePass } from "./voice-pass";

type Widget = {
  render: (
    element: HTMLElement,
    options: {
      sitekey: string;
      action: string;
      callback: (token: string) => void;
      "error-callback": () => void;
      "expired-callback": () => void;
    },
  ) => string;
  remove: (id: string) => void;
};
type Lease = components["schemas"]["Lease"];
export type VoiceReply = components["schemas"]["VoiceResult"];
export type VoiceHandle = { close: () => Promise<void> };
type Control =
  | { action: "open"; voicePass: string }
  | { action: "resume"; lease: string }
  | {
      action: "heartbeat" | "detach" | "close";
      lease: string;
      connectionId: string;
    }
  | { action: "cancel"; lease: string; connectionId: string; turnId: string };
type Phase =
  | "idle"
  | "verifying"
  | "ready"
  | "permission"
  | "recording"
  | "waiting"
  | "playback"
  | "reconnect"
  | "reconnecting";

const MAX_BYTES = 2_000_000;
const MAX_RECORDING_MS = 12_000;
const mediaTypes = [
  "audio/webm;codecs=opus",
  "audio/mp4",
  "audio/ogg;codecs=opus",
];
const copy = {
  en: {
    enable: "Start voice",
    demo: "Demo voice uses a sample transcript and silent audio.",
    ready: "Tap Record and speak. You can record for up to 12 seconds.",
    unavailable: "Voice is unavailable. You can still use text chat.",
    microphone:
      "Allow microphone access in your browser, or type your question.",
    unsupported:
      "This browser cannot record here. You can still type your question.",
    privacy:
      "Recording sends your question to speech services. Leave out personal information.",
    record: "Record a question",
    replace: "Stop and record a new question",
    send: "Finish recording",
    recording: "Recording…",
    waiting: "Checking the menu…",
    stop: "Stop voice turn",
    stopped: "Voice turn stopped.",
    reconnect: "Reconnect voice",
    disconnected: "Voice disconnected. Reconnect or type your question.",
    playback: "TasteMate audio reply",
    pressPlay: "Tap Play to hear the reply.",
    playing: "Playing the reply…",
    typeInstead: "Type instead",
  },
  hi: {
    enable: "आवाज़ शुरू करें",
    demo: "डेमो में उदाहरण के तौर पर लिखित सवाल और बिना आवाज़ का ऑडियो इस्तेमाल होता है।",
    ready: "रिकॉर्ड दबाकर बोलें। आप 12 सेकंड तक रिकॉर्ड कर सकते हैं।",
    unavailable: "आवाज़ उपलब्ध नहीं है। आप लिखकर पूछ सकते हैं।",
    microphone: "ब्राउज़र में माइक्रोफ़ोन की अनुमति दें या अपना सवाल लिखें।",
    unsupported: "यह ब्राउज़र रिकॉर्ड नहीं कर सकता। अपना सवाल लिखें।",
    privacy: "रिकॉर्ड किया हुआ सवाल स्पीच सेवा को भेजा जाता है। निजी जानकारी न दें।",
    record: "सवाल रिकॉर्ड करें",
    replace: "रोककर नया सवाल रिकॉर्ड करें",
    send: "रिकॉर्डिंग पूरी करें",
    recording: "रिकॉर्डिंग जारी है…",
    waiting: "मेनू की जाँच हो रही है…",
    stop: "आवाज़ रोकें",
    stopped: "आवाज़ रोक दी गई।",
    reconnect: "आवाज़ फिर से जोड़ें",
    disconnected: "आवाज़ का कनेक्शन टूट गया। फिर से जोड़ें या लिखकर पूछें।",
    playback: "TasteMate का ऑडियो जवाब",
    pressPlay: "जवाब सुनने के लिए चलाएँ बटन दबाएँ।",
    playing: "जवाब चल रहा है…",
    typeInstead: "लिखकर पूछें",
  },
  mr: {
    enable: "आवाज सुरू करा",
    demo: "डेमोमध्ये नमुना प्रश्न आणि आवाज नसलेले ऑडिओ वापरले जाते.",
    ready: "रेकॉर्ड करा दाबून बोला. तुम्ही 12 सेकंदांपर्यंत रेकॉर्ड करू शकता.",
    unavailable: "आवाज उपलब्ध नाही. तुम्ही लिहून विचारू शकता.",
    microphone: "ब्राउझरमध्ये मायक्रोफोनला परवानगी द्या किंवा प्रश्न लिहा.",
    unsupported: "या ब्राउझरमध्ये रेकॉर्ड करता येत नाही. तुमचा प्रश्न लिहा.",
    privacy: "रेकॉर्ड केलेला प्रश्न स्पीच सेवेकडे पाठवला जातो. वैयक्तिक माहिती देऊ नका.",
    record: "प्रश्न रेकॉर्ड करा",
    replace: "थांबवून नवीन प्रश्न रेकॉर्ड करा",
    send: "रेकॉर्डिंग पूर्ण करा",
    recording: "रेकॉर्डिंग सुरू आहे…",
    waiting: "मेनू तपासत आहे…",
    stop: "आवाज थांबवा",
    stopped: "आवाज थांबवला.",
    reconnect: "आवाज पुन्हा जोडा",
    disconnected: "आवाजाचा संपर्क तुटला. पुन्हा जोडा किंवा प्रश्न लिहा.",
    playback: "TasteMate चे ऑडिओ उत्तर",
    pressPlay: "उत्तर ऐकण्यासाठी प्ले दाबा.",
    playing: "उत्तर ऐकू येत आहे…",
    typeInstead: "लिहून विचारा",
  },
};

export function VoiceAccess({
  code,
  access,
  locale,
  onReply,
  onType,
  handle,
  disabled,
}: {
  code: string;
  access: GuestVoiceAccess;
  locale: MenuLocale;
  onReply: (result: VoiceReply) => void;
  onType: () => void;
  handle: Ref<VoiceHandle>;
  disabled: boolean;
}) {
  const labels = copy[locale];
  const [phase, setPhase] = useState<Phase>("idle");
  const [loaded, setLoaded] = useState(false);
  const [message, setMessage] = useState("");
  const current = useRef<Lease | null>(null);
  const container = useRef<HTMLDivElement>(null);
  const player = useRef<HTMLAudioElement>(null);
  const audioUrl = useRef<string | null>(null);
  const operation = useRef(0);
  const capture = useRef<{ recorder: MediaRecorder; timer: number } | null>(
    null,
  );
  const running = useRef<{ turnId: string; abort: AbortController } | null>(
    null,
  );
  const reconnecting = useRef(false);
  const endpoint = `/menu/${code}/chat/voice`;
  const connected = [
    "ready",
    "permission",
    "recording",
    "waiting",
    "playback",
  ].includes(phase);

  const control = useCallback(
    (input: Control) =>
      fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input),
        keepalive: true,
        signal: AbortSignal.timeout(7000),
      }).catch(() => null),
    [endpoint],
  );

  const stop = useCallback(() => {
    operation.current++;
    const recording = capture.current;
    capture.current = null;
    if (recording) {
      window.clearTimeout(recording.timer);
      recording.recorder.onstop = null;
      recording.recorder.ondataavailable = null;
      recording.recorder.onerror = null;
      if (recording.recorder.state !== "inactive") recording.recorder.stop();
      recording.recorder.stream.getTracks().forEach((track) => track.stop());
    }
    if (player.current) {
      player.current.pause();
      player.current.removeAttribute("src");
      player.current.load();
    }
    if (audioUrl.current) URL.revokeObjectURL(audioUrl.current);
    audioUrl.current = null;
    const turn = running.current;
    running.current = null;
    turn?.abort.abort();
    const lease = current.current;
    return lease && turn
      ? control({
          action: "cancel",
          lease: lease.lease,
          connectionId: lease.connectionId,
          turnId: turn.turnId,
        })
      : Promise.resolve(null);
  }, [control]);

  const release = useCallback(async () => {
    const lease = current.current;
    const stopped = stop();
    current.current = null;
    if (lease) {
      await Promise.all([
        stopped,
        control({
          action: "close",
          lease: lease.lease,
          connectionId: lease.connectionId,
        }),
      ]);
    }
  }, [control, stop]);

  const close = useCallback(() => {
    setPhase("idle");
    setMessage("");
    return release();
  }, [release]);
  useImperativeHandle(handle, () => ({ close }), [close]);

  useEffect(() => {
    const hide = () => void close();
    window.addEventListener("pagehide", hide);
    return () => {
      window.removeEventListener("pagehide", hide);
      void release();
    };
  }, [close, release]);

  useEffect(() => {
    if (!connected) return;
    let active = true;
    let inFlight = false;
    const lost = () => {
      if (!active || reconnecting.current) return;
      active = false;
      const lease = current.current;
      void stop();
      if (lease)
        void control({
          action: "detach",
          lease: lease.lease,
          connectionId: lease.connectionId,
        });
      setPhase("reconnect");
      setMessage(labels.disconnected);
    };
    const timer = window.setInterval(async () => {
      const lease = current.current;
      if (!lease || inFlight) return;
      if (Date.parse(lease.expiresAt) <= Date.now()) return lost();
      inFlight = true;
      const response = await control({
        action: "heartbeat",
        lease: lease.lease,
        connectionId: lease.connectionId,
      });
      inFlight = false;
      if (!response?.ok) lost();
    }, 4000);
    window.addEventListener("offline", lost);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("offline", lost);
    };
  }, [connected, control, labels, stop]);

  const verificationFailed = useCallback(() => {
    setMessage(labels.unavailable);
    setPhase("idle");
  }, [labels]);

  const openVoice = useCallback(
    async (isCurrent: () => boolean, challenge?: string) => {
      try {
        const result = await requestVoicePass(code, challenge);
        if (!isCurrent()) return;
        if (!result.pass) return verificationFailed();
        const response = await control({
          action: "open",
          voicePass: result.pass.pass,
        });
        if (!response?.ok) {
          if (isCurrent()) verificationFailed();
          return;
        }
        const lease: Lease = await response.json();
        if (!isCurrent()) {
          void control({
            action: "close",
            lease: lease.lease,
            connectionId: lease.connectionId,
          });
          return;
        }
        current.current = lease;
        setMessage(labels.ready);
        setPhase("ready");
      } catch {
        if (isCurrent()) verificationFailed();
      }
    },
    [code, control, labels, verificationFailed],
  );

  const siteKey = access.mode === "managed" ? access.siteKey : undefined;
  useEffect(() => {
    if (!siteKey || phase !== "verifying" || !loaded || !container.current)
      return;
    const turnstile = (window as Window & { turnstile?: Widget }).turnstile;
    if (!turnstile) return;
    const version = operation.current;
    let active = true;
    const isCurrent = () => active && operation.current === version;
    const failed = () => {
      if (isCurrent()) verificationFailed();
    };
    const id = turnstile.render(container.current, {
      sitekey: siteKey,
      action: "voice_admission",
      callback: (token) => void openVoice(isCurrent, token),
      "error-callback": failed,
      "expired-callback": failed,
    });
    return () => {
      active = false;
      turnstile.remove(id);
    };
  }, [phase, loaded, siteKey, openVoice, verificationFailed]);

  async function resume() {
    const lease = current.current;
    if (!lease || reconnecting.current) return;
    reconnecting.current = true;
    const version = operation.current;
    setPhase("reconnecting");
    try {
      await control({
        action: "detach",
        lease: lease.lease,
        connectionId: lease.connectionId,
      });
      const response = await control({ action: "resume", lease: lease.lease });
      if (!response?.ok) throw new Error("Voice reconnect failed.");
      const next: Lease = await response.json();
      if (operation.current !== version) {
        void control({
          action: "close",
          lease: next.lease,
          connectionId: next.connectionId,
        });
        return;
      }
      current.current = next;
      setPhase("ready");
      setMessage(labels.ready);
    } catch {
      if (operation.current === version) {
        await close();
        setMessage(labels.unavailable);
      }
    } finally {
      reconnecting.current = false;
    }
  }

  async function send(recording: Blob, version: number) {
    const lease = current.current;
    if (!lease || operation.current !== version) return;
    if (
      !recording.size ||
      recording.size > MAX_BYTES ||
      !mediaTypes.some(
        (type) => type.split(";")[0] === recording.type.split(";")[0],
      )
    ) {
      setPhase("ready");
      setMessage(labels.unsupported);
      return;
    }
    const turn = { turnId: crypto.randomUUID(), abort: new AbortController() };
    running.current = turn;
    setPhase("waiting");
    setMessage(labels.waiting);
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": recording.type,
          "x-voice-lease": lease.lease,
          "x-voice-connection": lease.connectionId,
          "x-voice-turn": turn.turnId,
        },
        body: recording,
        signal: AbortSignal.any([
          turn.abort.signal,
          AbortSignal.timeout(36_000),
        ]),
      });
      if (!response.ok) throw new Error("Voice turn unavailable.");
      const result: VoiceReply = await response.json();
      if (
        operation.current !== version ||
        running.current !== turn ||
        result.turnId !== turn.turnId ||
        !player.current
      )
        return;
      const wav = Uint8Array.from(atob(result.audioBase64), (char) =>
        char.charCodeAt(0),
      );
      audioUrl.current = URL.createObjectURL(
        new Blob([wav], { type: "audio/wav" }),
      );
      onReply(result);
      player.current.src = audioUrl.current;
      setPhase("playback");
      setMessage("");
      void player.current.play().catch(() => {
        if (operation.current === version) setMessage(labels.pressPlay);
      });
    } catch {
      if (operation.current !== version) return;
      void stop();
      setPhase("ready");
      setMessage(labels.unavailable);
    }
  }

  async function record() {
    if (!current.current) return;
    if (
      !navigator.mediaDevices?.getUserMedia ||
      !window.MediaRecorder ||
      !crypto.randomUUID
    ) {
      setMessage(labels.unsupported);
      return;
    }
    const type = mediaTypes.find((value) =>
      MediaRecorder.isTypeSupported(value),
    );
    if (!type) {
      setMessage(labels.unsupported);
      return;
    }
    const cancelled = stop();
    const version = operation.current;
    setPhase("permission");
    setMessage("");
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      });
      if (version === operation.current) await cancelled;
      if (version !== operation.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      const recorder = new MediaRecorder(stream, {
        mimeType: type,
        audioBitsPerSecond: 64_000,
      });
      const chunks: Blob[] = [];
      let size = 0;
      recorder.ondataavailable = ({ data }) => {
        size += data.size;
        if (size > MAX_BYTES) {
          void stop();
          setPhase("ready");
          setMessage(labels.unavailable);
        } else if (data.size) chunks.push(data);
      };
      recorder.onerror = () => {
        if (version !== operation.current) return;
        void stop();
        setPhase("ready");
        setMessage(labels.unavailable);
      };
      recorder.onstop = () => {
        if (version !== operation.current || !capture.current) return;
        window.clearTimeout(capture.current.timer);
        capture.current = null;
        recorder.stream.getTracks().forEach((track) => track.stop());
        void send(
          new Blob(chunks, { type: recorder.mimeType.toLowerCase() }),
          version,
        );
      };
      const timer = window.setTimeout(() => {
        if (recorder.state === "recording") recorder.stop();
      }, MAX_RECORDING_MS);
      capture.current = { recorder, timer };
      recorder.start(200);
      setPhase("recording");
      setMessage(labels.recording);
    } catch {
      stream?.getTracks().forEach((track) => track.stop());
      if (operation.current === version) {
        void stop();
        setPhase("ready");
        setMessage(labels.microphone);
      }
    }
  }

  const canRecord =
    phase === "ready" || phase === "waiting" || phase === "playback";
  const canStop = ["recording", "permission", "waiting", "playback"].includes(
    phase,
  );
  return (
    <div className={styles.voice} data-phase={phase}>
      {access.mode === "mock" ? (
        <p>{labels.demo}</p>
      ) : (
        phase !== "idle" && <p>{labels.privacy}</p>
      )}
      <div className={styles.controls}>
        {phase === "idle" && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => {
              setMessage("");
              setPhase("verifying");
              if (access.mode === "mock") {
                const version = ++operation.current;
                void openVoice(() => operation.current === version);
              }
            }}
          >
            {labels.enable}
          </button>
        )}
        {canRecord && (
          <button
            type="button"
            disabled={disabled}
            onClick={() => void record()}
          >
            {phase === "ready" ? labels.record : labels.replace}
          </button>
        )}
        {phase === "recording" && (
          <button
            type="button"
            onClick={() => {
              const recorder = capture.current?.recorder;
              if (recorder?.state === "recording") recorder.stop();
            }}
          >
            {labels.send}
          </button>
        )}
        {canStop && (
          <button
            type="button"
            onClick={() => {
              void stop();
              setPhase("ready");
              setMessage(labels.stopped);
            }}
          >
            {labels.stop}
          </button>
        )}
        {phase === "reconnect" && (
          <button type="button" onClick={() => void resume()}>
            {labels.reconnect}
          </button>
        )}
        {phase !== "idle" && (
          <button
            className={styles.secondary}
            type="button"
            onClick={() => {
              void close();
              onType();
            }}
          >
            {labels.typeInstead}
          </button>
        )}
      </div>
      {phase === "verifying" && siteKey && (
        <>
          <div ref={container} />
          <Script
            src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
            strategy="afterInteractive"
            onReady={() => setLoaded(true)}
            onError={verificationFailed}
          />
        </>
      )}
      <audio
        ref={player}
        controls
        hidden={phase !== "playback"}
        aria-label={labels.playback}
        onPlay={() => setMessage(labels.playing)}
        onPause={(event) => {
          if (phase === "playback" && !event.currentTarget.ended)
            setMessage(labels.pressPlay);
        }}
        onEnded={(event) => {
          if (phase !== "playback" || !event.currentTarget.ended) return;
          running.current = null;
          setPhase("ready");
          setMessage("");
        }}
      />
      {message && <p role="status">{message}</p>}
    </div>
  );
}
