import Link from "next/link";
import styles from "./home.module.css";

export default function Home() {
  return (
    <main className={styles.shell}>
      <section aria-labelledby="home-title" className={styles.panel}>
        <h1 id="home-title">TasteMate</h1>
        <p>Scan the QR code at your table to open the restaurant’s menu.</p>
        <Link href="/admin/login">Restaurant sign-in</Link>
      </section>
    </main>
  );
}
