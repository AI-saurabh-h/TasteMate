import type { components } from "../../../../packages/contracts/generated/api";
import { signOut } from "./actions";
import { OnboardingForm, PlanForm, SubscriptionForm } from "./forms";
import { platformRequest } from "./request";
import styles from "./platform.module.css";

const time = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  dateStyle: "medium",
  timeStyle: "short",
});
const minutes = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });
const tokens = new Intl.NumberFormat("en-IN");

function auditDescription(event: components["schemas"]["PlatformAuditEvent"]) {
  switch (event.action) {
    case "restaurant_created":
      return `Created ${event.restaurantName} for manager ${event.details.managerLogin}`;
    case "plan_created":
      return `Created plan ${event.details.planName}`;
    case "subscription_changed":
      return `${event.restaurantName} · ${event.details.previousPlan ?? "No plan"} → ${event.details.planName ?? "No plan"} · AI ${event.details.aiPaused ? "paused" : "allowed"}`;
  }
}

export default async function PlatformPage() {
  const response = await platformRequest();
  const consoleData: components["schemas"]["PlatformConsole"] | null =
    response?.ok ? await response.json() : null;

  return (
    <main className={styles.shell}>
      <header className={styles.header}>
        <div>
          <h1>TasteMate platform</h1>
          {consoleData && <p>Signed in as {consoleData.username}</p>}
        </div>
        <form action={signOut}>
          <button>Sign out</button>
        </form>
      </header>
      {!consoleData ? (
        <p role="status">The platform console is temporarily unavailable.</p>
      ) : (
        <>
          <div className={styles.setup}>
            <section className={styles.panel}>
              <h2>Onboard a restaurant</h2>
              <OnboardingForm />
            </section>
            <section className={styles.panel}>
              <h2>Subscription plans</h2>
              <PlanForm />
              {consoleData.plans.length > 0 && (
                <ul className={styles.plans}>
                  {consoleData.plans.map((plan) => (
                    <li key={plan.id}>
                      {plan.name} · {tokens.format(plan.monthlyTokenLimit)}{" "}
                      tokens/month
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
          <section aria-labelledby="restaurants" className={styles.section}>
            <h2 id="restaurants">Restaurants</h2>
            {consoleData.restaurants.length ? (
              <div className={styles.restaurants}>
                {consoleData.restaurants.map((restaurant) => (
                  <article className={styles.panel} key={restaurant.id}>
                    <h3>{restaurant.name}</h3>
                    <dl className={styles.details}>
                      <div>
                        <dt>Manager</dt>
                        <dd>{restaurant.managerLogin ?? "No login"}</dd>
                      </div>
                      <div>
                        <dt>Pilot billing</dt>
                        <dd>{restaurant.billingState ?? "No record"}</dd>
                      </div>
                      <div>
                        <dt>Voice used this month</dt>
                        <dd>
                          {minutes.format(restaurant.voiceUsedMs / 60_000)} min
                        </dd>
                      </div>
                      <div>
                        <dt>AI tokens used this month</dt>
                        <dd>
                          {tokens.format(
                            restaurant.tokenUsage.textTokens +
                              restaurant.tokenUsage.voiceTokens,
                          )}{" "}
                          / {tokens.format(restaurant.tokenUsage.limit)}
                        </dd>
                      </div>
                    </dl>
                    <SubscriptionForm
                      restaurant={restaurant}
                      plans={consoleData.plans}
                    />
                  </article>
                ))}
              </div>
            ) : (
              <p>No restaurants have been added.</p>
            )}
          </section>
          <section aria-labelledby="activity" className={styles.section}>
            <h2 id="activity">Recent operator activity</h2>
            {consoleData.audit.length ? (
              <ul className={styles.audit}>
                {consoleData.audit.map((event) => (
                  <li key={event.id}>
                    <strong>{auditDescription(event)}</strong>
                    <span>
                      {event.username} ·{" "}
                      <time dateTime={event.createdAt}>
                        {time.format(new Date(event.createdAt))} IST
                      </time>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p>No changes have been recorded.</p>
            )}
          </section>
        </>
      )}
    </main>
  );
}
