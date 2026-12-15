import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { getGuestMenu, qrCodePattern, type MenuLocale } from "../../guest-data";
import styles from "../menu.module.css";
import { shortlistCopy } from "../shortlist/copy";
import { chatCopy } from "./copy";
import { ChatShell } from "./shell";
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
  searchParams: Promise<{ locale?: string }>;
}) {
  const [{ code }, { locale: requested }, jar] = await Promise.all([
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
  const sessionLocale = current?.locale ?? locale;
  const labels = chatCopy[sessionLocale];
  const canChat = menu.state === "live" && !!menu.data.menu;
  return (
    <main lang={sessionLocale} className={styles.shell}>
      <header className={styles.hero}>
        <div className={styles.inner}>
          <a
            href={`/menu/${code}?locale=${locale}`}
            style={{ color: "inherit" }}
          >
            {labels.back}
          </a>
          {" · "}
          <a
            href={`/menu/${code}/shortlist?locale=${sessionLocale}`}
            style={{ color: "inherit" }}
          >
            {shortlistCopy[sessionLocale].title}
          </a>
          <h1>{labels.title}</h1>
        </div>
      </header>
      <div className={`${styles.inner} ${styles.content}`}>
        <ChatShell
          code={code}
          locale={sessionLocale}
          current={current}
          hasReceipt={hasReceipt}
          hasSession={hasSession}
          canChat={canChat}
        />
      </div>
    </main>
  );
}
