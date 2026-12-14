import styles from "./menu.module.css";

export default function MenuNotFound() {
  return (
    <main className={styles.shell}>
      <header className={styles.hero}>
        <div className={styles.inner}>
          <h1>Menu link unavailable</h1>
        </div>
      </header>
      <div className={`${styles.inner} ${styles.content}`}>
        <p className={styles.notice}>
          Ask the restaurant for its current menu QR code.
        </p>
      </div>
    </main>
  );
}
