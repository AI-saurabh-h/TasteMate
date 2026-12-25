import styles from "../admin.module.css";
import { ReportMeter } from "../report-meter";
import { retrySales, saveSalesMapping, uploadSales } from "./actions";
import { RefreshSales, SalesForm } from "./form";
import { salesError, salesRequest, type SalesReport } from "./request";
import salesStyles from "./sales.module.css";

const wholeRupees = new Intl.NumberFormat("en-IN");
const localTime = new Intl.DateTimeFormat("en-IN", {
  timeZone: "Asia/Kolkata",
  dateStyle: "medium",
  timeStyle: "short",
});

function rupees(amount: string) {
  const paise = BigInt(amount);
  const absolute = paise < 0n ? -paise : paise;
  return `${paise < 0n ? "−" : ""}₹${wholeRupees.format(absolute / 100n)}.${String(absolute % 100n).padStart(2, "0")}`;
}

function dateTime(value: string | null) {
  return value ? `${localTime.format(new Date(value))} IST` : "None yet";
}

export default async function SalesPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string | string[]; to?: string | string[] }>;
}) {
  const { from, to } = await searchParams;
  const params = new URLSearchParams();
  if (typeof from === "string" && from) params.set("from", from);
  if (typeof to === "string" && to) params.set("to", to);
  const response = await salesRequest(`?${params}`);
  const report: SalesReport | null = response?.ok
    ? await response.json()
    : null;
  return (
    <main className={styles.shell}>
      <section className={`${styles.panel} ${salesStyles.panel}`}>
        <a href="/admin">Restaurant admin</a>
        <h1>POS sales and reconciliation</h1>
        {report ? (
          <Reconciliation report={report} />
        ) : (
          <>
            <p role="alert">{await salesError(response)}</p>
            <a href="/admin/sales">Open the current period</a>
          </>
        )}
      </section>
    </main>
  );
}

function Reconciliation({ report }: { report: SalesReport }) {
  const { totals } = report;
  const queued = report.imports
    .filter(({ state }) => state === "queued")
    .map(({ id }) => id)
    .join(",");
  const eventCount = totals.mappedEvents + totals.unmappedEvents;
  return (
    <>
      <RefreshSales queued={queued} />
      <h2>Import a POS export</h2>
      <p>
        <a href="/pos-sales-template.csv" download>
          Download the CSV template
        </a>
      </p>
      <p>
        Use this outlet ID on every row <code>{report.outletId}</code>.
      </p>
      <SalesForm action={uploadSales} label="Import CSV">
        <label>
          Sales CSV{" "}
          <input name="file" type="file" accept=".csv,text/csv" required />
        </label>
      </SalesForm>
      <h2>Sales totals</h2>
      <form action="/admin/sales" method="get" className={salesStyles.form}>
        <label>
          From{" "}
          <input type="date" name="from" required defaultValue={report.from} />
        </label>
        <label>
          Through{" "}
          <input type="date" name="to" required defaultValue={report.to} />
        </label>
        <button type="submit">Show period</button>
      </form>
      <p>Dates use India Standard Time.</p>
      <p>
        {report.freshness === "missing"
          ? "No sales data has been imported."
          : report.freshness === "stale"
            ? "Sales data is stale. The latest POS event is more than 48 hours old."
            : "The latest POS event is within the past 48 hours."}
      </p>
      <p>
        Latest POS event {dateTime(report.lastEventAt)} · Last successful import{" "}
        {dateTime(report.lastImportAt)}
      </p>
      {eventCount ? (
        <>
          <dl className={salesStyles.metrics}>
            <div>
              <dt>Net sales</dt>
              <dd>{rupees(totals.netPaise)}</dd>
            </div>
            <div>
              <dt>Completed sales</dt>
              <dd>{rupees(totals.grossPaise)}</dd>
            </div>
            <div>
              <dt>Refunds</dt>
              <dd>
                {rupees(totals.refundedPaise)} ({totals.refundEvents})
              </dd>
            </div>
            <div>
              <dt>Voids</dt>
              <dd>
                {rupees(totals.voidedPaise)} ({totals.voidEvents})
              </dd>
            </div>
            <div>
              <dt>Completed orders</dt>
              <dd>{totals.completedOrders}</dd>
            </div>
            <div>
              <dt>Net units</dt>
              <dd>{totals.netUnits}</dd>
            </div>
          </dl>
          <p>
            {totals.mappedEvents} of {eventCount} events are mapped. Outlet
            totals include {totals.unmappedEvents} unmapped events.
          </p>
          <ReportMeter value={totals.mappedEvents} max={eventCount} />
          <h2>POS items</h2>
          <ul className={salesStyles.items}>
            {report.items.map((item) => (
              <li key={item.posItemId}>
                <h3>{item.posItemId}</h3>
                <p>{item.dishName ?? "Unmapped"}</p>
                <p>
                  Net sales {rupees(item.netPaise)} · Net units {item.netUnits}
                </p>
                {report.dishes.length || item.dishId ? (
                  <SalesForm action={saveSalesMapping} label="Save mapping">
                    <input
                      type="hidden"
                      name="posItemId"
                      value={item.posItemId}
                    />
                    <select
                      aria-label={`Published dish for ${item.posItemId}`}
                      name="dishId"
                      defaultValue={item.dishId ?? ""}
                    >
                      <option value="">Unmapped</option>
                      {item.dishId &&
                        !report.dishes.some(({ id }) => id === item.dishId) && (
                          <option value={item.dishId} disabled>
                            {item.dishName} (archived)
                          </option>
                        )}
                      {report.dishes.map((dish) => (
                        <option key={dish.id} value={dish.id}>
                          {dish.name}
                        </option>
                      ))}
                    </select>
                  </SalesForm>
                ) : (
                  "Publish your menu to map items."
                )}
              </li>
            ))}
          </ul>
        </>
      ) : (
        <p>No sales events in this period.</p>
      )}
      <h2>Recent imports</h2>
      {report.imports.length ? (
        <ul>
          {report.imports.map((job) => (
            <li key={job.id}>
              <p>
                {dateTime(job.createdAt)} ·{" "}
                {job.state === "applied"
                  ? `${job.insertedCount} new, ${job.rowCount - (job.insertedCount ?? 0)} duplicates`
                  : job.state === "failed"
                    ? job.error
                    : "Waiting for the worker"}
              </p>
              {job.state === "queued" && (
                <SalesForm action={retrySales} label="Retry delivery">
                  <input type="hidden" name="id" value={job.id} />
                </SalesForm>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p>No sales files imported yet.</p>
      )}
    </>
  );
}
