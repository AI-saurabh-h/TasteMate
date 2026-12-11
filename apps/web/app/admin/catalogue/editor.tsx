"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { saveDraft } from "./actions";
import type { Dish, Draft, Option, OutletDraft } from "./types";
import styles from "./catalogue.module.css";

const rupees = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
});
const newLabel = () => ({ id: crypto.randomUUID(), name: "" });
const newOption = () => ({ ...newLabel(), pricePaise: 0 });

function PriceField({
  value,
  onChange,
}: {
  value: number;
  onChange: (price: number) => void;
}) {
  return (
    <>
      <input
        required
        type="number"
        inputMode="numeric"
        min={0}
        step={1}
        max={Number.MAX_SAFE_INTEGER}
        value={Number.isNaN(value) ? "" : value}
        onChange={(event) => onChange(event.currentTarget.valueAsNumber)}
      />
      {Number.isFinite(value) && <small>{rupees.format(value / 100)}</small>}
    </>
  );
}

function OptionsEditor({
  title,
  options,
  required,
  onChange,
}: {
  title: string;
  options: Option[];
  required?: boolean;
  onChange: (options: Option[]) => void;
}) {
  return (
    <fieldset>
      <legend>{title}</legend>
      {options.map((option, index) => (
        <div className={styles.card} key={option.id}>
          <label>
            Name
            <input
              required
              maxLength={120}
              value={option.name}
              onChange={(event) => {
                onChange(
                  options.map((entry, i) =>
                    i === index
                      ? { ...entry, name: event.target.value }
                      : entry,
                  ),
                );
              }}
            />
          </label>
          <label>
            Price (paise)
            <PriceField
              value={option.pricePaise}
              onChange={(pricePaise) => {
                onChange(
                  options.map((entry, i) =>
                    i === index ? { ...entry, pricePaise } : entry,
                  ),
                );
              }}
            />
          </label>
          <button
            type="button"
            disabled={required && options.length === 1}
            onClick={() =>
              onChange(options.filter(({ id }) => id !== option.id))
            }
          >
            Remove {option.name || title.toLowerCase()}
          </button>
        </div>
      ))}
      <button type="button" onClick={() => onChange([...options, newOption()])}>
        Add {title.toLowerCase()}
      </button>
    </fieldset>
  );
}

export function CatalogueEditor({ snapshot }: { snapshot: OutletDraft }) {
  const [draft, setDraft] = useState<Draft>(snapshot.draft);
  const [message, setMessage] = useState("");
  const [revision, setRevision] = useState(snapshot.outletRevision);
  const [conflict, setConflict] = useState(false);
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const categories = [...snapshot.master.categories, ...draft.categories];

  function updateDish(dish: Dish) {
    setDraft((current) => ({
      ...current,
      dishes: current.dishes.map((entry) =>
        entry.id === dish.id ? dish : entry,
      ),
    }));
  }

  function setOverride(id: string, price: number | null) {
    setDraft((current) => {
      const priceOverrides = { ...current.priceOverrides };
      if (price === null) delete priceOverrides[id];
      else priceOverrides[id] = price;
      return { ...current, priceOverrides };
    });
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (pending || conflict) return;
        setMessage("");
        startTransition(async () => {
          const result = await saveDraft({
            masterRevision: snapshot.masterRevision,
            outletRevision: revision,
            draft,
          });
          if (result.revision !== undefined) {
            setRevision(result.revision);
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
          <h2>Outlet categories</h2>
          {draft.categories.map((category) => (
            <div className={styles.card} key={category.id}>
              <label>
                Category name
                <input
                  required
                  maxLength={120}
                  value={category.name}
                  onChange={(event) =>
                    setDraft({
                      ...draft,
                      categories: draft.categories.map((entry) =>
                        entry.id === category.id
                          ? { ...entry, name: event.target.value }
                          : entry,
                      ),
                    })
                  }
                />
              </label>
              <button
                type="button"
                disabled={draft.dishes.some(
                  (dish) => dish.categoryId === category.id,
                )}
                onClick={() =>
                  setDraft({
                    ...draft,
                    categories: draft.categories.filter(
                      ({ id }) => id !== category.id,
                    ),
                  })
                }
              >
                Remove category
              </button>
            </div>
          ))}
          <button
            type="button"
            onClick={() =>
              setDraft({
                ...draft,
                categories: [...draft.categories, newLabel()],
              })
            }
          >
            Add category
          </button>
        </section>

        <section>
          <h2>Outlet dishes</h2>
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
                Category
                <select
                  required
                  value={dish.categoryId}
                  onChange={(event) =>
                    updateDish({ ...dish, categoryId: event.target.value })
                  }
                >
                  {categories.map((category) => (
                    <option key={category.id} value={category.id}>
                      {category.name || "Untitled category"}
                    </option>
                  ))}
                </select>
              </label>
              <OptionsEditor
                title="Variant"
                options={dish.variants}
                required
                onChange={(variants) => updateDish({ ...dish, variants })}
              />
              <OptionsEditor
                title="Add-on"
                options={dish.addOns}
                onChange={(addOns) => updateDish({ ...dish, addOns })}
              />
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
            disabled={!categories.length}
            onClick={() =>
              setDraft({
                ...draft,
                dishes: [
                  ...draft.dishes,
                  {
                    ...newLabel(),
                    categoryId: categories[0].id,
                    variants: [newOption()],
                    addOns: [],
                  },
                ],
              })
            }
          >
            Add dish
          </button>
          {!categories.length && (
            <p>Add a category to create your first dish.</p>
          )}
        </section>

        {snapshot.master.dishes.length > 0 && (
          <section>
            <h2>Chain menu prices</h2>
            {snapshot.master.dishes.map((dish) => (
              <div className={styles.card} key={dish.id}>
                <h3>{dish.name}</h3>
                {[...dish.variants, ...dish.addOns].map((option) => {
                  const overridden = Object.hasOwn(
                    draft.priceOverrides,
                    option.id,
                  );
                  return (
                    <div key={option.id} className={styles.inherited}>
                      <strong>{option.name}</strong>
                      <span>
                        Chain price {rupees.format(option.pricePaise / 100)}
                      </span>
                      {overridden ? (
                        <>
                          <label>
                            Outlet override (paise)
                            <PriceField
                              value={draft.priceOverrides[option.id]}
                              onChange={(price) =>
                                setOverride(option.id, price)
                              }
                            />
                          </label>
                          <button
                            type="button"
                            onClick={() => setOverride(option.id, null)}
                          >
                            Use chain price
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() =>
                            setOverride(option.id, option.pricePaise)
                          }
                        >
                          Override at this outlet
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            ))}
          </section>
        )}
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
