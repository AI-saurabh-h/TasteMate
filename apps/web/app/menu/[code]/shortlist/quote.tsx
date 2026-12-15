import type { ReactNode } from "react";
import { formatRupees } from "../../guest-money";
import { shortlistCopy } from "./copy";
import type { WaiterShortlist } from "./types";
import styles from "./shortlist.module.css";

export function QuoteItems({
  list,
  controls,
}: {
  list: WaiterShortlist;
  controls?: (item: WaiterShortlist["items"][number]) => ReactNode;
}) {
  const labels = shortlistCopy[list.locale];
  if (!list.items.length) return <p>{labels.empty}</p>;
  return (
    <ul className={styles.items}>
      {list.items.map((item) => (
        <li className={styles.card} key={item.dishId}>
          <strong>
            {item.quantity} × {item.name ?? labels.removed}
          </strong>
          {item.available ? (
            <p>
              {item.unitPricePaise !== null && (
                <>
                  {item.quantity} × {formatRupees(item.unitPricePaise)}
                </>
              )}
              {item.subtotalPaise !== null && (
                <> = {formatRupees(item.subtotalPaise)}</>
              )}
              {item.priceChanged && <> · {labels.changed}</>}
            </p>
          ) : (
            <p className={styles.notice}>{labels.unavailable}</p>
          )}
          {item.includedSides.length > 0 && (
            <p>
              {labels.included}
              <br />
              {item.includedSides.join(", ")}
            </p>
          )}
          {item.extras.length > 0 && (
            <>
              <p>{labels.extras}</p>
              <ul>
                {item.extras.map((extra) => (
                  <li key={extra.extraId}>
                    {extra.quantity} × {extra.name ?? labels.removed}
                    {extra.available && extra.unitPricePaise !== null ? (
                      <>
                        {" "}
                        · {extra.quantity} ×{" "}
                        {formatRupees(extra.unitPricePaise)}
                        {extra.subtotalPaise !== null && (
                          <> = {formatRupees(extra.subtotalPaise)}</>
                        )}
                        {extra.priceChanged && <> · {labels.changed}</>}
                      </>
                    ) : (
                      <> · {labels.unavailable}</>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
          {controls?.(item)}
        </li>
      ))}
    </ul>
  );
}

export function QuoteTotal({ list }: { list: WaiterShortlist }) {
  const labels = shortlistCopy[list.locale];
  const available = list.items.some((item) => item.available);
  if (!available) return null;
  return (
    <div className={styles.total}>
      {list.subtotalPaise !== null ? (
        <>
          <strong>
            {labels.subtotal} {formatRupees(list.subtotalPaise)}
          </strong>
          <p>{labels.charges}</p>
        </>
      ) : (
        <p>{labels.error}</p>
      )}
    </div>
  );
}
