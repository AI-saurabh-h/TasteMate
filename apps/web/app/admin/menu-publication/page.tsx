import { catalogueRequest } from "../catalogue/request";
import type { MenuReview, OutletDraft } from "../catalogue/types";
import styles from "../catalogue/catalogue.module.css";
import { PublishButton, RestoreButton, Translations } from "./forms";
import {
  type LocaleDraft,
  type PublicationStatus,
  publicationRequest,
  publishedMenu,
} from "./request";

const languages = { en: "English", hi: "Hindi", mr: "Marathi" };
const rupees = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
});

export default async function MenuPublicationPage({
  searchParams,
}: {
  searchParams: Promise<{ locale?: string }>;
}) {
  const requested = (await searchParams).locale;
  const locale: LocaleDraft["locale"] =
    requested === "hi" || requested === "mr" ? requested : "en";
  const [statusResult, draftResult, reviewResult, live] = await Promise.all([
    publicationRequest(),
    catalogueRequest("GET"),
    catalogueRequest("GET", undefined, "/review"),
    publishedMenu(locale),
  ]);
  const status: PublicationStatus | null = statusResult?.ok
    ? await statusResult.json()
    : null;
  const draft: OutletDraft | null = draftResult?.ok
    ? await draftResult.json()
    : null;
  const review: MenuReview | null = reviewResult?.ok
    ? await reviewResult.json()
    : null;

  return (
    <main className={styles.page}>
      <a href="/admin">Restaurant admin</a>
      <h1>Menu publication</h1>
      <nav aria-label="Preview language">
        {Object.entries(languages).map(([code, label]) => (
          <span key={code}>
            <a
              aria-current={code === locale ? "page" : undefined}
              href={`?locale=${code}`}
            >
              {label}
            </a>{" "}
          </span>
        ))}
      </nav>
      <section>
        <h2>Live menu</h2>
        {live ? (
          <>
            <p>Version {live.version}</p>
            <ul>
              {live.dishes.map((dish) => (
                <li key={dish.id}>
                  {dish.name} · {rupees.format(dish.pricePaise / 100)}
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p>No published menu is available.</p>
        )}
      </section>
      {!status || !draft || !review ? (
        <p role="status">Publication data is temporarily unavailable.</p>
      ) : status.draftRevision !== draft.outletRevision ||
        review.outletRevision !== draft.outletRevision ? (
        <p role="status">
          The draft changed while loading. Reload the page before making
          changes.
        </p>
      ) : (
        <>
          {draft.outletRevision > 0 && draft.draft.dishes.length > 0 && (
            <Translations
              key={`${locale}-${draft.outletRevision}`}
              draft={draft}
              locale={locale}
              status={status}
            />
          )}
          <section>
            <h2>Review and publish</h2>
            <a href="/admin/dish-details">Review dish facts and declarations</a>
            {review.readyToPublish ? (
              <>
                <h3>Preview for {languages[locale]}</h3>
                <ul>
                  {review.preview.map((dish) => {
                    const name =
                      status.locales
                        .find(
                          (entry) => entry.approved && entry.locale === locale,
                        )
                        ?.names.find((entry) => entry.dishId === dish.id)
                        ?.name ?? dish.name;
                    return (
                      <li key={dish.id}>
                        {name} · {rupees.format(dish.pricePaise / 100)}
                      </li>
                    );
                  })}
                </ul>
                <PublishButton
                  key={`${review.outletRevision}-${status.currentVersion}`}
                  review={review}
                  status={status}
                />
              </>
            ) : (
              <p>Approve the current draft before publishing it.</p>
            )}
          </section>
          {status.history.length > 0 && (
            <section>
              <h2>Publication history</h2>
              <ul>
                {status.history.map((entry) => (
                  <li key={entry.version}>
                    Version {entry.version} · draft {entry.draftRevision}
                    {entry.restoredFrom !== null &&
                      ` · restored from version ${entry.restoredFrom}`}
                    {entry.version === status.currentVersion ? (
                      " · current"
                    ) : (
                      <RestoreButton
                        entry={entry}
                        currentVersion={status.currentVersion}
                      />
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </main>
  );
}
