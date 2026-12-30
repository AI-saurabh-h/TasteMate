"use client";

import { useActionState } from "react";
import type { Dish } from "../catalogue/types";
import { saveDetails } from "./actions";
import { details, tastes } from "./fields";
import styles from "../catalogue/catalogue.module.css";

export function DishDetailsForm({
  dish,
  revision,
  ingredientOptions,
  ingredientMatches,
  pairingNames,
}: {
  dish: Dish;
  revision: number;
  ingredientOptions: { id: string; name: string }[];
  ingredientMatches: {
    listed: string;
    approved: boolean;
    ingredientId: string;
  }[];
  pairingNames: string[];
}) {
  const [message, save, pending] = useActionState(
    saveDetails.bind(null, dish.id, revision),
    "",
  );
  const profile = dish.profile;
  const recommendation = profile?.recommendation;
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
        <details>
          <summary>Facts for recommendations</summary>
          <label>
            Other names guests use for this dish (one per line)
            <textarea
              name="aliases"
              defaultValue={recommendation?.aliases?.join("\n")}
            />
          </label>
          {ingredientMatches.length > 0 && (
            <p>
              Check what each ingredient is, so guests asking for “no dairy” get
              the right dishes. Saving approves these matches.
            </p>
          )}
          {ingredientMatches.map(({ listed, approved, ingredientId }) => (
            <label key={listed}>
              “{listed}” is {!approved && ingredientId && "(suggested)"}
              <select name={`ingredient:${listed}`} defaultValue={ingredientId}>
                <option value="">Not in the list</option>
                {ingredientOptions.map(({ id, name }) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          ))}
          <label>
            <input
              type="checkbox"
              name="ingredientsComplete"
              defaultChecked={recommendation?.ingredientsComplete}
            />
            Kitchen confirms the ingredient list is complete
          </label>
          <label>
            People served by one listed portion
            <input
              name="serves"
              type="number"
              min="1"
              max="24"
              step="1"
              defaultValue={recommendation?.serves}
            />
          </label>
          <label>
            <input
              type="checkbox"
              name="additionalDiet"
              value="vegan"
              defaultChecked={recommendation?.diets?.includes("vegan")}
            />
            Kitchen confirms vegan
          </label>
          <label>
            <input
              type="checkbox"
              name="additionalDiet"
              value="jain"
              defaultChecked={recommendation?.diets?.includes("jain")}
            />
            Kitchen confirms Jain
          </label>
          <label>
            Ingredients the kitchen confirms are excluded (one per line)
            <textarea
              name="excludedIngredients"
              defaultValue={recommendation?.excludedIngredients?.join("\n")}
            />
          </label>
          <label>
            Sides included in the listed price (one per line)
            <textarea
              name="includedSides"
              defaultValue={recommendation?.includedSides?.join("\n")}
            />
          </label>
          <label>
            Paid extras (one per line, for example Extra chutney | 20.00)
            <textarea
              name="paidExtras"
              defaultValue={profile?.paidExtras
                ?.map(({ name, pricePaise }) => {
                  const paise = BigInt(pricePaise);
                  return `${name} | ${paise / 100n}.${String(paise % 100n).padStart(2, "0")}`;
                })
                .join("\n")}
            />
          </label>
          <label>
            Verified textures (one per line, for example Paneer: soft)
            <textarea
              name="textures"
              defaultValue={recommendation?.textures
                ?.map(({ component, texture }) =>
                  component ? `${component}: ${texture}` : texture,
                )
                .join("\n")}
            />
          </label>
          <label>
            Kitchen-approved pairings (exact dish names, one per line)
            <textarea name="pairings" defaultValue={pairingNames.join("\n")} />
          </label>
        </details>
        <button>{pending ? "Saving…" : "Save dish details"}</button>
        <p role="status">{message}</p>
      </fieldset>
    </form>
  );
}
