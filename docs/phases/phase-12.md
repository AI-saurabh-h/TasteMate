# Phase 12 · Deterministic eligibility, prices and ranking

**Status · Implemented, acceptance testing pending**

NestJS provides `POST /internal/recommendation-candidates` and
`POST /internal/recommendation-check`. Each call needs the configured
workload credential, the guest session token, its QR code and the server's
active turn ID. The API takes the locale and outlet scope from that binding
and reads the current published menu and live stock together. The OpenAPI
contract defines the structured request, ranked groups, checked selections
and failure outcomes.

The candidate call applies explicit diet, ingredient, taste, texture and
serving requirements to each group. Shared items must fit all groups.
Unverified facts cannot satisfy a strict requirement. The engine ranks
eligible options by preferred facts, distance from taste ranges, confirmed
servings and approved pairings. Equal scores use subtotal and stable dish
ID. A candidate quantity indicates what could fit for that group alone.
The recheck applies the budget to the combined selection in integer paise.
The subtotal represents listed menu prices. Tax or other restaurant
charges may apply.

In **Restaurant admin → Dish details → Facts for recommendations**, the
manager can confirm how many people a listed portion serves, vegan or Jain
status, excluded ingredients, included sides, texture for a named
component and pairings. Those facts become eligible after review and
publication. Existing snapshots still work. An optional fact that was
never published stays unknown. A request about allergy or food safety goes
to staff.

A changed menu version or effective availability revision invalidates the
selection. Ineligible or unaffordable selections return no dish cards or
subtotal. Recommendations use each dish's single listed price.

## Deferred verification

The policy fixtures cover a two-person vegetarian budget, mixed groups,
component-specific texture with thick gravy, unrated taste, and stale menu
or stock. Run the ranking suite and exercise both internal routes against
an active guest turn before closing the phase.

```sh
pnpm --filter @tastemate/api exec jest --runInBand ranking
```
