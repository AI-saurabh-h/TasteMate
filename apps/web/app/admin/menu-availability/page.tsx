import styles from "../catalogue/catalogue.module.css";
import { DishAvailabilityForm } from "./form";
import { availabilityRequest, type StaffAvailability } from "./request";

export default async function AvailabilityPage() {
  const response = await availabilityRequest();
  const current: StaffAvailability | null = response?.ok
    ? await response.json()
    : null;
  return (
    <main className={styles.page}>
      <a href="/admin">Restaurant admin</a>
      <h1>Dish availability</h1>
      <p>
        Changes apply to the live menu immediately. Sold out today resets at
        midnight India time.
      </p>
      {!current ? (
        <p role="status">Availability is temporarily unavailable.</p>
      ) : current.dishes.length === 0 ? (
        <p>
          <a href="/admin/menu-publication">Publish a menu</a> to manage
          availability.
        </p>
      ) : (
        <section aria-label="Published dishes">
          {current.dishes.map((dish) => (
            <DishAvailabilityForm key={dish.dishId} dish={dish} />
          ))}
        </section>
      )}
    </main>
  );
}
