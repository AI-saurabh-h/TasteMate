"use client";

import { useActionState } from "react";
import { DishMedia } from "../dish-media/player";
import type { MediaAsset } from "../dish-media/request";
import type { MenuReview } from "../catalogue/types";
import { approveDetails } from "./actions";
import { details, tastes } from "./fields";
import styles from "../catalogue/catalogue.module.css";

const rupees = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
});
const displayFields = Object.entries({ ...details, ...tastes }).filter(
  ([key]) => key !== "source",
);

export function GuestMenuReview({
  review,
  media,
}: {
  review: MenuReview;
  media: MediaAsset[];
}) {
  const [message, approve, pending] = useActionState(
    approveDetails.bind(null, review.outletRevision),
    "",
  );
  const names = new Map(review.preview.map(({ id, name }) => [id, name]));

  return (
    <section>
      <h2>Guest preview</h2>
      {review.readyToPublish ? (
        <>
          <p>Approved for publication</p>
          {review.preview.map(({ id, name, pricePaise, profile }) => (
            <article key={id} className={styles.card}>
              <h3>{name}</h3>
              <p>{rupees.format(pricePaise / 100)}</p>
              {media
                .filter((asset) => asset.dishId === id)
                .map((asset) => (
                  <DishMedia key={asset.id} asset={asset} approvedOnly />
                ))}
              <ul>
                {displayFields.map(([key, label]) => {
                  const value =
                    profile[
                      key as
                        | Exclude<keyof typeof details, "source">
                        | keyof typeof tastes
                    ];
                  return value !== undefined ? (
                    <li key={key}>
                      {label}: {value}
                    </li>
                  ) : null;
                })}
                {profile.menuMark && (
                  <li>
                    {profile.menuMark === "veg"
                      ? "Vegetarian"
                      : "Non-vegetarian"}
                  </li>
                )}
                {profile.containsEgg && <li>Contains egg</li>}
                {profile.calories !== undefined && (
                  <li>{profile.calories} kcal per serving</li>
                )}
                {profile.recommendation?.serves !== undefined && (
                  <li>People served: {profile.recommendation.serves}</li>
                )}
                {profile.recommendation?.diets?.map((diet) => (
                  <li key={diet}>{diet === "jain" ? "Jain" : "Vegan"}</li>
                ))}
                {profile.recommendation?.aliases?.length ? (
                  <li>
                    Also known as {profile.recommendation.aliases.join(", ")}
                  </li>
                ) : null}
                {profile.recommendation?.excludedIngredients?.length ? (
                  <li>
                    Confirmed exclusions:{" "}
                    {profile.recommendation.excludedIngredients.join(", ")}
                  </li>
                ) : null}
                {profile.recommendation?.includedSides?.length ? (
                  <li>
                    Included sides:{" "}
                    {profile.recommendation.includedSides.join(", ")}
                  </li>
                ) : null}
                {profile.paidExtras?.length ? (
                  <li>
                    Paid extras:{" "}
                    {profile.paidExtras
                      .map(
                        ({ name, pricePaise }) =>
                          `${name} ${rupees.format(pricePaise / 100)}`,
                      )
                      .join(", ")}
                  </li>
                ) : null}
                {profile.recommendation?.textures?.map(
                  ({ component, texture }, index) => (
                    <li key={index}>
                      {component ?? "Whole dish"} texture: {texture}
                    </li>
                  ),
                )}
                {profile.recommendation?.pairingDishIds?.map((id) =>
                  names.has(id) ? (
                    <li key={id}>Pair with {names.get(id)}</li>
                  ) : null,
                )}
              </ul>
            </article>
          ))}
        </>
      ) : (
        <form action={approve}>
          {review.blockers.length > 0 ? (
            <ul>
              {review.blockers.map((blocker, index) => (
                <li key={index}>{blocker}</li>
              ))}
            </ul>
          ) : (
            <>
              <p>
                Confirm the dish details against the kitchen’s records before
                approving this draft.
              </p>
              <button disabled={pending}>
                {pending ? "Approving…" : "Approve dish details"}
              </button>
            </>
          )}
          <p role="status">{message}</p>
        </form>
      )}
    </section>
  );
}
