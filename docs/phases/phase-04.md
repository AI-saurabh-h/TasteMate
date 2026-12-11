# Phase 04 · Catalogue and chain ownership

**Status: Closed · Verified locally**

Sign in at `/admin/login`, then choose **Edit menu draft** at `/admin`.
The editor supports categories, dishes, variants, add-ons, outlet prices,
and clearing overrides to use the current chain price. The admin sees
the draft for the outlet assigned to their account.
[Phase 04 roadmap](../ai-better-implementation-roadmap.html#phase-04)

## Draft behavior

- A tenant can keep one chain master draft and each outlet can keep its own
  draft. Independent outlets can keep their complete catalogue locally.
- Categories, dishes, variants, and add-ons have stable IDs in the draft.
  Prices are nonnegative integer paise. The preview reports whether a price
  comes from the master, an outlet override, or an outlet-local item.
- A manager may edit their assigned outlet draft. Only a tenant owner in a
  tenant-wide scope can edit or approve the master. Draft reads and writes
  use the Phase 03 transaction context and PostgreSQL row-level security.
- Clearing an override restores the current master price. Edits require the
  expected draft revision to prevent overwriting a concurrent change. Master
  approval records the revision approved and does not publish it.
- A master edit is checked against every outlet draft before it is saved.
  For example, removing a master category referenced by an outlet dish
  is rejected. Outlet and master saves are serialized per tenant to keep
  those checks consistent.
- `GET` and `PUT /v1/catalogue/outlet-draft` take their scope from the
  session. A save checks both the outlet and master revisions. The editor
  keeps unsaved entries visible after a conflict and offers to reload.
- Tenant-owner master approval is an internal store operation. The public
  outlet login grants only outlet edit access.

## Local verification

The [PostgreSQL isolation suite](phase-03.md#verify-isolation) passed all
seven tests against PostgreSQL 16. It covered outlet inheritance, override
clearing, invalid master changes, revision conflicts, invalid paise values,
cross-outlet writes and rejected requests after sign-out.

In headless Chromium at a 390 px viewport, the built web app signed in,
created a category, dish, variant and add-on, saved and reloaded an outlet
price override, then cleared it and reloaded the inherited price.
The OpenAPI compatibility check passed against the previous commit.
