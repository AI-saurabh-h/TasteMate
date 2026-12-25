"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import type { MenuLocale } from "../../guest-data";
import { formatRupees } from "../../guest-money";
import { saveRecommendedDish } from "../shortlist/actions";
import { shortlistCopy } from "../shortlist/copy";
import { googleVoice } from "./google-voice";
import { engines, type EngineName } from "./variant";
import { recordingEngine } from "./recorder";
import {
  transcribeSpeech,
  endChat,
  eraseReview,
  sendQuestion,
  streamQuestion,
  startChat,
} from "./actions";
import { browserEngine, conversation } from "./conversation";
import { chatCopy } from "./copy";
import type { GuestChatReply, GuestSession } from "./request";
import styles from "./chat.module.css";
import type { VoiceHandle } from "./voice-access";
import type { GuestVoiceAccess } from "./voice-config";

const VoiceAccess = dynamic(
  () => import("./voice-access").then((module) => module.VoiceAccess),
  { ssr: false },
);

interface Message {
  id: number | string;
  question: string;
  reply: string;
  cards?: GuestChatReply["cards"];
}

export function ChatShell({
  code,
  locale,
  current,
  hasReceipt,
  hasSession,
  canChat,
  demo,
  voiceEnabled,
  variant,
  googleReady,
  waveReady,
  voiceAccess,
}: {
  code: string;
  locale: MenuLocale;
  current: GuestSession | null;
  hasReceipt: boolean;
  hasSession: boolean;
  canChat: boolean;
  demo: boolean;
  voiceEnabled: boolean;
  variant: EngineName;
  googleReady: boolean;
  waveReady: boolean;
  voiceAccess?: GuestVoiceAccess;
}) {
  const [engine, setEngine] = useState<EngineName>(demo ? variant : "classic");
  const [timings, setTimings] = useState<Partial<Record<EngineName, number>>>(
    {},
  );
  const available =
    engine === "classic" || (googleReady && (engine === "live" || waveReady));
  const labels = chatCopy[locale];
  const shortlistLabels = shortlistCopy[locale];
  const [session, setSession] = useState(current);
  const [receipt, setReceipt] = useState(hasReceipt);
  const [sessionCookie, setSessionCookie] = useState(hasSession);
  const [messages, setMessages] = useState<Message[]>([]);
  const [question, setQuestion] = useState("");
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState("");
  const saving = useRef(false);
  const [savingCard, setSavingCard] = useState(false);
  async function saveCard(dishId: string, quantity: number) {
    if (saving.current) return;
    saving.current = true;
    setSavingCard(true);
    try {
      const result = await saveRecommendedDish(code, dishId, quantity);
      setStatus(result.status < 300 ? shortlistLabels.saved : labels.error);
    } catch {
      setStatus(labels.error);
    } finally {
      saving.current = false;
      setSavingCard(false);
    }
  }
  const voice = useRef<
    | (ReturnType<typeof conversation> &
        Partial<Pick<ReturnType<typeof googleVoice>, "switchMic">>)
    | null
  >(null);
  const meter = useRef<HTMLMeterElement>(null);
  const [inputs, setInputs] = useState<MediaDeviceInfo[]>([]);
  const [device, setDevice] = useState("");
  async function identifyMic(deviceId: string) {
    setDevice(deviceId);
    const current = voice.current;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      if (current && current === voice.current)
        setInputs(devices.filter((d) => d.kind === "audioinput" && d.deviceId));
    } catch {
      // Some browsers permit recording but restrict the device list.
      setInputs([]);
    }
  }
  const [voiceStatus, setVoiceStatus] = useState("");
  useEffect(
    () => () => {
      voice.current?.stop();
    },
    [],
  );
  const voicePanel = useRef<HTMLElement>(null);
  useEffect(() => {
    voicePanel.current?.scrollIntoView({ block: "nearest" });
  }, [messages]);
  useEffect(() => {
    const pause = () => {
      if (document.hidden) voice.current?.stop();
    };
    document.addEventListener("visibilitychange", pause);
    return () => document.removeEventListener("visibilitychange", pause);
  }, []);
  const sequence = useRef(0);
  const admittedVoice = useRef<VoiceHandle>(null);
  const input = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!session) return;
    const timer = setTimeout(
      () => {
        voice.current?.stop();
        sequence.current++;
        setSession(null);
        setSessionCookie(false);
        setMessages([]);
        setQuestion("");
        setPending(false);
        setStatus(labels.expired);
      },
      Math.max(0, Date.parse(session.expiresAt) - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [session, labels.expired]);

  function clearSession() {
    voice.current?.stop();
    setSession(null);
    setSessionCookie(false);
    setMessages([]);
    setQuestion("");
  }

  async function run<T extends { status: number }>(
    perform: () => Promise<T>,
    apply: (result: T, id: number) => void,
  ) {
    const id = ++sequence.current;
    setPending(true);
    setStatus("");
    try {
      const result = await perform();
      if (id !== sequence.current) return;
      if (result.status < 300) {
        apply(result, id);
      } else {
        if (result.status === 404 && session) {
          voice.current?.stop();
          setSession(null);
          setMessages([]);
          setQuestion("");
        }
        setStatus(
          result.status === 429
            ? labels.limit
            : result.status === 404
              ? labels.expired
              : labels.error,
        );
      }
    } catch {
      if (id === sequence.current) setStatus(labels.error);
    } finally {
      if (id === sequence.current) setPending(false);
    }
  }

  async function askTyped(text: string) {
    await run(
      async () => {
        const id = sequence.current;
        const stream = await streamQuestion(code, text, locale);
        const reader = stream.getReader();
        let reply = "";
        while (true) {
          const { value, done } = await reader.read();
          if (done) break;
          if (sequence.current !== id) {
            await reader.cancel();
            break;
          }
          if (value.status >= 300) {
            setMessages((rows) => rows.filter((row) => row.id !== id));
            return { status: value.status };
          }
          if (value.sentence)
            reply = reply ? reply + " " + value.sentence : value.sentence;
          const row = {
            id,
            question: text,
            reply: reply || labels.checking,
            cards: value.cards,
          };
          setMessages((rows) =>
            [...rows.filter((item) => item.id !== id), row].slice(-30),
          );
        }
        return { status: reply ? 200 : 503 };
      },
      () => setQuestion(""),
    );
  }
  async function askSpoken(text: string) {
    let answer: { reply: string; audio?: string } | undefined;
    await run(
      () => sendQuestion(code, text, true, locale),
      ({ reply, cards, audio }, id) => {
        if (!reply) return;
        answer = { reply, audio };
        setMessages((rows) =>
          [...rows, { id, question: text, reply, cards }].slice(-30),
        );
        setQuestion("");
      },
    );
    return answer;
  }
  function toggleVoice() {
    if (voice.current) {
      voice.current.stop();
      return;
    }
    if (engine !== "classic") {
      setStatus("");
      try {
        voice.current = googleVoice(
          code,
          engine === "live",
          setVoiceStatus,
          (message) => {
            voice.current = null;
            setInputs([]);
            setVoiceStatus("");
            setStatus(message);
          },
          ({ text, reply, cards }) => {
            if (!text || !reply) return;
            const id = ++sequence.current;
            setMessages((rows) =>
              [...rows, { id, question: text, reply, cards }].slice(-30),
            );
          },
          (ms) => setTimings((old) => ({ ...old, [engine]: ms })),
          (level) => {
            if (meter.current) meter.current.value = level;
          },
          identifyMic,
        );
        voice.current.listen();
      } catch {
        setStatus("Voice requires a supported browser and microphone access.");
      }
      return;
    }
    const Engine =
      locale !== "en"
        ? (recordingEngine(
            locale === "hi",
            (data) => transcribeSpeech(code, data, locale),
            setVoiceStatus,
          ) ?? browserEngine())
        : browserEngine();
    if (!Engine || !window.isSecureContext || !window.speechSynthesis) {
      setStatus(
        "Voice needs HTTPS or localhost and a supported browser. You can still type below.",
      );
      return;
    }
    setStatus("");
    voice.current = conversation(
      Engine,
      askSpoken,
      setVoiceStatus,
      (message) => {
        voice.current = null;
        setVoiceStatus("");
        if (message) setStatus(message);
      },
      locale + "-IN",
    );
    voice.current.listen();
  }

  return (
    <section className={styles.shell}>
      {demo && (
        <p>
          <strong>Tulsi · Demo menu</strong>
          <br />
          {locale === "hi" ? (
            "कीमतें, रेटिंग, समय और पोषण के आँकड़े उदाहरण हैं। खानपान से जुड़ी ज़रूरतें स्टाफ़ से जाँचें। सवाल Google या OpenAI को भेजे जा सकते हैं। आवाज़ एआई से बनी है।"
          ) : locale === "mr" ? (
            "किंमती, रेटिंग, वेळ आणि पोषणमूल्ये नमुन्यासाठी आहेत. आहाराबद्दल कर्मचाऱ्यांशी बोला. प्रश्न Google किंवा OpenAI कडे पाठवले जाऊ शकतात. आवाज एआयने तयार केला आहे."
          ) : (
            <>
              Prices, ratings, wait times and nutrition are sample values. Check
              dietary needs with staff. Questions may be processed by Google or
              OpenAI. The voice is AI-generated.
            </>
          )}
        </p>
      )}
      {demo && voiceEnabled && (
        <div className={styles.trial}>
          <label>
            Voice comparison
            <select
              aria-label="Voice engine"
              value={engine}
              disabled={!!voiceStatus || pending}
              onChange={(event) => {
                setEngine(event.target.value as EngineName);
                const url = new URL(window.location.href);
                url.searchParams.set("voice", event.target.value);
                window.history.replaceState(null, "", url);
                setStatus("");
              }}
            >
              {(Object.keys(engines) as EngineName[]).map((key) => (
                <option key={key} value={key}>
                  {engines[key]}
                </option>
              ))}
            </select>
          </label>
          {engine !== "classic" && (
            <p>
              Speak English, हिंदी or मराठी. Language follows each question.
              Google processes audio and questions in this demo. Use sample
              questions only.
            </p>
          )}
          {(timings.live || timings.flash) && (
            <p>
              Last pause before playback (approx.)
              <br />
              Live {timings.live ?? "—"} ms · Flash-Lite {timings.flash ?? "—"}{" "}
              ms
            </p>
          )}
          {!available && (
            <p role="alert">
              {!googleReady
                ? "Gemini voice is not configured."
                : "WaveNet is not configured."}{" "}
              Choose Original waiter or type below.
            </p>
          )}
        </div>
      )}
      <p>{labels.notice}</p>
      {!canChat ? (
        <p>{labels.error}</p>
      ) : session ? (
        <>
          <ol className={styles.transcript} aria-live="polite">
            {messages.map((entry) => (
              <li className={styles.exchange} key={entry.id}>
                <p className={styles.guestMessage}>
                  <strong>{labels.guest}</strong> {entry.question}
                </p>
                <p className={styles.reply}>
                  <strong>TasteMate</strong> {entry.reply}
                </p>
                {entry.cards?.length ? (
                  <ul className={styles.cards}>
                    {entry.cards.map((card, index) => (
                      <li key={`${card.dishId}-${index}`}>
                        <strong>{card.name}</strong>
                        <p>
                          {card.quantity === 1 ? (
                            formatRupees(card.unitPricePaise)
                          ) : (
                            <>
                              {card.quantity} ×{" "}
                              {formatRupees(card.unitPricePaise)} ={" "}
                              {formatRupees(card.subtotalPaise)}
                            </>
                          )}
                        </p>
                        {card.portion && <p>{card.portion}</p>}
                        {card.approvedDetail && <p>{card.approvedDetail}</p>}
                        <button
                          type="button"
                          disabled={savingCard}
                          onClick={() =>
                            void saveCard(card.dishId, card.quantity)
                          }
                        >
                          {shortlistLabels.save}
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </li>
            ))}
          </ol>
          {voiceEnabled && (
            <aside ref={voicePanel} className={styles.voice}>
              <button
                type="button"
                disabled={
                  !available || (!voiceStatus && (pending || !!question))
                }
                onClick={toggleVoice}
              >
                {engine !== "classic"
                  ? voiceStatus
                    ? "Stop voice"
                    : "Talk to TasteMate"
                  : locale === "hi"
                    ? voiceStatus
                      ? "रोकें"
                      : "हिंदी में बोलें"
                    : locale === "mr"
                      ? voiceStatus
                        ? "थांबवा"
                        : "मराठीत बोला"
                      : voiceStatus
                        ? "Stop voice"
                        : "Talk to TasteMate"}
              </button>
              <strong role="status">{voiceStatus}</strong>
              {engine !== "classic" && voiceStatus && (
                <div className={styles.mic}>
                  <label>
                    Microphone
                    {inputs.length > 1 ? (
                      <select
                        value={device}
                        onChange={(event) =>
                          void voice.current?.switchMic?.(event.target.value)
                        }
                      >
                        {inputs.map((input, index) => (
                          <option key={input.deviceId} value={input.deviceId}>
                            {input.label || "Microphone " + (index + 1)}
                          </option>
                        ))}
                      </select>
                    ) : (
                      inputs[0]?.label && " · " + inputs[0].label
                    )}
                  </label>
                  <meter
                    ref={meter}
                    aria-label="Microphone level"
                    min={0}
                    max={1}
                  />
                </div>
              )}
              <p>
                {engine !== "classic"
                  ? voiceStatus
                    ? "The bar moves when your microphone picks up sound."
                    : "Tap once, then speak naturally."
                  : locale === "hi"
                    ? "हर जवाब के बाद मैं फिर सुनूँगी। आवाज़ को शब्दों में बदलने के लिए ऑडियो OpenAI या ब्राउज़र की सेवा को भेजा जा सकता है।"
                    : locale === "mr"
                      ? "प्रत्येक उत्तरानंतर मी पुन्हा ऐकेन. आवाजाचे शब्दांत रूपांतर करण्यासाठी ऑडिओ OpenAI किंवा ब्राउझरच्या सेवेकडे पाठवला जाऊ शकतो."
                      : voiceStatus
                        ? "I’ll listen again after each answer. Tap Stop voice to finish."
                        : "Try “What does Palak Paneer look like?” then “Is it spicy?” Your browser may send audio to its speech service. Listening resumes after each reply."}
              </p>
            </aside>
          )}
          {voiceAccess && !voiceEnabled && (
            <VoiceAccess
              code={code}
              access={voiceAccess}
              locale={locale}
              handle={admittedVoice}
              disabled={pending}
              onType={() => input.current?.focus()}
              onReply={({ turnId, transcript, reply, cards }) => {
                setMessages((rows) =>
                  [
                    ...rows,
                    { id: turnId, question: transcript, reply, cards },
                  ].slice(-30),
                );
              }}
            />
          )}
          {messages.length === 0 && (
            <div className={styles.suggestions}>
              {labels.suggestions.map((example) => (
                <button
                  key={example}
                  type="button"
                  disabled={pending}
                  onClick={() => {
                    setQuestion(example);
                    input.current?.focus();
                  }}
                >
                  {example}
                </button>
              ))}
            </div>
          )}
          <form
            className={styles.composer}
            onSubmit={(event) => {
              event.preventDefault();
              const text = question.trim();
              if (!text || pending) return;
              void askTyped(text);
            }}
          >
            <label>
              {labels.question}
              <textarea
                disabled={!!voiceStatus}
                ref={input}
                value={question}
                onChange={(event) => setQuestion(event.target.value)}
                maxLength={500}
                required
                rows={2}
              />
            </label>
            <button disabled={pending || !!voiceStatus}>{labels.send}</button>
          </form>
        </>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const consent =
              new FormData(event.currentTarget).get("consent") === "on";
            void run(
              () => startChat(code, locale, consent),
              (result) => {
                if (!result.session) return;
                setSession(result.session);
                setSessionCookie(true);
                setReceipt(Boolean(result.hasReview));
              },
            );
          }}
        >
          <label className={styles.optIn}>
            <input
              type="checkbox"
              name="consent"
              disabled={receipt || pending}
            />
            {labels.optIn}
          </label>
          <button disabled={pending}>{labels.start}</button>
        </form>
      )}
      <div className={styles.controls}>
        {sessionCookie && (
          <button
            type="button"
            onClick={() => {
              voice.current?.stop();
              void run(
                async () => {
                  await admittedVoice.current?.close();
                  return endChat(code);
                },
                () => {
                  clearSession();
                  setStatus(labels.closed);
                },
              );
            }}
          >
            {labels.close}
          </button>
        )}
        {receipt && (
          <button
            type="button"
            disabled={pending}
            onClick={() =>
              void run(
                () => eraseReview(code),
                () => {
                  setReceipt(false);
                  setStatus(labels.erased);
                },
              )
            }
          >
            {labels.erase}
          </button>
        )}
      </div>
      <p role="status">
        {status || (pending && session && voiceStatus ? labels.checking : "")}
      </p>
    </section>
  );
}
