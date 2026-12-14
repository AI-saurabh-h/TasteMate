"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveDraft } from "./actions";
import type { Dish, Draft, OutletDraft } from "./types";
import styles from "./catalogue.module.css";

export function CatalogueEditor({ snapshot }: { snapshot: OutletDraft }) {
  const [draft, setDraft] = useState<Draft>(snapshot.draft);
  const [message, setMessage] = useState("");
  const [revision, setRevision] = useState(snapshot.outletRevision);
  const [conflict, setConflict] = useState(false);
  const [pending, startTransition] = useTransition();
  const router = useRouter();

  function updateDish(dish: Dish) {
    setDraft((current) => ({
      ...current,
      dishes: current.dishes.map((entry) =>
        entry.id === dish.id ? dish : entry,
      ),
    }));
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (pending || conflict) return;
        const form = new FormData(event.currentTarget);
        const updatedDraft = {
          ...draft,
          dishes: draft.dishes.map((dish) => ({
            ...dish,
            variants: dish.variants.map((variant, index) =>
              index === 0
                ? {
                    ...variant,
                    pricePaise: Math.round(Number(form.get(dish.id)) * 100),
                  }
                : variant,
            ),
          })),
        };
        setMessage("");
        startTransition(async () => {
          const result = await saveDraft({
            masterRevision: snapshot.masterRevision,
            outletRevision: revision,
            draft: updatedDraft,
          });
          if (result.revision !== undefined) {
            setRevision(result.revision);
            setDraft(updatedDraft);
            setMessage("Draft saved.");
          } else {
            setConflict(result.conflict === true);
            setMessage(result.message || "Could not save the draft.");
          }
        });
      }}
    >
      <fieldset disabled={pending} className={styles.sections}>
        <section>
          <h2>Dishes</h2>
          {draft.dishes.map((dish) => (
            <div className={styles.card} key={dish.id}>
              <label>
                Dish name
                <input
                  required
                  maxLength={120}
                  value={dish.name}
                  onChange={(event) =>
                    updateDish({ ...dish, name: event.target.value })
                  }
                />
              </label>
              <label>
                Price (₹)
                <input
                  name={dish.id}
                  required
                  type="number"
                  inputMode="decimal"
                  min={0}
                  max={Number.MAX_SAFE_INTEGER / 100}
                  step="0.01"
                  defaultValue={dish.variants[0].pricePaise / 100}
                />
              </label>
              <button
                type="button"
                onClick={() =>
                  setDraft({
                    ...draft,
                    dishes: draft.dishes.filter(({ id }) => id !== dish.id),
                  })
                }
              >
                Remove dish
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={() => {
              const category = draft.categories[0] ?? {
                id: crypto.randomUUID(),
                name: "Menu",
              };
              setDraft({
                ...draft,
                categories: draft.categories.length
                  ? draft.categories
                  : [category],
                dishes: [
                  ...draft.dishes,
                  {
                    id: crypto.randomUUID(),
                    name: "",
                    categoryId: category.id,
                    variants: [
                      {
                        id: crypto.randomUUID(),
                        name: "Regular",
                        pricePaise: 0,
                      },
                    ],
                    addOns: [],
                  },
                ],
              });
            }}
          >
            Add dish
          </button>
        </section>

        <button className={styles.save} type="submit" disabled={conflict}>
          {pending ? "Saving…" : "Save draft"}
        </button>
      </fieldset>
      <p role="status">{message}</p>
      {conflict && (
        <button type="button" onClick={() => router.refresh()}>
          Discard edits and reload
        </button>
      )}
    </form>
  );
}
