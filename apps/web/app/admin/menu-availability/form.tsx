"use client";

import { useActionState } from "react";
import { saveAvailability } from "./actions";
import type { StaffDishAvailability } from "./request";
import styles from "../catalogue/catalogue.module.css";

const statuses = {
  available: "Available",
  sold_out: "Sold out",
  outside_hours: "Outside serving hours",
};

export function DishAvailabilityForm({
  dish,
}: {
  dish: StaffDishAvailability;
}) {
  const [message, submit, pending] = useActionState(
    saveAvailability.bind(null, dish),
    "",
  );
  return (
    <form action={submit} className={styles.card}>
      <h3>{dish.name}</h3>
      <p>{statuses[dish.status]}</p>
      <button name="intent" value="toggle" disabled={pending}>
        {dish.stock === "available" ? "Mark sold out today" : "Clear sold out"}
      </button>
      <details>
        <summary>Serving hours and stock settings</summary>
        <fieldset
          key={dish.revision}
          disabled={pending}
          className={styles.card}
        >
          <legend>{dish.name} settings</legend>
          <label>
            Stock
            <select name="stock" defaultValue={dish.stock}>
              <option value="available">Available during serving hours</option>
              <option value="today">Sold out until midnight</option>
              <option value="persistent">Sold out until cleared</option>
            </select>
          </label>
          <label>
            Available from (IST)
            <input
              type="time"
              name="from"
              defaultValue={dish.serviceFrom ?? ""}
            />
          </label>
          <label>
            Available until (IST)
            <input type="time" name="to" defaultValue={dish.serviceTo ?? ""} />
          </label>
          <p>Leave both times blank for all-day service.</p>
          <button name="intent" value="settings">
            Save settings
          </button>
        </fieldset>
      </details>
      <p role="status">{message}</p>
    </form>
  );
}
