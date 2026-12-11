import LoginForm from "./login-form";
import styles from "../admin.module.css";

export default function AdminLogin() {
  return (
    <main className={styles.shell}>
      <section className={styles.panel}>
        <h1>Restaurant sign-in</h1>
        <LoginForm />
      </section>
    </main>
  );
}
