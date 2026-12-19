import Link from "next/link";
import type { MenuLocale } from "../guest-data";
import { chatCopy } from "./chat/copy";
import { copy, languageNames } from "./guest-copy";
import { shortlistCopy } from "./shortlist/copy";
import styles from "./menu.module.css";

type GuestPage = "menu" | "chat" | "shortlist";

export function GuestHeader({
  code,
  locale,
  active,
  interactive,
}: {
  code: string;
  locale: MenuLocale;
  active: GuestPage;
  interactive: boolean;
}) {
  const labels = copy[locale];
  const base = `/menu/${code}`;
  const links = [
    { page: "menu", path: base, label: labels.menu },
    { page: "chat", path: `${base}/chat`, label: chatCopy[locale].title },
    {
      page: "shortlist",
      path: `${base}/shortlist`,
      label: shortlistCopy[locale].title,
    },
  ];

  return (
    <header className={styles.masthead}>
      <a className={styles.skip} href="#guest-content">
        {labels.skip}
      </a>
      <div className={`${styles.inner} ${styles.mastheadInner}`}>
        <span className={styles.wordmark} lang="en">
          TasteMate
        </span>
        {interactive && (
          <nav className={styles.dock} aria-label={labels.actions}>
            {links.map(({ page, path, label }) => (
              <Link
                key={page}
                href={`${path}?locale=${locale}`}
                prefetch={false}
                aria-current={page === active ? "page" : undefined}
              >
                <span
                  className={styles.navIcon}
                  data-icon={page}
                  aria-hidden="true"
                />
                {label}
              </Link>
            ))}
          </nav>
        )}
        {active === "menu" && (
          <nav aria-label={labels.languages} className={styles.languages}>
            {Object.entries(languageNames).map(([language, label]) => (
              <a
                key={language}
                lang={language}
                href={`?locale=${language}`}
                aria-current={language === locale ? "page" : undefined}
              >
                {label}
              </a>
            ))}
          </nav>
        )}
      </div>
    </header>
  );
}
