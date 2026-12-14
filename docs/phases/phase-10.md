# Phase 10 · Live availability and service windows

**Status: Verified locally for the single-restaurant menu**

Open **Restaurant admin → Dish availability**. Choose **Mark sold out today**
or **Clear sold out** on a published dish. Expand **Serving hours and stock
settings** to keep a dish sold out until manually cleared or set daily
serving hours. Both times are in India Standard Time. Leave both blank
for all-day service. A window may cross midnight.

Availability is attached to a stable dish ID. It updates the published
menu independently of draft changes or publication. A daily sold-out flag
expires at midnight in `Asia/Kolkata`. Serving hours include the opening
minute and exclude the closing minute. Stale concurrent edits receive a
conflict and the restaurant admin can reload before retrying.

The open QR menu checks the live overlay every five seconds and displays
**Sold out** or **Outside serving hours**. If the overlay cannot be verified,
guests can still browse and are directed to ask the staff. The private voice
tester uses the published menu with its current overlay, reports a named
dish's unavailability, and drops an answer if that dish's availability
changes before release. The admin UI covers whole dishes in the current
one-price-per-dish build.

## Verification

The PostgreSQL integration test covered unauthenticated writes, stale
concurrent toggles, immediate guest and voice-source reads at the same
menu version, India-midnight expiry, persistent sold-outs, and overnight
windows. Voice tests verified that sold-out answers omit prices and that a
stock change during speech synthesis invalidates the answer.

In a phone-sized Chromium test, a sold-out change appeared in an already
open guest menu and in a mocked voice turn. Clearing the stock flag removed
the badge. A scheduled window blocked the dish, and a simulated availability
outage showed the staff-check notice while keeping the menu readable.
