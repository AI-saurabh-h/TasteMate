# Phase 19 · Entitlements and manual pilot invoicing

Status · Implemented and verified locally with synthetic invoices and outlet approvals. Paid-pilot activation awaits actual signed terms, billing records, and food-labelling approval.

## Restaurant and operations workflow

The restaurant uses its existing login and opens **Pilot billing**. It can view the current state, expiry, included voice minutes, billed and reserved usage, remaining minutes, and up to 24 recent GST invoice references for its outlet. The finance operator uses a separate database login inheriting `tastemate_billing_operator`. The database records the operator login with each immutable ledger entry. The restaurant login, the worker, and the NestJS application credentials cannot record billing operations.

| State | Guest service |
| --- | --- |
| Trial | The published menu and flagged chat features are available within the recorded trial allowance. |
| Active | Guest features follow their flags, outlet hours and limits, and the purchased voice balance. |
| Grace | Menu browsing and text are available through the configured grace deadline. Voice is unavailable. |
| Suspended | The published QR menu, dish prices, and availability remain accessible. Chat and shortlist interactions are unavailable. Guests can still close sessions and delete review records. |

An enforced installation without a current term starts in browse-only mode. Local development can use the original unmanaged behavior by leaving `PILOT_BILLING_ENFORCED` off for outlets without a ledger. A trial expires on its recorded date. Paid periods run by calendar month in Asia/Kolkata. A paid renewal for the following month overrides the prior cycle's grace. An explicit suspension closes the effective cycle immediately. Unused voice minutes and top-ups expire at the end of their cycle. Reservations and billed time share a wallet and concurrent admissions use the outlet lock.

## Record a paid activation, renewal, or top-up

1. Record the approved pilot price in integer paise, the signed contract reference, and the approved food-labelling decision and evidence reference. When labelling is required, publish a menu under the required-labelling rules before activation.
2. Issue and settle the GST invoice outside TasteMate. Keep the statutory document in the finance system. The ledger records the invoice reference, GSTIN format, INR invoiced and paid amounts. Have finance verify the GSTIN and documents before making an entry.
3. Create a private JSON file with `id` (a new UUID for the operation), `tenantId`, `outletId`, `period` (first day of the IST month), `kind`, and `details`. Run the command below using the dedicated finance connection injected from the environment.
4. Verify the manager's billing page. When retrying an uncertain write, repeat the same file and ID. Exact replays are acknowledged and changed replays or duplicate invoice references are rejected.

```sh
node apps/api/scripts/record-pilot-billing.mjs /secure/path/pilot-operation.json
```

| `kind` | `details` |
| --- | --- |
| `trial` | `minutes`, `endsOn` (exclusive date within the current cycle). |
| `activate` | `minutes`, `invoice`, `gstin`, `currency` (`INR`), `invoicePaise`, `paidPaise`, `planPaise`, `graceDays` (0–14), `contract`, `labelling` (`required_approved` or `exempt_approved`), `labellingEvidence`. Use this same operation for renewal with a new cycle and invoice. |
| `topup` | `minutes` (positive), `invoice`, `gstin`, `currency` (`INR`), `invoicePaise`, `paidPaise`. The active cycle and fully paid invoice are required. |
| `suspend` | Empty object. Use the currently effective period, including a period in grace. |

Pilot commercial terms are supplied by finance per outlet. As a planning example, the product plan models ₹2,499 per month for text and ₹299 for a 100-minute separated-voice add-on. Neither is an approved selling price. [Pricing assumptions](../ai-better-plan.html#sales-economics)

## Local evidence

- PostgreSQL verified trial → active → grace → suspended using IST dates, exact renewal replay, rejected conflicting retries and duplicate invoice references, a settled top-up, entitlement expiry, and database isolation across outlets.
- A phone-sized Chromium session used one test restaurant. The finance CLI recorded a trial, a paid activation and a top-up. The manager saw 15 allocated minutes with two invoice references. Following suspension, the browser could still open the published menu, and the API refused new and previously opened guest interactions while allowing session deletion.
