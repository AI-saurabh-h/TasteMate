import { notFound } from "next/navigation";
import { qrCodePattern, type MenuLocale } from "../../../guest-data";
import menuStyles from "../../menu.module.css";
import { refreshWaiter } from "../actions";
import { shortlistCopy } from "../copy";
import { WaiterView } from "./view";

export default async function WaiterPage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<{ locale?: string }>;
}) {
  const [{ code }, { locale: requested }] = await Promise.all([
    params,
    searchParams,
  ]);
  if (!qrCodePattern.test(code)) notFound();
  const guestLocale: MenuLocale =
    requested === "hi" || requested === "mr" ? requested : "en";
  const current = await refreshWaiter(code);
  const locale = current.list?.locale ?? guestLocale;
  const labels = shortlistCopy[locale];
  return (
    <main lang={locale} className={menuStyles.shell}>
      <header className={menuStyles.hero}>
        <div className={menuStyles.inner}>
          <a
            href={`/menu/${code}/shortlist?locale=${guestLocale}`}
            style={{ color: "inherit" }}
          >
            {labels.backToList}
          </a>
          <h1>{labels.waiterTitle}</h1>
        </div>
      </header>
      <div className={`${menuStyles.inner} ${menuStyles.content}`}>
        {current.list ? (
          <WaiterView code={code} initial={current.list} />
        ) : (
          <p role="status">
            {current.status === 404 ? labels.expired : labels.error}
          </p>
        )}
      </div>
    </main>
  );
}
