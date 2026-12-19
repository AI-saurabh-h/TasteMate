"use client";

import { useActionState } from "react";
import { signIn } from "../actions";
import styles from "../admin.module.css";

export default function LoginForm({
  signInAction = signIn,
}: {
  signInAction?: typeof signIn;
}) {
  const [message, action, pending] = useActionState(signInAction, "");
  return (
    <form action={action} className={styles.form}>
      <label htmlFor="login-id">Login ID</label>
      <input
        id="login-id"
        name="username"
        autoComplete="username"
        autoCapitalize="none"
        maxLength={64}
        required
      />
      <label htmlFor="password">Password</label>
      <input
        id="password"
        name="password"
        type="password"
        autoComplete="current-password"
        maxLength={256}
        required
      />
      {message && <p role="alert">{message}</p>}
      <button disabled={pending}>{pending ? "Signing in…" : "Sign in"}</button>
    </form>
  );
}
