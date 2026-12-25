# Phase 18 · Dashboard, usage alerts and adoption

Status · Software verified locally. Restaurant manager acceptance pending.

## Weekly summary

Sign in to Restaurant admin and open **Pilot dashboard** at `/admin/pilot`. The report covers today and the previous six calendar days in Asia/Kolkata. It shows the report generation time, latest guest activity, latest POS event, and last successful POS import. The manager sees their own outlet's report.

| Measure | What it counts |
| --- | --- |
| Asked about | A dish matched to a named lookup or named pairing request, at most once per turn. |
| Recommended | Each distinct dish in the checked recommendation, excluding the dish used for a named lookup or pairing anchor. |
| Saved | A dish newly added to a shortlist. Editing a saved quantity adds nothing to the count. Removing and adding it again counts as a new save. |
| Helpful votes | Helpful votes out of all first votes. Each guest session contributes at most one vote to the dashboard. |
| Recorded POS sales | Net amounts and units from imported sales, refunds, and voids. Dish rows show net units once a POS item is mapped. Missing or stale data is labelled separately. |

The guest activity table contains an opaque occurrence ID, time, event category, and the published dish ID and name where applicable. It stores no messages, transcripts, audio, guest session tokens, or order IDs. Manager voice preview traffic and mock voice turns are excluded. Guest activity collection starts after migration. The dashboard can suggest issuing a QR, checking availability, reviewing voice allowances, or reconciling sales.

## Allowance notices

The dashboard warns when billed and reserved voice usage together reach 80% of the monthly allocation. The email is queued when **billed** usage reaches 80%, once per outlet per Asia/Kolkata month. The worker claims one delivery attempt for that outlet and month. When delivery can't be confirmed, the dashboard shows that state and the worker suppresses retries that could send another email.

Email delivery defaults to `off`. Use `VOICE_ALERT_EMAIL_MODE=mock` with `VOICE_ALERT_EMAIL_OUTLET_ID` for a local simulation. To enable actual delivery, set the mode to `ses` and configure the outlet ID, `VOICE_ALERT_EMAIL_FROM`, `VOICE_ALERT_EMAIL_TO`, and AWS SES credentials with permission to send for the configured identity. WhatsApp alerts remain staged for separate opt-in approval. [Implementation roadmap](../ai-better-implementation-roadmap.html#phase-18)

## Pilot materials

**Menu QR** contains the printable card and a short script staff can use in English, Marathi, or Hindi. Guests can use the Marathi and Hindi help links on the localized menu. [Implementation roadmap](../ai-better-implementation-roadmap.html#phase-18)

## Verification and acceptance

- PostgreSQL tests checked that only published dishes contribute to reporting, a replay stays a single occurrence, another outlet cannot read the counts, and only the worker can claim an alert. Concurrent claims returned a single result.
- A phone-sized Chromium test used the API, web app, AI service in rules mode, Postgres, Redis, and the SQS worker. One lookup, recommendation, save, and helpful vote appeared as expected. The dashboard showed missing POS data before import, then showed two net units and ₹270.00 from a mapped POS export while guest counts stayed the same.
- The browser marked a dish sold out, checked the dashboard's availability action, and opened the printable QR kit and both help pages. The worker used mock email delivery.

For the manual gate, give the restaurant manager the dashboard without a walkthrough. Record whether they correctly distinguish guest interest from recorded sales, identify an actionable finding, and mark a dish sold out. Live SES delivery and the manager's unassisted check were outside the local test.
