import { redirect } from "next/navigation";
import type { components } from "../../../../../packages/contracts/generated/api";
import { apiOrigin } from "../../menu/guest-data";
import styles from "../admin.module.css";
import { sessionToken } from "../session";
import { ReportMeter } from "../report-meter";
import billing from "./billing.module.css";

const inr = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
});
const minutes = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });
const tokens = new Intl.NumberFormat("en-IN");
const labels = {
  trial: "Trial",
  active: "Active",
  grace: "Grace period · Menu and text available",
  suspended: "Suspended · Menu browsing available",
  unmanaged: "No pilot billing record",
};

export default async function BillingPage() {
  const token = await sessionToken();
  if (!token) redirect("/admin/login");
  const response = await fetch(new URL("/v1/pilot-billing", apiOrigin()), {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  }).catch(() => null);
  if (response?.status === 401) redirect("/admin/login");
  const account: components["schemas"]["PilotBilling"] | null = response?.ok
    ? await response.json()
    : null;
  return (
    <main className={`${styles.shell} ${billing.shell}`}>
      <section className={`${styles.panel} ${billing.panel}`}>
        <a href="/admin">Restaurant admin</a>
        <h1>Pilot billing</h1>
        {account ? (
          <>
            <div className={billing.account}>
              <strong>{labels[account.state]}</strong>
              <p>
                {account.planName
                  ? `TasteMate plan · ${account.planName}`
                  : "No TasteMate plan assigned"}
              </p>
              {account.aiPaused && (
                <p>
                  AI access is paused by TasteMate. Guests can still browse your
                  menu.
                </p>
              )}
              {account.endsOn && (
                <p>Allowance expires at 00:00 IST on {account.endsOn}.</p>
              )}
              {account.state === "grace" && (
                <p>Grace ends at 00:00 IST on {account.graceUntil}.</p>
              )}
            </div>
            <section className={billing.balance}>
              <h2>AI tokens this month</h2>
              <ReportMeter
                value={
                  account.tokenUsage.textTokens + account.tokenUsage.voiceTokens
                }
                reserved={account.tokenUsage.reservedTokens}
                max={account.tokenUsage.limit}
              />
              <dl className={billing.metrics}>
                <div>
                  <dt>Allowance</dt>
                  <dd>{tokens.format(account.tokenUsage.limit)}</dd>
                </div>
                <div>
                  <dt>Text</dt>
                  <dd>{tokens.format(account.tokenUsage.textTokens)}</dd>
                </div>
                <div>
                  <dt>Voice</dt>
                  <dd>{tokens.format(account.tokenUsage.voiceTokens)}</dd>
                </div>
                <div>
                  <dt>Reserved</dt>
                  <dd>{tokens.format(account.tokenUsage.reservedTokens)}</dd>
                </div>
              </dl>
              {account.tokenUsage.estimatedTokens > 0 && (
                <p>
                  {tokens.format(account.tokenUsage.estimatedTokens)} used
                  tokens were estimated from reservations.
                </p>
              )}
            </section>
            <section className={billing.balance}>
              <h2>Voice balance this month</h2>
              <ReportMeter
                value={account.usedMs}
                reserved={account.reservedMs}
                max={account.monthlyMinutes * 60_000}
              />
              <dl className={billing.metrics}>
                <div>
                  <dt>Allocated</dt>
                  <dd>{account.monthlyMinutes} min</dd>
                </div>
                <div>
                  <dt>Used</dt>
                  <dd>{minutes.format(account.usedMs / 60_000)} min</dd>
                </div>
                <div>
                  <dt>Reserved</dt>
                  <dd>{minutes.format(account.reservedMs / 60_000)} min</dd>
                </div>
                <div>
                  <dt>Remaining</dt>
                  <dd>
                    {minutes.format(
                      Math.max(
                        0,
                        account.monthlyMinutes -
                          (account.usedMs + account.reservedMs) / 60_000,
                      ),
                    )}{" "}
                    min
                  </dd>
                </div>
              </dl>
            </section>
            <h2>GST invoice references</h2>
            {account.invoices.length ? (
              <ul className={billing.invoices}>
                {account.invoices.map((invoice) => (
                  <li key={invoice.reference}>
                    <strong>{invoice.reference}</strong> ·{" "}
                    {invoice.kind === "topup" ? "Voice top-up" : "Pilot plan"} ·{" "}
                    {invoice.period}
                    <br />
                    GSTIN {invoice.gstin}
                    <br />
                    {inr.format(invoice.invoicePaise / 100)} invoiced ·{" "}
                    {inr.format(
                      (invoice.invoicePaise - invoice.paidPaise) / 100,
                    )}{" "}
                    outstanding
                  </li>
                ))}
              </ul>
            ) : (
              <p>No invoices recorded.</p>
            )}
          </>
        ) : (
          <p role="status">Pilot billing is temporarily unavailable.</p>
        )}
      </section>
    </main>
  );
}
