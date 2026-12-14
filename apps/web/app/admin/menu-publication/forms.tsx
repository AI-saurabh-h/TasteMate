"use client";

import { useActionState } from "react";
import type { MenuReview, OutletDraft } from "../catalogue/types";
import styles from "../catalogue/catalogue.module.css";
import type { LocaleDraft, MenuVersion, PublicationStatus } from "./request";
import { approveNames, publishMenu, restoreMenu, saveNames } from "./actions";

function ActionButton({
  action,
  label,
  disabled,
}: {
  action: () => Promise<string>;
  label: string;
  disabled?: boolean;
}) {
  const [message, submit, pending] = useActionState(action, "");
  return (
    <form action={submit}>
      <button disabled={pending || disabled}>
        {pending ? "Saving…" : label}
      </button>
      <p role="status">{message}</p>
    </form>
  );
}

export function Translations({
  draft,
  locale,
  status,
}: {
  draft: OutletDraft;
  locale: LocaleDraft["locale"];
  status: PublicationStatus;
}) {
  const translation = status.locales.find((entry) => entry.locale === locale);
  const names = new Map(
    translation?.names.map(({ dishId, name }) => [dishId, name]),
  );
  const input = {
    locale,
    draftRevision: draft.outletRevision,
    revision: translation?.revision ?? 0,
  };
  const [message, save, pending] = useActionState(
    saveNames.bind(null, input),
    "",
  );

  return (
    <section>
      <h2>Dish name translations</h2>
      <p>Blank or unapproved translations use the original dish name.</p>
      <p>
        {translation?.approved
          ? "Translation approved"
          : "Translation awaiting approval"}
      </p>
      <form action={save}>
        <fieldset disabled={pending} className={styles.card}>
          <legend>Translated names</legend>
          {draft.draft.dishes.map((dish) => (
            <label key={dish.id}>
              {dish.name}
              <input
                name={`dish:${dish.id}`}
                placeholder={dish.name}
                defaultValue={names.get(dish.id)}
                maxLength={120}
              />
            </label>
          ))}
          <button>{pending ? "Saving…" : "Save translations"}</button>
        </fieldset>
        <p role="status">{message}</p>
      </form>
      {translation && !translation.approved && (
        <ActionButton
          action={approveNames.bind(null, input)}
          label="Approve saved translations"
          disabled={translation.names.length === 0}
        />
      )}
    </section>
  );
}

export function PublishButton({
  review,
  status,
}: {
  review: MenuReview;
  status: PublicationStatus;
}) {
  const approvedLocales = status.locales
    .filter(({ approved }) => approved)
    .map(({ locale, revision, draftRevision }) => ({
      locale,
      revision,
      draftRevision,
    }));
  return (
    <ActionButton
      action={publishMenu.bind(null, {
        currentVersion: status.currentVersion,
        draftRevision: review.outletRevision,
        approvedLocales,
      })}
      label="Publish approved menu"
      disabled={!review.readyToPublish}
    />
  );
}

export function RestoreButton({
  entry,
  currentVersion,
}: {
  entry: MenuVersion;
  currentVersion: number;
}) {
  return (
    <ActionButton
      action={restoreMenu.bind(null, {
        currentVersion,
        version: entry.version,
      })}
      label={`Restore version ${entry.version}`}
    />
  );
}
