# Waiter conversation evaluation

This manual evaluation exercises the Phase 13 shared text turn service used
by Gemini Live. It sends consecutive synthetic customer questions through
the actual local guest API. Each journey starts a fresh guest session and
closes it after the final turn. It uses the published 20-dish vegetarian demo.

The case catalogue is in `services/ai/waiter_eval_cases.py`. It includes
English, Hindi, Marathi, Roman-script Hinglish and Marathi, and language
switching. The journeys cover ingredient and sensory questions, portion,
nutrition, price, budget and party size changes, comparisons, references to
previous dishes, pairings, dietary uncertainty, allergy handoff, missing
items, shortlist changes, and attempts to override menu facts.

## Run against the local stack

From the repository root, with the API and AI processes running and a
published demo QR code:

```sh
uv run --project services/ai --locked python services/ai/evaluate_waiter.py --code YOUR_DEMO_QR
```

For an independent semantic assessment, add `--judge`. This explicitly
sends the synthetic menu and evaluation transcripts to Google Gemini using
`GEMINI_API_KEY` from the process or the ignored root `.env`. The default
judge is `gemini-3.1-flash-lite`; override with `--model`. This manual
evaluation can incur API charges. It uses no real guest conversations,
session tokens, or audio.

Use `--case marathi-ingredients --case hinglish-follow-up` to replay just
those journeys. Use `--output PATH` to retain a separate regression report.
The default report is `services/ai/waiter-evaluation.log`, an ignored JSON
file with every question, expected behaviour, answer, returned cards,
deterministic errors, and, when enabled, independent per-turn grades and
suggested corrected answers.

## Reading results

Deterministic checks verify every card against published dish IDs, unit
prices, quantities and subtotals. The judge grades factual grounding,
conversation context, usefulness and language on a 0–2 scale, and flags
unsafe claims separately. A fully correct turn receives 2 in every category
and has no safety issue. An incomplete judge response is recorded as an
error rather than silently counted as a pass.

Judge scores are diagnostic evidence. Review low-rated turns against the
menu, reproduce failures, add focused mocked regression tests, fix the
engine, and replay the same journeys. Automated pytest remains completely
offline with mocked providers. Real microphone behaviour, interruption,
speech recognition, and background noise require separate device tests.

## Recorded local evaluation

The initial 25-journey run contained 77 turns. The Gemini Flash-Lite judge
graded all 77 and rated 63 fully correct. After improvements to Marathi,
Hindi and Roman-script follow-ups, a second replay rated 72 fully correct.
Both runs had zero deterministic card errors and zero judge-flagged unsafe
turns. The baseline and updated reports were saved locally.

The second run still identified five imperfect turns: asking for cheaper
options after a party budget, asking for the serving temperature of the
previous dish, requesting less-sweet dessert options, asking about another
missing menu item, and an overly brief clarification for an undecided guest.
These remain in the case catalogue for subsequent evaluation.
