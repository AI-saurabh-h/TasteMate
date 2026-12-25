# Phase 17 · POS sales and reconciliation

The restaurant manager can open **POS sales** in the admin area, upload a CSV, reconcile an inclusive date range in India Standard Time, and link POS item IDs to published dishes. The report presents completed sales, refunds, voids, net units, mapping coverage, and the latest POS event and successful import. The report flags data older than 48 hours based on the latest event timestamp.

## Export format

Download the header from the POS sales page. Export a UTF-8 CSV with the following columns, up to 5,000 events and 512 KB per file.

| Column | Value |
| --- | --- |
| `outlet_id` | Copy the outlet ID from the POS sales page. |
| `event_id` | Stable ID for each completed line, refund, or void. Reuse it when exporting the same event again. |
| `order_id` and `line_id` | Stable POS IDs for the order and its line. Use the original pair on adjustments. |
| `pos_item_id` | Stable item or variant ID. Multiple POS IDs can map to one TasteMate dish. |
| `status` | `completed`, `refund`, or `void`. |
| `occurred_at` | The event time with an explicit offset or UTC, such as `2026-12-15T00:15:00+05:30`. |
| `quantity` and `amount_paise` | Nonnegative integers. Use a positive quantity on completed lines. Enter adjustment amounts as positive reductions. A refund can adjust amount, quantity, or both. A void reverses the remaining line. |

Use only transaction and item IDs in the ID columns. The importer accepts only the template columns, and the queue carries a job ID and tenant ID. After reconciliation the database clears the processed batch payload and retains the accepted event ledger and import result.

## Accounting and retries

- Reconciliation uses the event date in India Standard Time. A refund issued in a later period reduces that later period. The report can therefore show negative net sales in a period with refunds and few completed sales.
- An exact repeat of an event counts once. Reused event IDs with changed details, mismatched items, missing completed lines, excess adjustments, and multiple completions or voids reject the batch atomically. Review the error, correct the export, and upload it again. A refund can be imported with its completed line or after that line has been accepted.
- Unmapped events are included in outlet totals. Map an item to a published dish, or choose **Unmapped** to clear its mapping. Changing a mapping updates the classification of historical events for that POS item without changing sales amounts.
- A queued import can be redelivered with **Retry delivery** when the worker or queue is available. A repeated delivery uses the same batch and creates no additional sales.

Phase 18 can use the outlet-scoped event ledger and reconciled date ranges for its separate sales reporting.

## Local verification

A phone-sized Chromium session signed in as the manager, uploaded a fixture through the web app, and waited for the SQS worker to reconcile it. The report showed ₹425.00 in completed sales, ₹150.00 in refunds, ₹125.00 in voids, and ₹150.00 in net sales. Mapping a POS ID updated the coverage count, replaying the export added zero events, and the upload rejected a foreign outlet ID. The PostgreSQL suite verified atomic rejection of conflicting events, repeated worker delivery, outlet isolation, and the IST midnight boundary.
