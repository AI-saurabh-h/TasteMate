import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { getGuestMenu, qrCodePattern, type MenuLocale } from "../../guest-data";
import { sessionCookie } from "../chat/request";
import menuStyles from "../menu.module.css";
import { loadShortlist } from "./actions";
import { shortlistCopy } from "./copy";
import { ShortlistPanel } from "./panel";

export default async function ShortlistPage({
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
    requested === "mr" || requested === "hi" ? requested : "en";
  const [menu, current] = await Promise.all([
    getGuestMenu(code, locale),
    jar.has(sessionCookie) ? loadShortlist(code) : null,
  ]);
  if (menu.state === "missing") notFound();
  const language = current?.list?.locale ?? locale;
  const labels = shortlistCopy[language];
  return (
    <main lang={language} className={menuStyles.shell}>
      <header className={menuStyles.hero}>
        <div className={menuStyles.inner}>
          <a
            href={`/menu/${code}?locale=${language}`}
            style={{ color: "inherit" }}
          >
            {labels.back}
          </a>
          <h1>{labels.title}</h1>
        </div>
      </header>
      <div className={`${menuStyles.inner} ${menuStyles.content}`}>
        <ShortlistPanel
          code={code}
          locale={language}
          current={current?.list ?? null}
          unavailable={
            (current?.status ?? 0) >= 500 ||
            menu.state !== "live" ||
            !menu.data.menu
          }
        />
      </div>
    </main>
  );
}
