import { catalogueRequest } from "../catalogue/request";
import type { MenuReview, OutletDraft } from "../catalogue/types";
import styles from "../catalogue/catalogue.module.css";
import { type MediaAsset, mediaRequest } from "../dish-media/request";
import {
  identifyIngredients,
  ingredientOptions,
} from "../../../../../packages/shared/ingredients";
import { listedIngredients } from "./fields";
import { DishDetailsForm } from "./form";
import { GuestMenuReview } from "./review";

export default async function DishDetailsPage() {
  const [response, reviewResponse, mediaResponse] = await Promise.all([
    catalogueRequest("GET"),
    catalogueRequest("GET", undefined, "/review"),
    mediaRequest(),
  ]);
  const review: MenuReview | null = reviewResponse?.ok
    ? await reviewResponse.json()
    : null;
  const snapshot: OutletDraft | null = response?.ok
    ? await response.json()
    : null;
  const media: MediaAsset[] = mediaResponse.ok
    ? await mediaResponse.json()
    : [];
  const names = new Map(
    snapshot?.draft.dishes.map(({ id, name }) => [id, name]),
  );
  return (
    <main className={styles.page}>
      <a href="/admin">Restaurant admin</a>
      <h1>Dish details</h1>
      <p>
        Record facts confirmed by the kitchen. These details stay in the draft.
      </p>
      {!snapshot && (
        <p role="status">The menu draft is temporarily unavailable.</p>
      )}
      {snapshot?.draft.dishes.length === 0 && (
        <p>Add a dish to the menu draft first.</p>
      )}
      {snapshot?.draft.dishes.map((dish) => (
        <details key={dish.id}>
          <summary>{dish.name}</summary>
          <DishDetailsForm
            dish={dish}
            revision={snapshot.outletRevision}
            ingredientOptions={ingredientOptions}
            ingredientMatches={listedIngredients(dish.profile?.ingredients).map(
              (listed) => {
                const approved =
                  dish.profile?.recommendation?.ingredientLinks?.find(
                    (link) => link.listed === listed,
                  )?.ingredientId;
                return {
                  listed,
                  approved: approved !== undefined,
                  ingredientId:
                    approved ?? identifyIngredients(listed)[0] ?? "",
                };
              },
            )}
            pairingNames={
              dish.profile?.recommendation?.pairingDishIds?.flatMap((id) => {
                const name = names.get(id);
                return name ? [name] : [];
              }) ?? []
            }
          />
        </details>
      ))}
      {snapshot &&
        (review?.outletRevision === snapshot.outletRevision ? (
          <GuestMenuReview
            review={review}
            media={media.filter((asset) => asset.approved)}
          />
        ) : (
          <p role="status">Reload to review the latest saved menu draft.</p>
        ))}
    </main>
  );
}
