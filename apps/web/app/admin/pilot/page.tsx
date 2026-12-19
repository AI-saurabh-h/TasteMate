import Link from "next/link";
import { redirect } from "next/navigation";
import type { components } from "../../../../../packages/contracts/generated/api";
import { apiOrigin } from "../../menu/guest-data";
import styles from "../admin.module.css";
import { sessionToken } from "../session";
import pilot from "./pilot.module.css";
import { ReportMeter } from "../report-meter";
import { DishActivityChart } from "./dish-activity-chart";

type Report = components["schemas"]["PilotReport"];
const clock = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  dateStyle: "medium",
  timeStyle: "short",
});
const number = new Intl.NumberFormat("en-IN");
const emailLabels = {
  none: "No near-cap email has been queued.",
  pending: "Near-cap email is queued.",
  sending: "Near-cap email delivery was attempted.",
  sent: "Near-cap email was sent.",
  simulated: "Near-cap email delivery was simulated.",
  unconfirmed: "Near-cap email delivery could not be confirmed.",
};
const voiceLabels = {
  platform_paused: "Paused by the platform",
  outlet_paused: "Paused for this restaurant",
  outside_hours: "Outside voice hours",
  enabled: "Available",
};

function asOf(value: string | null) {
  return value ? `${clock.format(new Date(value))} IST` : "None yet";
}

function money(value: string) {
  const paise = BigInt(value);
  const magnitude = paise < 0n ? -paise : paise;
  return `${paise < 0n ? "−" : ""}₹${number.format(magnitude / 100n)}.${String(magnitude % 100n).padStart(2, "0")}`;
}

function nextAction(report: Report) {
  if (!report.menu.qrReady)
    return { href: "/admin/menu-qr", text: "Set up the guest menu QR" };
  if (report.menu.unavailableDishes)
    return {
      href: "/admin/menu-availability",
      text: "Review dishes that guests cannot order right now",
    };
  if (report.voice.allowance !== "normal")
    return {
      href: "/admin/voice-policy",
      text: "Review the voice allowance and hours",
    };
  if (report.sales.freshness !== "current")
    return { href: "/admin/sales", text: "Import a recent POS export" };
  if (report.sales.totals.unmappedEvents)
    return { href: "/admin/sales", text: "Map POS items to published dishes" };
  return { href: "/admin/menu-qr", text: "Print QR cards for the tables" };
}

function Summary({ report }: { report: Report }) {
  const action = nextAction(report);
  const hasSales =
    report.sales.totals.mappedEvents + report.sales.totals.unmappedEvents > 0;
  const votes = report.activity.helpful + report.activity.unhelpful;
  const minutes = (ms: number) => number.format(Math.round(ms / 6000) / 10);
  return (
    <>
      <div className={pilot.period}>
        <p>
          {report.from} through {report.to} IST
        </p>
        <p className={pilot.muted}>Snapshot {asOf(report.asOf)}</p>
      </div>
      <div className={pilot.action}>
        <Link href={action.href}>{action.text}</Link>
      </div>
      <div className={pilot.overview}>
        <section className={pilot.box}>
          <h2>Guest activity</h2>
          <p className={pilot.muted}>
            Latest activity {asOf(report.lastActivityAt)}
          </p>
          <dl className={pilot.metrics}>
            <div>
              <dt>Asked about</dt>
              <dd>{report.activity.asked}</dd>
            </div>
            <div>
              <dt>Recommended</dt>
              <dd>{report.activity.recommended}</dd>
            </div>
            <div>
              <dt>Saved</dt>
              <dd>{report.activity.saved}</dd>
            </div>
          </dl>
          <div className={pilot.barLabel}>
            <span>Helpful votes</span>
            <strong>
              {votes
                ? `${report.activity.helpful} of ${votes}`
                : "No votes yet"}
            </strong>
          </div>
          <ReportMeter value={report.activity.helpful} max={votes} />
        </section>
        <section className={pilot.box}>
          <h2>Recorded POS sales</h2>
          <p>
            {report.sales.freshness === "missing"
              ? "No POS export has been reconciled."
              : report.sales.freshness === "stale"
                ? "POS data is stale."
                : "POS data is current."}
          </p>
          <p className={pilot.muted}>
            Latest POS event {asOf(report.sales.lastEventAt)}
          </p>
          <p className={pilot.muted}>
            Last import {asOf(report.sales.lastImportAt)}
          </p>
          {hasSales ? (
            <dl className={pilot.metrics}>
              <div>
                <dt>Net sales</dt>
                <dd>{money(report.sales.totals.netPaise)}</dd>
              </div>
              <div>
                <dt>Net units</dt>
                <dd>{report.sales.totals.netUnits}</dd>
              </div>
              <div>
                <dt>Unmapped events</dt>
                <dd>{report.sales.totals.unmappedEvents}</dd>
              </div>
            </dl>
          ) : (
            <p>No sales events in this period.</p>
          )}
          <a href="/admin/sales">Reconcile POS sales</a>
        </section>
        <section className={pilot.box}>
          <h2>Outlet health</h2>
          <dl>
            <dt>Guest QR</dt>
            <dd>{report.menu.qrReady ? "Ready" : "Setup needed"}</dd>
            <dt>Published menu</dt>
            <dd>{asOf(report.menu.publishedAt)}</dd>
            <dt>Unavailable dishes</dt>
            <dd>{report.menu.unavailableDishes ?? "Unknown"}</dd>
          </dl>
          <a href="/admin/menu-availability">Manage dish availability</a>
        </section>
        <section className={pilot.box}>
          <h2>Voice allowance</h2>
          <p>{voiceLabels[report.voice.status]}</p>
          <ReportMeter
            value={report.voice.usedMs}
            reserved={report.voice.reservedMs}
            max={report.voice.monthlyMinutes * 60_000}
          />
          <p>
            {minutes(report.voice.usedMs)} min used ·{" "}
            {minutes(report.voice.reservedMs)} min reserved ·{" "}
            {report.voice.monthlyMinutes} min monthly
          </p>
          {report.voice.allowance !== "normal" && (
            <p role="status">
              {report.voice.allowance === "at_cap"
                ? "The monthly allowance is fully allocated."
                : "Usage and reservations are near the monthly cap."}
            </p>
          )}
          <p>{emailLabels[report.voice.email]}</p>
          <a href="/admin/voice-policy">Guest voice settings</a>
        </section>
      </div>
      <DishActivityChart
        dishes={report.dishes.map(
          ({ dishId, name, asked, recommended, saved }) => ({
            dishId,
            name,
            asked,
            recommended,
            saved,
          }),
        )}
      />
      <section className={pilot.section} aria-labelledby="dish-totals-title">
        <h2 id="dish-totals-title">Dish breakdown</h2>
        {report.dishes.length ? (
          <div className={pilot.table}>
            <table>
              <thead>
                <tr>
                  <th>Dish</th>
                  <th>Asked about</th>
                  <th>Recommended</th>
                  <th>Saved</th>
                  <th>POS net units</th>
                </tr>
              </thead>
              <tbody>
                {report.dishes.map((dish) => (
                  <tr key={dish.dishId}>
                    <th scope="row">{dish.name}</th>
                    <td>{dish.asked}</td>
                    <td>{dish.recommended}</td>
                    <td>{dish.saved}</td>
                    <td>{dish.netUnits ?? "No mapped data"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p>No dish activity or mapped sales this week.</p>
        )}
      </section>
      <section
        className={pilot.section}
        aria-labelledby="staff-materials-title"
      >
        <h2 id="staff-materials-title">Staff and guest materials</h2>
        <p>
          <a href="/admin/menu-qr">Printable QR card and staff script</a>
        </p>
        <p>
          <Link href="/help/mr" lang="mr">
            मराठी मदत
          </Link>{" "}
          ·{" "}
          <Link href="/help/hi" lang="hi">
            हिन्दी सहायता
          </Link>
        </p>
      </section>
    </>
  );
}

export default async function PilotPage() {
  const token = await sessionToken();
  if (!token) redirect("/admin/login");
  const response = await fetch(new URL("/v1/pilot-report", apiOrigin()), {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  }).catch(() => null);
  if (response?.status === 401) redirect("/admin/login");
  const report: Report | null = response?.ok ? await response.json() : null;
  return (
    <main className={`${styles.shell} ${pilot.shell}`}>
      <section className={`${styles.panel} ${pilot.panel}`}>
        <a href="/admin">Restaurant admin</a>
        <h1>Pilot dashboard</h1>
        {report ? (
          <Summary report={report} />
        ) : (
          <p role="status">The dashboard is temporarily unavailable.</p>
        )}
      </section>
    </main>
  );
}
