# Phase 13 · Grounded multilingual text conversation

**Status · Implemented, acceptance testing pending**

Guest text uses a fixed LangGraph turn graph for English, Hindi and Marathi.
The flow checks for allergy and gluten-free cues first, then interprets the
request, asks a clarification or fetches candidates, selects from the
returned IDs, and rechecks the selection with NestJS. Rendered cards take
names, quantities, prices and descriptions from the checked response.
The guest sees a progress indicator while waiting. Cards and menu claims
are released together after recheck and confirmation that the Redis turn
is still active.

The default provider mode uses local parsing for common requests. The
optional Gemini adapter handles structured intent and selection with a
configured model. If composition fails, the optional OpenAI adapter gets
one retry within the turn budget. Rule-based selection can use verified
candidates when composition fails. If no current selection can be
verified, the guest sees a localized clarification or staff prompt.
Published alternate names can resolve a named dish. The existing QR
locale and dish-name approvals govern displayed names.

Chat carries a request for lighter food across short follow-ups. It
prefers a published light-meal label and can show listed calories per
serving when available. For a general party-size request without
confirmed coverage, it can quote checked menu portions and ask the diner
to confirm serving sizes. Explicit requirements for enough servings
still require verified coverage.

Only the turn outcome and bounded preference fields such as diet, budget,
and party size are saved in the existing Redis session. Raw text and
model output stay in transient processing. Closing or expiring the
session removes the saved preferences along with the pending turn.
LangSmith tracing is disabled for the graph. Pinned OpenTelemetry
dependencies support optional export of node durations and outcome
labels to the configured collector.

## Gated setup

For a later fixture test, use a disposable published menu with current
availability, Redis, and the same generated `RECOMMENDATION_WORKLOAD_TOKEN`
in NestJS and FastAPI. Set `TEXT_CHAT_ENABLED=true` in both processes and
set each service's base URL if running on non-default ports. Use
`TEXT_PROVIDER_MODE=rules` for the fixture run. The default guest flag
is OFF and public voice is gated separately.

## Deferred verification

Run the Phase 12 policy suite and the compiled text graph fixtures. Check
English, Hindi and Marathi, meal budgets and mixed diets, unknown IDs,
allergy handoff without a provider call, failed provider selection, a
stock or price change during a turn, and cancellation before release.
Before enabling public text, run the roadmap's 26 seed cases and verify
the end-to-end guest browser path with Redis and the current menu.

```sh
uv run --project services/ai --locked pytest services/ai/test_text_turn.py
```
