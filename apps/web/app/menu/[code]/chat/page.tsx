import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { getGuestMenu, qrCodePattern, type MenuLocale } from "../../guest-data";
import { GuestHeader } from "../guest-header";
import styles from "../menu.module.css";
import { chatCopy } from "./copy";
import { defaultVariant } from "./variant";
import { ChatShell } from "./shell";
import { configuredGuestVoice } from "./voice-config";
import {
  chatRequest,
  type GuestSession,
  reviewCookie,
  sessionCookie,
} from "./request";

export default async function GuestChatPage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<{ locale?: string; voice?: string }>;
}) {
  const [{ code }, { locale: requested, voice }, jar] = await Promise.all([
    params,
    searchParams,
    cookies(),
  ]);
  if (!qrCodePattern.test(code)) notFound();
  const locale: MenuLocale =
    requested === "hi" || requested === "mr" ? requested : "en";
  const hasReceipt = jar.has(reviewCookie);
  const hasSession = jar.has(sessionCookie);
  const [menu, response] = await Promise.all([
    getGuestMenu(code, locale),
    hasSession && chatRequest(code),
  ]);
  if (menu.state === "missing" && !hasReceipt && !hasSession) notFound();
  const current: GuestSession | null =
    response && response.ok ? await response.json() : null;
  const sessionLocale =
    requested === "mr" || requested === "hi" || requested === "en"
      ? locale
      : (current?.locale ?? locale);
  const labels = chatCopy[sessionLocale];
  const canChat =
    menu.state === "live" &&
    !!menu.data.menu &&
    menu.data.serviceMode !== "browse_only";
  const voiceAccess =
    canChat && menu.data.serviceMode !== "text_only"
      ? configuredGuestVoice()
      : undefined;
  return (
    <main lang={sessionLocale} className={styles.shell} data-dock={canChat}>
      <GuestHeader
        code={code}
        locale={sessionLocale}
        active="chat"
        interactive={canChat}
      />
      <div
        id="guest-content"
        tabIndex={-1}
        className={`${styles.inner} ${styles.content} ${styles.taskContent}`}
      >
        <header className={styles.hero}>
          {!canChat && (
            <a href={`/menu/${code}?locale=${locale}`}>{labels.back}</a>
          )}
          <h1>{labels.title}</h1>
        </header>
        <ChatShell
          demo={
            menu.state === "live" &&
            !!menu.data.menu?.dishes.some(
              (dish) => dish.profile.recommendation?.demo,
            )
          }
          variant={
            voice === "live" || voice === "flash" || voice === "classic"
              ? voice
              : defaultVariant
          }
          googleReady={
            process.env.GOOGLE_VOICE_TRIAL === "true" &&
            !!process.env.GEMINI_API_KEY?.trim()
          }
          waveReady={!!process.env.GOOGLE_TTS_API_KEY?.trim()}
          voiceEnabled={
            canChat &&
            menu.data.serviceMode !== "text_only" &&
            process.env.VOICE_ENABLED === "true" &&
            process.env.NODE_ENV === "development"
          }
          code={code}
          locale={sessionLocale}
          current={current}
          hasReceipt={hasReceipt}
          hasSession={hasSession}
          canChat={canChat}
          voiceAccess={voiceAccess}
        />
      </div>
    </main>
  );
}
