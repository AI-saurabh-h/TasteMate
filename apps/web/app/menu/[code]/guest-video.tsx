"use client";

import Image from "next/image";
import { useState } from "react";
import styles from "./menu.module.css";

export function GuestVideo({
  source,
  poster,
  alt,
  label,
}: {
  source: string;
  poster: string;
  alt: string;
  label: string;
}) {
  const [playing, setPlaying] = useState(false);
  if (playing) {
    return (
      <video
        className={styles.video}
        src={source}
        poster={poster}
        aria-label={alt}
        controls
        autoPlay
        muted
        playsInline
      />
    );
  }
  return (
    <button
      type="button"
      className={styles.play}
      onClick={() => setPlaying(true)}
    >
      <Image
        className={styles.poster}
        src={poster}
        alt={alt}
        width={400}
        height={225}
        unoptimized
      />
      <span>{label}</span>
    </button>
  );
}
