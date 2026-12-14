"use client";

import Image from "next/image";
import { useState } from "react";
import type { MediaAsset } from "./request";
import styles from "./media.module.css";

export function DishMedia({
  asset,
  approvedOnly = false,
}: {
  asset: MediaAsset;
  approvedOnly?: boolean;
}) {
  const [playing, setPlaying] = useState(false);
  const base = `/admin/dish-media/files/${asset.id}`;
  const query = approvedOnly ? "?view=approved" : "";
  if (asset.kind === "video" && playing) {
    return (
      <video
        className={styles.media}
        aria-label={asset.altText}
        controls
        autoPlay
        muted
        playsInline
        src={`${base}/display${query}`}
        poster={`${base}/poster${query}`}
      />
    );
  }

  return (
    <>
      <Image
        className={styles.media}
        unoptimized
        width={400}
        height={260}
        src={`${base}/${asset.kind === "photo" ? "display" : "poster"}${query}`}
        alt={asset.altText}
      />
      {asset.kind === "video" && (
        <button type="button" onClick={() => setPlaying(true)}>
          Play video
        </button>
      )}
    </>
  );
}
