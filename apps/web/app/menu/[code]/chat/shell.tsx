"use client";

import { useEffect, useRef, useState } from "react";
import type { MenuLocale } from "../../guest-data";
import { formatRupees } from "../../guest-money";
import { saveRecommendedDish } from "../shortlist/actions";
import { shortlistCopy } from "../shortlist/copy";
import { recordingEngine } from "./recorder";
import {
  transcribeSpeech,
  endChat,
  eraseReview,
  sendQuestion,
  startChat,
} from "./actions";
import { browserEngine, conversation } from "./conversation";
import { chatCopy } from "./copy";
import type { GuestChatReply, GuestSession } from "./request";
import styles from "./chat.module.css";

interface Message {
  id: number;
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
}: {
  code: string;
  locale: MenuLocale;
  current: GuestSession | null;
  hasReceipt: boolean;
  hasSession: boolean;
  canChat: boolean;
  demo: boolean;
  voiceEnabled: boolean;
}) {
  const labels = chatCopy[locale];
  const shortlistLabels = shortlistCopy[locale];
  const [session, setSession] = useState(current);
  const [receipt, setReceipt] = useState(hasReceipt);
  const [sessionCookie, setSessionCookie] = useState(hasSession);
  const [messages, setMessages] = useState<Message[]>([]);
  const [question, setQuestion] = useState("");
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState("");
  const voice = useRef<ReturnType<typeof conversation> | null>(null);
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

  async function ask(text: string, spoken = false) {
    let answer: { reply: string; audio?: string } | undefined;
    await run(
      () => sendQuestion(code, text, spoken, locale),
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
      (text) => ask(text, true),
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
            "कीमतें, रेटिंग, समय और पोषण के आँकड़े उदाहरण हैं। खानपान से जुड़ी ज़रूरतें स्टाफ़ से जाँचें। सवाल OpenAI को भेजे जा सकते हैं। आवाज़ एआई से बनी है।"
          ) : locale === "mr" ? (
            "किंमती, रेटिंग, वेळ आणि पोषणमूल्ये नमुन्यासाठी आहेत. आहाराबद्दल कर्मचाऱ्यांशी बोला. प्रश्न OpenAI कडे पाठवले जाऊ शकतात. आवाज एआयने तयार केला आहे."
          ) : (
            <>
              Prices, ratings, wait times and nutrition are sample values. Check
              dietary needs with staff. Questions may be processed by OpenAI.
              The voice is AI-generated.
            </>
          )}
        </p>
      )}
      <p>{labels.notice}</p>
      {!canChat ? (
        <p>{labels.error}</p>
      ) : session ? (
        <>
          <ol className={styles.transcript} aria-live="polite">
            {messages.map((entry) => (
              <li key={entry.id}>
                <p>
                  <strong>{labels.guest}</strong> {entry.question}
                </p>
                <p>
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
                          disabled={pending || !!voiceStatus}
                          onClick={() =>
                            void run(
                              () =>
                                saveRecommendedDish(
                                  code,
                                  card.dishId,
                                  card.quantity,
                                ),
                              () => setStatus(shortlistLabels.saved),
                            )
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
                disabled={!voiceStatus && (pending || !!question)}
                onClick={toggleVoice}
              >
                {locale === "hi"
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
              <p>
                {locale === "hi"
                  ? "हर जवाब के बाद मैं फिर सुनूँगी। आवाज़ को शब्दों में बदलने के लिए ऑडियो OpenAI या ब्राउज़र की सेवा को भेजा जा सकता है।"
                  : locale === "mr"
                    ? "प्रत्येक उत्तरानंतर मी पुन्हा ऐकेन. आवाजाचे शब्दांत रूपांतर करण्यासाठी ऑडिओ OpenAI किंवा ब्राउझरच्या सेवेकडे पाठवला जाऊ शकतो."
                    : voiceStatus
                      ? "I’ll listen again after each answer. Tap Stop voice to finish."
                      : "Try “What does Palak Paneer look like?” then “Is it spicy?” Your browser may send audio to its speech service. Listening resumes after each reply."}
              </p>
            </aside>
          )}
          <form
            onSubmit={(event) => {
              event.preventDefault();
              const text = question.trim();
              if (!text || pending) return;
              void ask(text);
            }}
          >
            <label>
              {labels.question}
              <textarea
                disabled={!!voiceStatus}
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
                () => endChat(code),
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
        {status || (pending && session ? labels.checking : "")}
      </p>
    </section>
  );
}
