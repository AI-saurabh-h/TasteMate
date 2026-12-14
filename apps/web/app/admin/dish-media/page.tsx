import { catalogueRequest } from "../catalogue/request";
import type { OutletDraft } from "../catalogue/types";
import styles from "../catalogue/catalogue.module.css";
import { DishMediaEditor } from "./editor";
import { type MediaAsset, mediaRequest } from "./request";

export default async function DishMediaPage() {
  const [draft, media] = await Promise.all([
    catalogueRequest("GET"),
    mediaRequest(),
  ]);
  const snapshot: OutletDraft | null = draft?.ok ? await draft.json() : null;
  const assets: MediaAsset[] = media.ok ? await media.json() : [];
  return (
    <main className={styles.page}>
      <a href="/admin">Restaurant admin</a>
      <h1>Dish photos and videos</h1>
      <p>
        Add one photo and one 5–15 second clip per dish. Files must be under 15
        MB.
      </p>
      {(!snapshot || !media.ok) && (
        <p role="status">The dish media service is temporarily unavailable.</p>
      )}
      {snapshot?.draft.dishes.length === 0 && (
        <p>Add a dish to the menu draft first.</p>
      )}
      {media.ok &&
        snapshot?.draft.dishes.map((dish) => (
          <details key={dish.id}>
            <summary>{dish.name}</summary>
            <DishMediaEditor
              dishId={dish.id}
              assets={assets.filter((asset) => asset.dishId === dish.id)}
            />
          </details>
        ))}
    </main>
  );
}
