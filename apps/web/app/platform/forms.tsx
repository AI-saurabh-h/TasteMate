"use client";

import { useActionState } from "react";
import type { components } from "../../../../packages/contracts/generated/api";
import { createPlan, onboardRestaurant, saveSubscription } from "./actions";
import styles from "./platform.module.css";

type Schemas = components["schemas"];

function Notice({ error, saved }: { error?: string; saved?: string }) {
  if (error)
    return (
      <p className={styles.error} role="alert">
        {error}
      </p>
    );
  if (saved) return <p role="status">{saved}</p>;
  return null;
}

export function OnboardingForm() {
  const [state, action, pending] = useActionState(onboardRestaurant, {});
  return (
    <form className={styles.form} action={action}>
      <label>
        Restaurant name
        <input name="name" required maxLength={120} />
      </label>
      <label>
        Manager login ID
        <input
          name="username"
          autoCapitalize="none"
          required
          minLength={3}
          maxLength={64}
        />
      </label>
      <label>
        Manager password
        <input
          name="password"
          type="password"
          autoComplete="new-password"
          required
          minLength={12}
          maxLength={256}
        />
      </label>
      <button disabled={pending}>
        {pending ? "Creating…" : "Create restaurant"}
      </button>
      <Notice {...state} />
    </form>
  );
}

export function PlanForm() {
  const [state, action, pending] = useActionState(createPlan, {});
  return (
    <form className={styles.form} action={action}>
      <label>
        Plan name
        <input name="name" required maxLength={80} />
      </label>
      <label>
        Monthly AI tokens
        <input
          name="monthlyTokenLimit"
          type="number"
          required
          min={0}
          max={1000000000}
          step={1}
          defaultValue={100000}
        />
      </label>
      <button disabled={pending}>
        {pending ? "Creating…" : "Create plan"}
      </button>
      <Notice {...state} />
    </form>
  );
}

export function SubscriptionForm({
  restaurant,
  plans,
}: {
  restaurant: Schemas["PlatformRestaurant"];
  plans: Schemas["PlatformPlan"][];
}) {
  const [state, action, pending] = useActionState(saveSubscription, {});
  const planField = `plan-${restaurant.id}`;
  const accessField = `access-${restaurant.id}`;
  return (
    <form
      className={styles.form}
      action={action}
      aria-label={`Subscription for ${restaurant.name}`}
    >
      <input type="hidden" name="outlet" value={restaurant.id} />
      <input type="hidden" name="revision" value={restaurant.revision} />
      <div className={styles.field}>
        <label htmlFor={planField}>Plan</label>
        <select
          key={restaurant.revision}
          id={planField}
          name="planId"
          defaultValue={restaurant.planId ?? ""}
        >
          <option value="">No plan assigned</option>
          {plans.map((plan) => (
            <option key={plan.id} value={plan.id}>
              {plan.name} · {plan.monthlyTokenLimit.toLocaleString("en-IN")}{" "}
              tokens
            </option>
          ))}
        </select>
      </div>
      <div className={styles.field}>
        <label htmlFor={accessField}>Platform AI access</label>
        <select
          key={restaurant.revision}
          id={accessField}
          name="aiAccess"
          defaultValue={restaurant.aiPaused ? "paused" : "allowed"}
        >
          <option value="allowed">Allowed</option>
          <option value="paused">Paused · browse only</option>
        </select>
      </div>
      <button disabled={pending}>
        {pending ? "Saving…" : "Save subscription"}
      </button>
      <Notice {...state} />
    </form>
  );
}
