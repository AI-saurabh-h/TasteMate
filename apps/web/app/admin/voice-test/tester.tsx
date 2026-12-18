"use client";

import { useEffect, useRef, useState } from "react";
import type { components } from "../../../../../packages/contracts/generated/ai";
import styles from "../catalogue/catalogue.module.css";

type Reply = components["schemas"]["VoiceReply"];
type State = "idle" | "starting" | "recording" | "waiting" | "playing";

interface ActiveTurn {
  stream?: MediaStream;
  recorder?: MediaRecorder;
  timer?: ReturnType<typeof setTimeout>;
  abort?: AbortController;
  audio?: HTMLAudioElement;
  audioUrl?: string;
  submittedAt?: number;
}

function clearTurn(turn: ActiveTurn | undefined) {
  if (!turn) return;
  clearTimeout(turn.timer);
  if (turn.recorder?.state === "recording") turn.recorder.stop();
  turn.stream?.getTracks().forEach((track) => track.stop());
  turn.abort?.abort();
  turn.audio?.pause();
  if (turn.audioUrl) URL.revokeObjectURL(turn.audioUrl);
}

export function VoiceTester() {
  const [language, setLanguage] = useState("mr-IN");
  const [state, setState] = useState<State>("idle");
  const [notice, setNotice] = useState("");
  const [reply, setReply] = useState<Reply>();
  const [audioUrl, setAudioUrl] = useState("");
  const [playbackMs, setPlaybackMs] = useState<number>();
  const active = useRef<ActiveTurn | undefined>(undefined);

  useEffect(
    () => () => {
      const turn = active.current;
      active.current = undefined;
      clearTurn(turn);
    },
    [],
  );

  function beginTurn() {
    const last = active.current;
    const turn: ActiveTurn = {};
    active.current = turn;
    clearTurn(last);
    setReply(undefined);
    setPlaybackMs(undefined);
    setAudioUrl("");
    setNotice("");
    return turn;
  }

  function cancel() {
    beginTurn();
    setState("idle");
    setNotice("Turn stopped.");
  }

  async function ask(
    turn: ActiveTurn,
    body: Blob | string,
    contentType: string,
  ) {
    if (active.current !== turn) return;
    turn.submittedAt ??= performance.now();
    turn.abort = new AbortController();
    setState("waiting");
    try {
      const response = await fetch(
        `/admin/voice-test/turn?language=${language}`,
        {
          method: "POST",
          headers: { "Content-Type": contentType },
          body,
          signal: turn.abort.signal,
        },
      );
      const result = await response.json().catch(() => null);
      if (active.current !== turn) return;
      if (!response.ok) {
        setState("idle");
        setNotice(
          typeof result?.detail === "string"
            ? result.detail
            : "Voice is unavailable. Try again or type a question.",
        );
        return;
      }
      const answer: Reply = result;
      setReply(answer);
      if (!answer.audioBase64 || answer.mode === "mock") {
        setState("idle");
        return;
      }
      const bytes = Uint8Array.from(atob(answer.audioBase64), (character) =>
        character.charCodeAt(0),
      );
      turn.audioUrl = URL.createObjectURL(
        new Blob([bytes], { type: "audio/wav" }),
      );
      setAudioUrl(turn.audioUrl);
      setState("playing");
    } catch {
      if (active.current !== turn) return;
      setState("idle");
      setNotice("The preview could not answer. Try again or type a question.");
    }
  }

  async function record() {
    const turn = beginTurn();
    if (
      !navigator.mediaDevices?.getUserMedia ||
      typeof MediaRecorder === "undefined"
    ) {
      setState("idle");
      setNotice(
        "This browser cannot record audio. You can type your question below.",
      );
      return;
    }
    setState("starting");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true },
      });
      turn.stream = stream;
      if (active.current !== turn) {
        clearTurn(turn);
        return;
      }
      const mimeType = [
        "audio/webm;codecs=opus",
        "audio/mp4",
        "audio/ogg",
      ].find((type) => MediaRecorder.isTypeSupported(type));
      const recorder = new MediaRecorder(
        stream,
        mimeType ? { mimeType } : undefined,
      );
      turn.recorder = recorder;
      const chunks: Blob[] = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunks.push(event.data);
      };
      recorder.onstop = () => {
        clearTimeout(turn.timer);
        stream.getTracks().forEach((track) => track.stop());
        const type = recorder.mimeType || chunks[0]?.type || "";
        if (active.current === turn)
          void ask(turn, new Blob(chunks, { type }), type);
      };
      recorder.onerror = () => {
        if (active.current !== turn) return;
        cancel();
        setNotice(
          "The recording stopped unexpectedly. Try again or type your question.",
        );
      };
      recorder.start();
      turn.timer = setTimeout(() => {
        if (active.current === turn && recorder.state === "recording")
          stopRecording();
      }, 10000);
      setState("recording");
    } catch {
      if (active.current !== turn) return;
      clearTurn(turn);
      setState("idle");
      setNotice(
        "Microphone access is unavailable. Allow it in your browser or type your question.",
      );
    }
  }

  function stopRecording() {
    const turn = active.current;
    if (turn?.recorder?.state === "recording") {
      turn.submittedAt = performance.now();
      turn.recorder.stop();
      setState("waiting");
    }
  }

  return (
    <section className={styles.card}>
      <p>
        Use a sample question. In provider mode, recordings go to Sarvam and the
        transcript goes through TasteMate’s menu chat. TasteMate does not save
        either.
      </p>
      <label>
        Answer language
        <select
          value={language}
          disabled={state !== "idle"}
          onChange={(event) => setLanguage(event.target.value)}
        >
          <option value="mr-IN">मराठी</option>
          <option value="en-IN">English</option>
        </select>
      </label>
      {state === "recording" ? (
        <button type="button" onClick={stopRecording}>
          Finish question
        </button>
      ) : (
        <button
          type="button"
          onClick={() => void record()}
          disabled={state === "starting" || state === "waiting"}
        >
          Record a question
        </button>
      )}
      {state !== "idle" && (
        <button type="button" onClick={cancel}>
          Stop turn
        </button>
      )}
      <p role="status">
        {notice ||
          {
            starting: "Waiting for microphone permission…",
            recording: "Recording for up to 10 seconds…",
            waiting: "Preparing an answer…",
            playing: "Answer ready.",
            idle: "",
          }[state]}
      </p>
      {reply && (
        <section aria-label="Menu answer">
          {reply.transcript && (
            <p>
              <strong>Heard</strong> {reply.transcript}
            </p>
          )}
          <p>{reply.caption}</p>
          {reply.mode === "mock" && (
            <p>Simulated result. Use provider mode to hear real speech.</p>
          )}
          {audioUrl && (
            <audio
              ref={(element) => {
                if (active.current && element) active.current.audio = element;
              }}
              src={audioUrl}
              controls
              autoPlay
              onPlaying={() => {
                const turn = active.current;
                if (
                  turn?.audioUrl === audioUrl &&
                  turn.submittedAt !== undefined
                ) {
                  setPlaybackMs(
                    Math.round(performance.now() - turn.submittedAt),
                  );
                  turn.submittedAt = undefined;
                }
              }}
              onEnded={() => setState("idle")}
            />
          )}
          {playbackMs !== undefined && (
            <p>Client playback event after {playbackMs} ms (diagnostic).</p>
          )}
        </section>
      )}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const text = String(
            new FormData(event.currentTarget).get("question") ?? "",
          ).trim();
          if (text) void ask(beginTurn(), text, "text/plain;charset=UTF-8");
        }}
      >
        <label>
          Type a question
          <input name="question" required maxLength={1000} />
        </label>
        <button
          disabled={
            state === "recording" || state === "starting" || state === "waiting"
          }
        >
          Ask in text
        </button>
      </form>
    </section>
  );
}
