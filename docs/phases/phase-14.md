# Phase 14 · Shortlist, waiter view and feedback

**Status · Implemented, acceptance testing pending**

Diners can open **Shortlist** from the QR menu or save a checked
recommendation from **Menu chat**. They can change quantities, add or
remove paid extras, and add an available kitchen-approved pairing.
Starting a shortlist from the menu uses the same four-hour anonymous
session as chat. It starts with review retention off.

Managers can enter **Paid extras** under **Dish details → Facts for
recommendations**. Each line uses the format `Extra chutney | 20.00`.
The kitchen confirms included sides separately. The usual review and
publication flow makes both available to diners. A dish still has one
listed price.

**Show the waiter** opens a large-type view on the diner's phone. The
API rechecks the current published menu and availability before displaying
it. The view also refreshes while open. A changed price is marked and
the subtotal uses the new price. Sold-out or removed selections stay
marked and contribute nothing to the subtotal. The subtotal uses
listed menu prices for available items and separately priced extras.
Guests confirm additional charges with the restaurant.

The waiter view defaults to Marathi. Set `OUTLET_WAITER_LOCALE` in the
API environment to `mr`, `hi`, or `en`. The view uses approved dish
translations when available and the published source names otherwise.
Staff place orders using their normal restaurant workflow.

After a chat safety handoff, the diner may explicitly choose to show
**Check with the kitchen before ordering**. The waiter sees only that
generic note and the selected items. The saved list, note and optional
yes/no usefulness feedback expire with the guest session or clear when
the diner ends it. Saves are revision-checked so a stale tab cannot
overwrite a newer shortlist.

## Deferred verification

- Open a published QR menu signed out and start a shortlist. Save a dish
  and a pairing, change quantities, and confirm that only the paid extra
  increases the subtotal.
- Publish a price change and mark a saved dish sold out. Open the waiter
  view and check the new price, subtotal and availability notice.
- Trigger a staff handoff in the gated chat. Open the waiter view before
  and after choosing to show the kitchen note. Check the outlet language
  on a small phone. Verify that the note clears when the session ends.
- Submit optional feedback, try conflicting saves in two tabs, and confirm
  another guest session cannot read or change the shortlist.

```sh
pnpm --filter @tastemate/api exec jest --runInBand shortlist
GUEST_REDIS_TEST_URL=redis://127.0.0.1:6379/15 pnpm --filter @tastemate/api exec jest --runInBand session.store
```
