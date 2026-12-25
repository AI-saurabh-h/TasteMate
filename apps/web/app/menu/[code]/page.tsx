import Link from "next/link";
import Image from "next/image";
import { notFound } from "next/navigation";
import {
  type GuestDish,
  getGuestMenu,
  type MenuLocale,
  type PublishedAsset,
} from "../guest-data";
import { copy, sensoryLabels, tasteLabels } from "./guest-copy";
import { configuredGuestVoice } from "./chat/voice-config";
import { LiveStock, StockLabel } from "./stock";
import { DishFinder } from "./dish-finder";
import { GuestHeader } from "./guest-header";
import { GuestVideo } from "./guest-video";
import styles from "./menu.module.css";

const rupees = new Intl.NumberFormat("en-IN-u-nu-latn", {
  style: "currency",
  currency: "INR",
  minimumFractionDigits: 2,
  trailingZeroDisplay: "stripIfInteger",
  maximumFractionDigits: 2,
});

function DishCard({
  dish,
  assets,
  code,
  locale,
}: {
  dish: GuestDish;
  assets: PublishedAsset[];
  code: string;
  locale: MenuLocale;
}) {
  const labels = copy[locale];
  const language = { en: 0, hi: 1, mr: 2 }[locale];
  const profile = dish.profile;
  const demo = profile.recommendation?.demo;
  const photo = assets.find(({ kind }) => kind === "photo");
  const clip = assets.find(({ kind }) => kind === "video");
  const facts = (
    Object.keys(sensoryLabels) as (keyof typeof sensoryLabels)[]
  ).flatMap((key) =>
    profile[key]
      ? [{ label: sensoryLabels[key][language], value: profile[key] }]
      : [],
  );
  const scores = (
    Object.keys(tasteLabels) as (keyof typeof tasteLabels)[]
  ).flatMap((key) =>
    typeof profile[key] === "number"
      ? [{ label: tasteLabels[key][language], score: profile[key] }]
      : [],
  );

  return (
    <article className={styles.dish}>
      {demo && !photo && (
        <div
          className={styles.demoPicture}
          role="img"
          aria-label={dish.name + " · illustrative image"}
          style={{
            backgroundPosition:
              (((demo.imageIndex - 1) % 4) * 100) / 3 +
              "% " +
              Math.floor((demo.imageIndex - 1) / 4) * 25 +
              "%",
          }}
        >
          <small>AI illustration</small>
        </div>
      )}
      {photo && (
        <Image
          className={styles.photo}
          src={`/menu/${code}/media/${photo.id}/display`}
          alt={photo.altText}
          width={540}
          height={340}
          unoptimized
        />
      )}
      <div className={styles.dishBody}>
        <header className={styles.dishHeader}>
          <h3>{dish.name}</h3>
          <p className={styles.price}>{rupees.format(dish.pricePaise / 100)}</p>
        </header>
        <StockLabel dishId={dish.id} />
        {demo && (
          <>
            <p>{demo.special}</p>
            <small>
              Demo estimates · {demo.minutes} min · {demo.ratingTenths / 10}/5
              simulated rating
            </small>
          </>
        )}
        {profile.menuMark && (
          <p className={styles.diet} data-kind={profile.menuMark}>
            <span aria-hidden="true" />
            {profile.menuMark === "veg" ? labels.veg : labels.nonVeg}
            {profile.containsEgg && ` · ${labels.egg}`}
          </p>
        )}
        {profile.calories !== undefined && (
          <p className={styles.statement}>
            {profile.calories} {labels.calories}
          </p>
        )}
        {profile.servingSize && profile.servingUnit && (
          <p className={styles.statement}>
            {labels.serving} · {profile.servingSize} {profile.servingUnit}
          </p>
        )}
        {profile.allergens && (
          <p className={styles.allergens}>
            <strong>{labels.allergens}</strong> {profile.allergens}
          </p>
        )}
        {(facts.length > 0 || scores.length > 0 || clip) && (
          <details className={styles.details}>
            <summary>{labels.details}</summary>
            {facts.length > 0 && (
              <dl aria-label={labels.publicFacts} className={styles.facts}>
                {facts.map(({ label, value }) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
            )}
            {scores.length > 0 && (
              <dl aria-label={labels.taste} className={styles.facts}>
                {scores.map(({ label, score }) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{score}/10</dd>
                  </div>
                ))}
              </dl>
            )}
            {demo && (
              <div>
                <p>Finish · {demo.finish}</p>
                <p>{demo.holding}</p>
                <p>
                  Richness {demo.richness}/10 · Oiliness {demo.oiliness}/10 ·
                  Moisture {demo.moisture}/10 · Crunch {demo.crunch}/10
                </p>
                <p>
                  Demo nutrition · {demo.proteinGrams} g protein ·{" "}
                  {demo.carbGrams} g carbs · {demo.fatGrams} g fat
                </p>
                <p>
                  Ask the kitchen about {demo.adjustment}. {demo.dietary}
                </p>
              </div>
            )}
            {clip && (
              <GuestVideo
                source={`/menu/${code}/media/${clip.id}/display`}
                poster={`/menu/${code}/media/${clip.id}/poster`}
                alt={clip.altText}
                label={labels.play}
              />
            )}
          </details>
        )}
      </div>
    </article>
  );
}

export default async function GuestMenuPage({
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
  const locale: MenuLocale =
    requested === "hi" || requested === "mr" ? requested : "en";
  const labels = copy[locale];
  const result = await getGuestMenu(code, locale);
  if (result.state === "missing") notFound();
  const data = "data" in result ? result.data : null;
  const menu = data?.menu;
  const interactive =
    result.state === "live" &&
    !!menu &&
    result.data.serviceMode !== "browse_only";
  const showVoice =
    interactive && data?.serviceMode !== "text_only" && configuredGuestVoice();

  return (
    <main lang={locale} className={styles.shell} data-dock={interactive}>
      <GuestHeader
        code={code}
        locale={locale}
        active="menu"
        interactive={interactive}
      />
      <div
        id="guest-content"
        tabIndex={-1}
        className={`${styles.inner} ${styles.content}`}
      >
        <div className={menu ? styles.menuHero : styles.hero}>
          <h1>{data?.restaurantName ?? labels.menu}</h1>
          {showVoice && (
            <Link
              className={styles.voiceLink}
              href={`/menu/${code}/chat?locale=${locale}`}
            >
              {labels.voice}
            </Link>
          )}
        </div>
        {data?.serviceMode === "browse_only" && (
          <p role="status" className={styles.notice}>
            {locale === "mr"
              ? "मेनू पाहता येईल. ऑर्डरसाठी कर्मचाऱ्यांना विचारा."
              : locale === "hi"
                ? "मेनू देख सकते हैं। ऑर्डर के लिए कर्मचारियों से पूछें।"
                : "You can browse the menu. Ask restaurant staff to order."}
          </p>
        )}
        {result.state === "stale" && (
          <p role="status" className={styles.notice}>
            {labels.showingSaved}
          </p>
        )}
        {result.state === "unavailable" ? (
          <p role="status" className={styles.notice}>
            {labels.unavailable}{" "}
            <a href={`?locale=${locale}`}>{labels.retry}</a>
          </p>
        ) : menu ? (
          <section
            aria-labelledby="menu-dishes"
            data-menu-version={menu.version}
          >
            <div className={styles.sectionHeading}>
              <h2 id="menu-dishes">{labels.dishes}</h2>
              {result.state === "live" && locale !== "en" && (
                <Link href={`/help/${locale}`}>{labels.help}</Link>
              )}
            </div>
            <LiveStock
              key={menu.version}
              code={code}
              version={menu.version}
              initial={result.state === "live" ? menu.availability : undefined}
              labels={labels.stock}
            >
              <DishFinder
                labels={labels}
                dishes={menu.dishes.map((dish) => ({
                  id: dish.id,
                  name: dish.name,
                  vegetarian: dish.profile.menuMark === "veg",
                  card: (
                    <DishCard
                      key={dish.id}
                      dish={dish}
                      code={code}
                      locale={locale}
                      assets={
                        result.state === "live"
                          ? menu.media.filter(
                              ({ dishId }) => dishId === dish.id,
                            )
                          : []
                      }
                    />
                  ),
                }))}
              />
            </LiveStock>
          </section>
        ) : (
          <p role="status" className={styles.notice}>
            {labels.unpublished}
          </p>
        )}
      </div>
    </main>
  );
}
