"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { ApplyImport, ImportStatus, MenuImport } from "./request";
import styles from "../catalogue/catalogue.module.css";

export function ImportEditor({ current, outletRevision }: ImportStatus) {
  const router = useRouter();
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);
  const active = current?.state === "queued" || current?.state === "processing";

  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => router.refresh(), 2500);
    return () => window.clearInterval(timer);
  }, [active, router]);

  async function send(path: string, body?: FormData | ApplyImport) {
    setPending(true);
    setMessage("");
    try {
      const json = body && !(body instanceof FormData);
      const response = await fetch("/admin/menu-import/jobs" + path, {
        method: "POST",
        ...(json
          ? {
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(body),
            }
          : { body: body as FormData | undefined }),
      });
      if (response.status === 401) return router.replace("/admin/login");
      const result = await response.json().catch(() => null);
      if (!response.ok) {
        setMessage(
          response.status === 413
            ? "Choose a file under 5 MB."
            : typeof result?.message === "string"
              ? result.message
              : "Could not update this import. Try again.",
        );
        if (response.status === 409) router.refresh();
        return;
      }
      const job = result as MenuImport;
      setMessage(
        job.state === "applied"
          ? "Selected dishes added to the menu draft."
          : (job.message ?? ""),
      );
      router.refresh();
    } catch {
      setMessage("Connection interrupted. Reload to check the import status.");
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <form
        className={styles.card}
        onSubmit={(event) => {
          event.preventDefault();
          void send("", new FormData(event.currentTarget));
        }}
      >
        <label>
          Menu file
          <input
            name="file"
            type="file"
            accept=".csv,.pdf,.jpg,.jpeg,.png"
            required
          />
        </label>
        <button disabled={pending}>
          {current ? "Upload replacement menu" : "Upload menu"}
        </button>
      </form>
      {active && (
        <>
          <p role="status">
            {current.state === "queued"
              ? "Waiting for the worker…"
              : "Extracting menu rows…"}
          </p>
          <button
            disabled={pending}
            onClick={() => void send(`/${current.id}/retry`)}
          >
            Retry queue delivery
          </button>
        </>
      )}
      {current?.state === "failed" && <p role="status">{current.message}</p>}
      {current?.state === "applied" && (
        <p>
          <a href="/admin/catalogue">Open the updated menu draft</a>
        </p>
      )}
      {current?.state === "ready" && (
        <form
          key={current.id}
          onSubmit={(event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            const rows = current.rows
              .filter(({ row }) => data.has(`use-${row}`))
              .map(({ row }) => {
                const name = String(data.get(`name-${row}`) ?? "").trim();
                const price = String(data.get(`price-${row}`) ?? "").trim();
                const externalId = String(data.get(`id-${row}`) ?? "").trim();
                return {
                  row,
                  name,
                  pricePaise: price ? Math.round(Number(price) * 100) : NaN,
                  ...(externalId && { externalId }),
                };
              });
            if (
              !rows.length ||
              rows.some(
                (row) =>
                  !row.name ||
                  !Number.isSafeInteger(row.pricePaise) ||
                  row.pricePaise < 0,
              )
            ) {
              setMessage(
                "Select at least one row and check its name and price.",
              );
              return;
            }
            void send(`/${current.id}/apply`, { outletRevision, rows });
          }}
        >
          <h2>Review suggestions</h2>
          {current.rows.map((row) => (
            <fieldset key={row.row} className={styles.card}>
              <legend>
                {row.source} · {row.confidence} confidence
              </legend>
              <label>
                <input name={`use-${row.row}`} type="checkbox" />
                Include this row
              </label>
              <label>
                Dish name
                <input
                  name={`name-${row.row}`}
                  maxLength={120}
                  defaultValue={row.name}
                />
              </label>
              <label>
                Price (₹)
                <input
                  name={`price-${row.row}`}
                  type="number"
                  step="0.01"
                  min="0"
                  max="100000"
                  defaultValue={
                    row.pricePaise == null ? "" : row.pricePaise / 100
                  }
                />
              </label>
              {current.format === "csv" && (
                <label>
                  POS item ID
                  <input
                    name={`id-${row.row}`}
                    maxLength={80}
                    defaultValue={row.externalId ?? ""}
                  />
                </label>
              )}
              {row.errors.length > 0 && (
                <ul>
                  {row.errors.map((error, index) => (
                    <li key={index}>{error}</li>
                  ))}
                </ul>
              )}
            </fieldset>
          ))}
          <button disabled={pending}>Add selected dishes to draft</button>
        </form>
      )}
      <p role="status">{message}</p>
    </>
  );
}
