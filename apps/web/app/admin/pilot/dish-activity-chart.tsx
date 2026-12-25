"use client";

import { useId, useState } from "react";
import type { components } from "../../../../../packages/contracts/generated/api";
import { ReportMeter } from "../report-meter";
import styles from "./pilot.module.css";

const measures = {
  asked: "Asked about",
  recommended: "Recommended",
  saved: "Saved",
} as const;
type Measure = keyof typeof measures;
type Dish = Pick<
  components["schemas"]["DishActivity"],
  "dishId" | "name" | Measure
>;

export function DishActivityChart({ dishes }: { dishes: Dish[] }) {
  const [measure, setMeasure] = useState<Measure>("recommended");
  const group = useId();
  const size = 6;
  const ranked = dishes
    .filter((dish) => dish[measure] > 0)
    .sort((a, b) => b[measure] - a[measure] || a.name.localeCompare(b.name));
  const visible = ranked.slice(0, size);
  return (
    <section className={styles.section} aria-labelledby="dish-interest-title">
      <h2 id="dish-interest-title">Guest interest by dish</h2>
      <fieldset className={styles.filters}>
        <legend>Measure</legend>
        {(Object.keys(measures) as Measure[]).map((key) => (
          <label key={key}>
            <input
              type="radio"
              name={group}
              checked={measure === key}
              onChange={() => setMeasure(key)}
            />
            {measures[key]}
          </label>
        ))}
      </fieldset>
      <div aria-live="polite">
        {visible.length ? (
          <ol className={styles.chart} aria-label={measures[measure]}>
            {visible.map((dish) => (
              <li key={dish.dishId}>
                <div className={styles.barLabel}>
                  <span>{dish.name}</span>
                  <strong>{dish[measure].toLocaleString("en-IN")}</strong>
                </div>
                <ReportMeter value={dish[measure]} max={visible[0][measure]} />
              </li>
            ))}
          </ol>
        ) : (
          <p className={styles.muted}>
            No dishes in this measure for the current period.
          </p>
        )}
        {ranked.length > size && (
          <p className={styles.muted}>
            Showing the top {size} dishes. See the full breakdown below.
          </p>
        )}
      </div>
    </section>
  );
}
