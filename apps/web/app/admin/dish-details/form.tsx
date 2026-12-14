"use client";

import { useActionState } from "react";
import type { Dish } from "../catalogue/types";
import { saveDetails } from "./actions";
import { details, tastes } from "./fields";
import styles from "../catalogue/catalogue.module.css";

export function DishDetailsForm({
  dish,
  revision,
}: {
  dish: Dish;
  revision: number;
}) {
  const [message, save, pending] = useActionState(
    saveDetails.bind(null, dish.id, revision),
    "",
  );
  const profile = dish.profile;
  return (
    <form action={save}>
      <fieldset disabled={pending} className={styles.card}>
        <legend>{dish.name}</legend>
        {Object.entries(details).map(([key, label]) => (
          <label key={key}>
            {label}
            <input
              name={key}
              maxLength={300}
              defaultValue={profile?.[key as keyof typeof details]}
            />
          </label>
        ))}
        {Object.entries(tastes).map(([key, label]) => (
          <label key={key}>
            {label}
            <select
              name={key}
              defaultValue={profile?.[key as keyof typeof tastes] ?? ""}
            >
              <option value="">Unrated</option>
              <option value="na">Not applicable</option>
              {Array.from({ length: 10 }, (_, index) => index + 1).map(
                (score) => (
                  <option key={score} value={score}>
                    {score}
                  </option>
                ),
              )}
            </select>
          </label>
        ))}
        <label>
          Kitchen’s diet declaration
          <select name="diet" defaultValue={profile?.diet ?? ""}>
            <option value="">Pending</option>
            <option value="veg">Vegetarian</option>
            <option value="non-veg">Non-vegetarian</option>
            <option value="egg">Contains egg</option>
          </select>
        </label>
        <label>
          Calories per serving (kcal)
          <input
            name="calories"
            type="number"
            min="0"
            max="100000"
            step="1"
            defaultValue={profile?.calories}
          />
        </label>
        <button>{pending ? "Saving…" : "Save dish details"}</button>
        <p role="status">{message}</p>
      </fieldset>
    </form>
  );
}
