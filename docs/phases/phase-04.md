# Phase 04 · Catalogue and chain ownership

**Status: In progress**

The backend draft store is in place. Phase 03 provides the outlet admin
session. The remaining work is to use that verified scope in authenticated
catalogue endpoints and connect the manager's phone create/edit flow.
Tenant-wide master approval stays outside the outlet admin's permissions.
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
- Review category and item removal across existing outlet drafts before
  exposing destructive edits in the staff UI.

## Verify locally

Run the migration and PostgreSQL suite against a disposable database with the
commands in [Phase 03](phase-03.md#verify-isolation). The suite covers
an independent outlet and two outlets in one chain. It checks inheritance,
explicit override clearing, stale revisions, and unauthorized edits.

The local PostgreSQL 16 run applied both identity and catalogue migrations
and passed all five integration tests. After a master change from ₹100 to
₹120, the overridden outlet stayed at ₹95, the second chain outlet inherited
₹120, and the independent outlet stayed at ₹100. Clearing the override
restored ₹120 at the first outlet. The suite rejected unauthorized writes,
a stale revision, and master approval from an outlet-scoped manager.
