"use client";

import { useState, type ReactNode } from "react";
import styles from "./menu.module.css";
import { filterMenuDishes } from "./dish-search";
import { useAvailability } from "./stock";

export function DishFinder({
  dishes,
  labels,
}: {
  dishes: { id: string; name: string; vegetarian: boolean; card: ReactNode }[];
  labels: {
    search: string;
    noMatch: string;
    filters: string;
    all: string;
    veg: string;
    available: string;
    dishes: string;
  };
}) {
  const [query, setQuery] = useState("");
  const [vegetarian, setVegetarian] = useState(false);
  const [available, setAvailable] = useState(false);
  const stock = useAvailability();
  const availableIds = available
    ? new Set(
        stock
          ?.filter(({ status }) => status === "available")
          .map(({ dishId }) => dishId),
      )
    : undefined;
  const matching = filterMenuDishes(dishes, query, vegetarian, availableIds);
  return (
    <>
      <div className={styles.finder}>
        <label className={styles.search}>
          <span className={styles.visuallyHidden}>{labels.search}</span>
          <input
            type="search"
            value={query}
            placeholder={labels.search}
            maxLength={100}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <div
          role="group"
          aria-label={labels.filters}
          className={styles.filters}
        >
          <button
            type="button"
            aria-pressed={!vegetarian && !available}
            onClick={() => {
              setVegetarian(false);
              setAvailable(false);
            }}
          >
            {labels.all}
          </button>
          <button
            type="button"
            aria-pressed={vegetarian}
            onClick={() => setVegetarian(!vegetarian)}
          >
            {labels.veg}
          </button>
          <button
            type="button"
            aria-pressed={available}
            disabled={!stock && !available}
            onClick={() => setAvailable(!available)}
          >
            {labels.available}
          </button>
        </div>
      </div>
      <p
        className={matching.length ? styles.visuallyHidden : styles.notice}
        role="status"
      >
        {matching.length
          ? `${labels.dishes} · ${matching.length}`
          : labels.noMatch}
      </p>
      {matching.length > 0 && (
        <div className={styles.grid}>{matching.map(({ card }) => card)}</div>
      )}
    </>
  );
}
