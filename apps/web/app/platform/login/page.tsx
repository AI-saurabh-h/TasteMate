import LoginForm from "../../admin/login/login-form";
import styles from "../../admin/admin.module.css";
import { signIn } from "../actions";

export default function PlatformLogin() {
  return (
    <main className={styles.shell}>
      <section className={styles.panel}>
        <h1>TasteMate operator sign-in</h1>
        <LoginForm signInAction={signIn} />
      </section>
    </main>
  );
}
