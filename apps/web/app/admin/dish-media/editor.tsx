"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { MediaAsset } from "./request";
import { DishMedia } from "./player";
import styles from "../catalogue/catalogue.module.css";

const endpoint = "/admin/dish-media/files";

export function DishMediaEditor({
  dishId,
  assets,
}: {
  dishId: string;
  assets: MediaAsset[];
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");

  async function change(path: string, init: RequestInit, success: string) {
    setPending(true);
    setMessage(init.body ? "Uploading and processing…" : "");
    try {
      const response = await fetch(endpoint + path, init);
      if (response.status === 401) return router.replace("/admin/login");
      if (response.status === 413)
        return setMessage("Choose a file smaller than 15 MB.");
      if (!response.ok) {
        const error = await response.json().catch(() => null);
        return setMessage(
          typeof error?.message === "string"
            ? error.message
            : "Could not update media. Try again.",
        );
      }
      setMessage(success);
      router.refresh();
    } catch {
      setMessage(
        "Connection interrupted. Reload to check whether the upload finished.",
      );
    } finally {
      setPending(false);
    }
  }

  return (
    <div className={styles.card}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const body = new FormData(event.currentTarget);
          body.set("dishId", dishId);
          void change(
            "",
            { method: "POST", body },
            "Upload processed. Review it before approving.",
          );
        }}
      >
        <fieldset className={styles.card} disabled={pending}>
          <label>
            Photo or short video
            <input
              name="file"
              type="file"
              required
              accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime"
            />
          </label>
          <label>
            Alternative text
            <input name="altText" required maxLength={160} />
          </label>
          <button>Upload or replace</button>
        </fieldset>
      </form>
      {assets.map((asset) => (
        <div className={styles.card} key={asset.id}>
          <DishMedia asset={asset} />
          <span>{asset.approved ? "Approved" : "Awaiting approval"}</span>
          {!asset.approved && (
            <button
              type="button"
              disabled={pending}
              onClick={() =>
                void change(
                  `/${asset.id}/approve`,
                  { method: "POST" },
                  "Media approved.",
                )
              }
            >
              Approve {asset.kind}
            </button>
          )}
          <button
            type="button"
            disabled={pending}
            onClick={() =>
              void change(
                `/${asset.id}`,
                { method: "DELETE" },
                "Media removed.",
              )
            }
          >
            Remove {asset.kind}
          </button>
        </div>
      ))}
      <p role="status">{message}</p>
    </div>
  );
}
