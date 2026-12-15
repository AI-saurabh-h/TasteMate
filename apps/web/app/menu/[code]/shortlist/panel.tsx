"use client";

import { useEffect, useState, useTransition } from "react";
import type { MenuLocale } from "../../guest-data";
import { formatRupees } from "../../guest-money";
import { endChat, startChat } from "../chat/actions";
import { leaveFeedback, loadShortlist, saveShortlist } from "./actions";
import { shortlistCopy } from "./copy";
import { QuoteItems, QuoteTotal } from "./quote";
import { pickedItems, type GuestShortlist, type ShortlistItem } from "./types";
import styles from "./shortlist.module.css";

export function ShortlistPanel({
  code,
  locale,
  current,
  unavailable,
}: {
  code: string;
  locale: MenuLocale;
  current: GuestShortlist | null;
  unavailable: boolean;
}) {
  const [list, setList] = useState(current);
  const [pickedDish, setPickedDish] = useState("");
  const [message, setMessage] = useState("");
  const [pending, startTransition] = useTransition();
  const language = list?.locale ?? locale;
  const labels = shortlistCopy[language];

  useEffect(() => {
    if (!list?.expiresAt) return;
    const timer = setTimeout(
      () => {
        setList(null);
        setMessage(labels.expired);
      },
      Math.max(0, Date.parse(list.expiresAt) - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [list?.expiresAt, labels.expired]);

  function run(action: () => Promise<void>) {
    setMessage("");
    startTransition(async () => {
      try {
        await action();
      } catch {
        setMessage(labels.error);
      }
    });
  }

  function report(status: number) {
    if (status === 404) setList(null);
    setMessage(
      status === 404
        ? labels.expired
        : status === 429
          ? labels.limited
          : labels.error,
    );
  }

  function save(
    items: ShortlistItem[],
    kitchenConfirmation = list?.kitchenConfirmation ?? false,
  ) {
    if (!list) return;
    run(async () => {
      const result = await saveShortlist(code, {
        revision: list.revision,
        items,
        kitchenConfirmation,
      });
      if (result.list) {
        setList(result.list);
        return;
      }
      if (result.status === 409) {
        const newest = await loadShortlist(code);
        if (!newest.list) return report(newest.status);
        setList(newest.list);
        setMessage(labels.retry);
        return;
      }
      report(result.status);
    });
  }

  function editDish(dishId: string, quantity: number) {
    if (!list) return;
    const items = pickedItems(list);
    const item = items.find((entry) => entry.dishId === dishId);
    if (quantity === 0) {
      save(items.filter((entry) => entry.dishId !== dishId));
    } else if (item) {
      item.quantity = quantity;
      save(items);
    } else {
      save([...items, { dishId, quantity, extras: [] }]);
    }
  }

  function editExtra(dishId: string, extraId: string, quantity: number) {
    if (!list) return;
    const items = pickedItems(list);
    const dish = items.find((entry) => entry.dishId === dishId);
    if (!dish) return;
    dish.extras = dish.extras.filter((extra) => extra.extraId !== extraId);
    if (quantity > 0) dish.extras.push({ extraId, quantity });
    save(items);
  }

  if (unavailable) {
    return (
      <p role="status">
        {labels.error} <a href="">{labels.refresh}</a>
      </p>
    );
  }

  if (!list) {
    return (
      <section className={styles.controls}>
        <p>{labels.notice}</p>
        <button
          type="button"
          disabled={pending}
          onClick={() =>
            run(async () => {
              const started = await startChat(code, locale, false);
              if (started.status >= 300) return report(started.status);
              const loaded = await loadShortlist(code);
              if (loaded.list) setList(loaded.list);
              else report(loaded.status);
            })
          }
        >
          {labels.start}
        </button>
        <p role="status">{message}</p>
      </section>
    );
  }

  const choices = new Map(
    list.choices.map((choice) => [choice.dishId, choice]),
  );
  const saved = new Set(list.items.map((item) => item.dishId));
  const remaining = list.choices.filter((choice) => !saved.has(choice.dishId));

  return (
    <section className={styles.controls} aria-busy={pending}>
      <QuoteItems
        list={list}
        controls={(item) => {
          const availableExtras = choices.get(item.dishId)?.paidExtras ?? [];
          const selectedExtras = new Map(
            item.extras.map((extra) => [extra.extraId, extra]),
          );
          return (
            <>
              <div className={styles.row}>
                <button
                  type="button"
                  disabled={pending || item.quantity <= 1}
                  aria-label={`${labels.decrease} · ${item.name ?? labels.removed}`}
                  onClick={() => editDish(item.dishId, item.quantity - 1)}
                >
                  −
                </button>
                <button
                  type="button"
                  disabled={pending || !item.available || item.quantity >= 24}
                  aria-label={`${labels.increase} · ${item.name ?? labels.removed}`}
                  onClick={() => editDish(item.dishId, item.quantity + 1)}
                >
                  +
                </button>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => editDish(item.dishId, 0)}
                >
                  {labels.remove}
                </button>
              </div>
              {availableExtras.length > 0 && (
                <details>
                  <summary>{labels.extras}</summary>
                  {availableExtras.map((extra) => {
                    const count = selectedExtras.get(extra.id)?.quantity ?? 0;
                    return (
                      <div className={styles.row} key={extra.id}>
                        <span>
                          {extra.name} · {formatRupees(extra.pricePaise)} ·{" "}
                          {count}
                        </span>
                        <button
                          type="button"
                          disabled={pending || count === 0}
                          aria-label={`${labels.decrease} · ${extra.name}`}
                          onClick={() =>
                            editExtra(item.dishId, extra.id, count - 1)
                          }
                        >
                          −
                        </button>
                        <button
                          type="button"
                          disabled={pending || count >= 24}
                          aria-label={`${labels.increase} · ${extra.name}`}
                          onClick={() =>
                            editExtra(item.dishId, extra.id, count + 1)
                          }
                        >
                          +
                        </button>
                      </div>
                    );
                  })}
                </details>
              )}
              {item.extras
                .filter((extra) => !extra.available)
                .map((extra) => (
                  <button
                    key={extra.extraId}
                    type="button"
                    disabled={pending}
                    onClick={() => editExtra(item.dishId, extra.extraId, 0)}
                  >
                    {labels.remove} · {extra.name ?? labels.removed}
                  </button>
                ))}
            </>
          );
        }}
      />
      <QuoteTotal list={list} />
      {list.pairingDishIds.length > 0 && (
        <section>
          <h2>{labels.pairs}</h2>
          <div className={styles.row}>
            {list.pairingDishIds.map((id) => (
              <button
                type="button"
                key={id}
                disabled={pending || list.items.length >= 24}
                onClick={() => editDish(id, 1)}
              >
                + {choices.get(id)?.name}
              </button>
            ))}
          </div>
        </section>
      )}
      {remaining.length > 0 && (
        <form
          className={styles.row}
          onSubmit={(event) => {
            event.preventDefault();
            if (
              !pickedDish ||
              saved.has(pickedDish) ||
              !choices.has(pickedDish)
            )
              return;
            editDish(pickedDish, 1);
            setPickedDish("");
          }}
        >
          <select
            aria-label={labels.choose}
            value={pickedDish}
            disabled={pending}
            onChange={(event) => setPickedDish(event.target.value)}
          >
            <option value="">{labels.choose}</option>
            {remaining.map(({ dishId, name, pricePaise }) => (
              <option key={dishId} value={dishId}>
                {name} · {formatRupees(pricePaise)}
              </option>
            ))}
          </select>
          <button disabled={pending || !pickedDish || list.items.length >= 24}>
            {labels.add}
          </button>
        </form>
      )}
      {list.canShareKitchenConfirmation && (
        <label className={styles.confirmation}>
          <input
            type="checkbox"
            checked={list.kitchenConfirmation}
            disabled={pending}
            onChange={(event) => save(pickedItems(list), event.target.checked)}
          />
          {labels.share}
        </label>
      )}
      {(list.items.length > 0 || list.kitchenConfirmation) && (
        <a
          className={styles.primary}
          href={`/menu/${code}/shortlist/waiter?locale=${language}`}
        >
          {labels.waiter}
        </a>
      )}
      {list.items.length > 0 && (
        <fieldset className={styles.feedback} disabled={pending}>
          <legend>{labels.feedback}</legend>
          {[true, false].map((helpful) => (
            <button
              type="button"
              key={String(helpful)}
              aria-pressed={list.feedback === helpful}
              onClick={() =>
                run(async () => {
                  const result = await leaveFeedback(code, helpful);
                  if (result.status >= 300) return report(result.status);
                  setList({ ...list, feedback: helpful });
                  setMessage(labels.thanks);
                })
              }
            >
              {helpful ? labels.yes : labels.no}
            </button>
          ))}
        </fieldset>
      )}
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          run(async () => {
            const result = await endChat(code);
            if (result.status >= 300) return report(result.status);
            setList(null);
            setMessage(labels.expired);
          })
        }
      >
        {labels.end}
      </button>
      <p role="status">{message}</p>
    </section>
  );
}
