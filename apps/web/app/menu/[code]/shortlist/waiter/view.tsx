"use client";

import { useEffect, useState } from "react";
import { refreshWaiter } from "../actions";
import { shortlistCopy } from "../copy";
import { QuoteItems, QuoteTotal } from "../quote";
import type { WaiterShortlist } from "../types";
import styles from "../shortlist.module.css";

export function WaiterView({
  code,
  initial,
}: {
  code: string;
  initial: WaiterShortlist;
}) {
  const [list, setList] = useState<WaiterShortlist | null>(initial);
  const [expired, setExpired] = useState(false);
  const labels = shortlistCopy[initial.locale];

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const expiry = Date.parse(initial.expiresAt);

    function end() {
      stopped = true;
      clearTimeout(timer);
      setExpired(true);
      setList(null);
    }

    async function refresh() {
      try {
        const result = await refreshWaiter(code);
        if (stopped) return;
        if (result.status === 404 || Date.now() >= expiry) return end();
        setList(result.list);
      } catch {
        if (stopped) return;
        setList(null);
      }
      timer = setTimeout(() => void refresh(), 8_000);
    }

    timer = setTimeout(() => void refresh(), 8_000);
    const deadline = setTimeout(end, Math.max(0, expiry - Date.now()));
    return () => {
      stopped = true;
      clearTimeout(timer);
      clearTimeout(deadline);
    };
  }, [code, initial.expiresAt]);

  return (
    <section className={styles.waiter}>
      {list ? (
        <>
          {list.kitchenConfirmation && (
            <p className={styles.confirmation}>{labels.confirmation}</p>
          )}
          <QuoteItems list={list} />
          <QuoteTotal list={list} />
        </>
      ) : (
        <p role="status">{expired ? labels.expired : labels.error}</p>
      )}
      <button type="button" onClick={() => window.location.reload()}>
        {labels.refresh}
      </button>
    </section>
  );
}
