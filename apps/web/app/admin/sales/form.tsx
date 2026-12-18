"use client";

import { useRouter } from "next/navigation";
import { useActionState, useEffect, type ReactNode } from "react";
import styles from "./sales.module.css";

export function SalesForm({
  action,
  label,
  children,
}: {
  action: (previous: string, input: FormData) => Promise<string>;
  label: string;
  children: ReactNode;
}) {
  const [message, submit, pending] = useActionState(action, "");
  return (
    <form action={submit} className={styles.form}>
      {children}
      <button disabled={pending} type="submit">
        {pending ? "Working…" : label}
      </button>
      {message && <p role="status">{message}</p>}
    </form>
  );
}

export function RefreshSales({ queued }: { queued: string }) {
  const router = useRouter();
  useEffect(() => {
    if (!queued) return;
    const refresh = window.setInterval(() => router.refresh(), 2500);
    const stop = window.setTimeout(() => window.clearInterval(refresh), 30_000);
    return () => {
      window.clearInterval(refresh);
      window.clearTimeout(stop);
    };
  }, [queued, router]);
  return null;
}
