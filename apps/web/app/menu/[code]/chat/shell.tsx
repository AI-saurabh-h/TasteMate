"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import type { MenuLocale } from "../../guest-data";
import { formatRupees } from "../../guest-money";
import { saveRecommendedDish } from "../shortlist/actions";
import { shortlistCopy } from "../shortlist/copy";
import { endChat, eraseReview, sendQuestion, startChat } from "./actions";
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
  voiceAccess,
}: {
  code: string;
  locale: MenuLocale;
  current: GuestSession | null;
  hasReceipt: boolean;
  hasSession: boolean;
  canChat: boolean;
  voiceAccess?: GuestVoiceAccess;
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
  const sequence = useRef(0);
  const voice = useRef<VoiceHandle>(null);
  const input = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!session) return;
    const timer = setTimeout(
      () => {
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

  return (
    <section className={styles.shell}>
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
                          disabled={pending}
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
          {voiceAccess && (
            <VoiceAccess
              code={code}
              access={voiceAccess}
              locale={locale}
              handle={voice}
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
              void run(
                () => sendQuestion(code, text),
                ({ reply, cards }, id) => {
                  if (!reply) return;
                  setMessages((rows) =>
                    [...rows, { id, question: text, reply, cards }].slice(-30),
                  );
                  setQuestion("");
                },
              );
            }}
          >
            <label>
              {labels.question}
              <textarea
                ref={input}
                value={question}
                onChange={(event) => setQuestion(event.target.value)}
                maxLength={500}
                required
                rows={2}
              />
            </label>
            <button disabled={pending}>{labels.send}</button>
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
            onClick={() =>
              void run(
                async () => {
                  await voice.current?.close();
                  return endChat(code);
                },
                () => {
                  clearSession();
                  setStatus(labels.closed);
                },
              )
            }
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
