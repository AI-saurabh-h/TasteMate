# TasteMate AI architecture, retrieval and response accuracy analysis

- **Date:** 30 December 2026
- **Branch:** `feature/gemini-live`, HEAD `ec7edef`, plus uncommitted changes (the "working tree")
- **Status:** analysis and plan for review. No application code was changed.
- **Companion document:** [how the current system works](TASTEMATE_CURRENT_ARCHITECTURE.md)
- **Delivery order:** the [accuracy roadmap](TASTEMATE_ACCURACY_ROADMAP.md) groups the items in section 11 into phases A1 to A6 and takes precedence on order.
- **Line numbers** refer to the working tree on this date.

---

## 1. Executive summary

**The failure is reproduced exactly, and an LLM did not cause it.** On the committed code, asking "Recommend a main course" and then "What do you have which doesn't contain paneer?" returns the reported reply word for word: Palak Paneer at ₹250, then Paneer Butter Masala at ₹270. The text engine runs in `TEXT_PROVIDER_MODE=rules`, so no model takes part in choosing dishes.

**Root cause:** the search layer treats any ingredient word in a question as something the guest *wants*. "Paneer" was found, the "doesn't contain" was lost, and the search kept only the paneer dishes. The final recheck then approved them, because the request it was given never mentioned an exclusion.

**The current uncommitted patch does not fix the problem.** It recognises one phrasing family ("doesn't/don't have/contain/include X") and only the first ingredient after it.

| 98 scripted turns against the live app | HEAD | Working tree |
|---|---|---|
| Exclusion requests answered correctly (46 turns) | 1 | 10 |
| Exclusion requests that recommended a forbidden dish | 24 | **21** |
| Exclusion requests with no useful answer | 21 | 15 |
| All turns correct | 32 | 40 |

"Anything but paneer", "I don't like paneer", "paneer-free", "other than paneer" and "doesnt contain paneer" (no apostrophe) all still recommend paneer. The scenarios were chosen to stress the system, so these are not estimates of the error rate in real traffic.

**Safety gap:** "I react badly to milk. Suggest something" recommends Rasgulla and Gulab Jamun, both made from milk. "Wheat gives me hives" recommends Naan. The allergy gate only knows certain keywords.

**Is the architecture fundamentally right?** The skeleton is right, and the understanding layer is wrong.

- **Keep:** NestJS as the authority on menu facts, the final recheck, replies built from checked data, and no vector database. Across all 98 turns there were no invented dishes and no mismatch between English replies and cards.
- **Replace:** the way constraints are understood. They are spread over dozens of regular expressions, have no representation for "exclude", are dropped silently when not understood, and are forgotten on the next turn.

**Turning on the LLM would not fix it.** With a simulated *perfect* model response, "Anything but paneer" still returned paneer. The model's output format has no field for an exclusion, and the keyword index overrides the model.

**Recommendation:** make constraints typed data that is extracted once, stored in session memory, and enforced in NestJS for both ranking and recheck. Add one fail-safe rule: *if a negation is present and we cannot tell what it applies to, never recommend dishes containing the ingredients mentioned.* No new framework, model or database is needed.

### Decisions needed from you

1. **What should "without paneer" return?** Menus list *key* ingredients, and your product plan says an omission proves nothing. I recommend offering dishes where paneer is not listed, worded honestly ("paneer isn't among its listed ingredients"), and always sending allergies and intolerances to the kitchen. The alternative is to require kitchen confirmation for every exclusion. No dish has that data today, so every such request would return nothing.
2. **What should happen to the uncommitted patch?** I recommend not merging it as is. It fixes the reported phrase but adds two regressions (section 4.4).
3. **Should the LLM be on for text turns?** I recommend leaving it off until P0 is complete, then using it only for questions the deterministic parser cannot fully account for.

---

## 2. Existing architecture

```mermaid
flowchart TD
  subgraph Browser
    MIC[Mic] --> VAD["speech-gate.ts<br/>energy gate"]
    TYPE[Typed question]
    UI["shell.tsx<br/>reply + cards"]
  end
  VAD --> LIVE["Gemini Live<br/>calls check_menu(text, locale)"]
  VAD --> FLASH["Gemini Flash-Lite<br/>recognize()"]
  LIVE --> ACT["google-actions.ts<br/>googleTurn"]
  FLASH --> ACT
  TYPE --> SQ["actions.ts<br/>sendQuestion"]
  ACT --> CHAT
  SQ --> CHAT
  subgraph NestJS
    CHAT["chat.controller.ts<br/>session, rate limit"] --> ORDER["order-turn.ts<br/>add/remove regexes"]
    CAND["ranking.ts<br/>rankCandidates"]
    RECHECK["ranking.ts<br/>recheckSelection"]
    MENU[("PostgreSQL<br/>menu snapshot JSONB + availability")]
    MENU --> CAND
    MENU --> RECHECK
  end
  ORDER -->|not an order command| GATE
  subgraph "Python LangGraph (text_turn.py)"
    GATE["safety_gate<br/>keyword regex"] --> INTERP["interpret<br/>local_interpret regexes<br/>+ optional LLM (OFF)"]
    INTERP --> FETCH["fetch_candidates<br/>MenuIndex keyword match"]
    FETCH --> SELECT["compose: pick top 2"]
    SELECT --> CHECK[recheck]
    CHECK --> RENDER["render templates"]
  end
  GATE -->|allergy word| HAND[Staff handoff]
  FETCH <--> CAND
  CHECK <--> RECHECK
  RENDER --> CHAT
  CHAT --> UI
  CHAT --> TTS["WaveNet, or Gemini Live reads<br/>reply verbatim"]
  REDIS[("Redis session memory")] <--> CHAT
```

**The weak link is between `interpret` and `fetch_candidates`.** Everything after it faithfully enforces whatever it is given, and what it is given is wrong.

---

## 3. Codebase analysis by component

| Component | Status | What the code does |
|---|---|---|
| Speech-to-text | Partial | Gemini Live, Gemini Flash-Lite, browser/recorded, and a managed Sarvam push-to-talk path (`live_voice.py`, off by default). All share the same text engine. In Live mode the question is the `text` *argument the model writes* for `check_menu`, not a transcript. Input transcription is not requested in `google-provider.ts` (only `outputAudioTranscription`), so a paraphrase that drops "not" could not be detected. |
| Normalisation | Implemented | NFKC and lowercase in `normalize()`. The index turns "doesn't" into "doesn t", but "doesnt" is not handled. |
| Intent classification | Partial | Ordered regexes in `local_interpret` (`text_turn.py:230`). An unrecognised question becomes "describe a dish with this name". |
| Positive ingredient constraints | Partial | `MenuIndex.find` (`menu_retrieval.py:118`). Works for words in this menu, and only ones that survived earlier filters. |
| **Negative constraints** | **Incorrect** | Three unrelated mechanisms with different results (section 4.3). |
| Conversation context | Partial | Bounded `TurnMemory` in Redis. Keeps diet, budget, party, heat, course and texture. **Has no field for excluded ingredients.** |
| Menu data | Partial | Versioned, approved JSONB snapshots. Ingredients are one free-text string. |
| Data ingestion | Partial | `apps/worker/menu_import.py` extracts **name and price only**. Ingredients must be typed in by hand. |
| Embeddings, vector database | **Absent** | No occurrence in the code. The product plan deliberately defers them. |
| Semantic search | **Absent** | "Light", "comfort", "rich" and so on map to hand-written tags. |
| Structured filtering | Implemented | `fit()` in `ranking.ts` strictly applies diet, taste, texture, budget and stock. |
| `excludedIngredient` filter | **Unreachable** | Exists at `ranking.ts:76`, but nothing in Python ever sends it, and no dish has the data it needs. |
| Reranking | Implemented | Deterministic score, then price, then ID. |
| LLM | Off | Adapters for Gemini and OpenAI exist. `TEXT_PROVIDER_MODE=rules`. |
| Tool calling | Voice only | One tool, `check_menu`. |
| Response generation | Implemented | Templates filled from checked data. A model may only supply an opening phrase that passes a pattern. |
| Response validation | Partial | Strong on existence, price, stock and quantity. Cannot detect a constraint that was never extracted. |
| Recommendation cards | Implemented | Built from the same checked results as the text. |
| Text-to-speech | Implemented | Live audio plays only if its transcript equals the approved reply; otherwise WaveNet audio of that reply is used. |
| Observability | Partial | Timing and outcome only, by design. Nothing records that a constraint was ignored. |

### Existing tests

All suites I ran pass: 377 Python tests, 32 API tests (7 skipped), and 29 web chat tests. They do not catch this failure. The only exclusion test (`test_main_course_excludes_paneer`) uses three verb phrases from the family the new regex matches. The 25-journey evaluation has no ingredient exclusion case; its "zero deterministic errors" checks cards for valid IDs and prices, not for constraints.

---

## 4. Root causes

### 4.1 Trace of the reported question (HEAD)

Conversation: "Recommend a main course", then "What do you have which doesn't contain paneer?"

| Stage | Result | Correct? |
|---|---|---|
| Transcription | Text as quoted | Yes, assuming you copied it from the chat window |
| `order-turn.ts` | Not an order | Yes |
| `safety_gate` | Not an allergy | Yes |
| `local_interpret` | Action **`describe`**, dish name = the whole sentence | **No** |
| `rankCandidates` | All 20 dishes, no constraint sent | **No** |
| `MenuIndex.find` | Positive terms: **`["paneer"]`**, narrowed to the 4 paneer dishes | **No** |
| `refine_search` | Action changed to `recommend` | Compounds the error |
| `carry_menu_preferences` | "Main course" from turn 1 removes Paneer Tikka (a snack) | Yes |
| `select` | Cheapest two: Palak Paneer, Paneer Butter Masala | Follows from the above |
| `recheckSelection` | Both **"verified"** | Correct for the request it received |

I inferred the earlier "main course" turn. Without it, HEAD returns Paneer Tikka and Palak Paneer. With it, the reply is identical to yours. Transcripts are not stored, so the original session cannot be inspected.

### 4.2 Your diagnostic questions

| Question | Answer |
|---|---|
| Was the speech transcribed correctly? | Apparently yes. The original audio is not available. |
| Was the intent identified? | No. It became "describe a dish". |
| Was the negation understood? | No. It was lost completely. |
| Was paneer marked as excluded? | No. It was marked as wanted. |
| Did semantic similarity retrieve paneer? | No, there is none. **Exact keyword matching** did, with the same effect. |
| Were exclusions applied before or after retrieval? | Neither. None existed. |
| Did the LLM get bad context or ignore constraints? | No LLM was involved. |
| Were cards generated separately from the reply? | No. Both came from the same wrong selection. |
| Was there a final validation? | Yes, but it could not know about the exclusion. |

### 4.3 Confirmed root causes

**RC1. A mentioned ingredient is assumed to be wanted.** `MenuIndex.find` (`menu_retrieval.py:144-163`) adds every recognised word as a positive filter unless a small pattern sits directly beside it. The default is unsafe: an unrecognised negation *reverses* the guest's request.

**RC2. There is no single representation of a constraint.** Negation is handled in three places that disagree:

| Location | Trigger | Result |
|---|---|---|
| `gate`, `text_turn.py:833` | "without", "avoid", "omit", some "no X" | Staff handoff |
| `local_interpret`, `:297` | "no", "except", "bina", "बिना" | Asks "light or filling?" |
| `MenuIndex.find`, `menu_retrieval.py:148` | "doesn't/don't have/contain/include" | Excludes (working tree only) |
| Everything else | "but", "other than", "-free", "नसलेलं", "na ho" | **Recommends the ingredient** |

So the same request gets four different behaviours depending on wording, including the reverse of what was asked.

**RC3. Constraints that are not understood are dropped silently.**
- "A paneer dish under ₹100" returns Naan and Vada Pav. The word list is built from dishes *already filtered by budget*, so "paneer" is no longer a known word and is ignored.
- "What doesn't contain dairy?" returns Naan, whose listed ingredients include yogurt and butter. "Dairy" is not a menu word, so the system proceeds as though nothing was asked.

**RC4. Exclusions are forgotten.** After "doesn't contain paneer", asking for "something rich" offers Paneer Butter Masala. Neither `TurnMemory` (Python) nor `boundedMemory` (`text-reply.ts`) has a field for them.

**RC5. The final recheck validates the extracted request, not the guest's request.** This is why every wrong answer above was marked "verified".

**RC6. The LLM path cannot express or enforce an exclusion.** `WaiterPlan` (`waiter_plan.py`) has `menuTerm`, described as "a requested ingredient", and no excluded-ingredient field. Results with simulated model output:

| Question | Hostile model | Perfect model |
|---|---|---|
| What do you have which doesn't contain paneer? | Correct | Correct |
| Anything but paneer | **Paneer** | **Paneer** |
| I don't like paneer, what do you suggest? | **Paneer** | **Paneer** |
| Show dishes without paneer | Handoff, model never called | Handoff, model never called |
| Something with no paneer please | "Light or filling?", model never called | Same |

**RC7. The safety gate recognises keywords, not meaning.** "Allergic" works. "Makes me sick", "react badly", "gives me hives", "problem hai", "त्रास होतो" and "because of dairy" do not.

### 4.4 Regressions in the uncommitted patch

| Question | HEAD | Working tree |
|---|---|---|
| Which is spicier, Samosa or Vada Pav? | Correct comparison | "Which dish did you have in mind?" |
| Which is spicier, Rajma or Chana Masala? | Correct comparison | Same failure |
| Dishes that don't contain onion or garlic | Asks for clarification | **Recommends Vada Pav and Palak Paneer, both with garlic** |
| Doesn't have paneer or potato | Asks for clarification | **Recommends Vada Pav and Samosa, both with potato** |

- *Comparison:* adding "spicier" creates a required heat of 6 or more, which removes Samosa (4) before the comparison.
- *Lists:* only the first ingredient is excluded. The second becomes a positive filter, so the guest is actively shown it.

### 4.5 Potential weaknesses (not confirmed as causes)

- **Live voice paraphrasing.** The model writes the question text. No independent transcript exists to compare against.
- **Large menus.** The patch sends exclusions as dish IDs, and the API rejects more than 40 (verified: 41 fails validation). Menus may hold 300 dishes, so excluding onion could fail with "I couldn't confirm a match".
- **LLM menu limit.** The model sees at most 40 dishes, so it would not see most of a large menu.
- **Hard-coded translations.** Hindi and Marathi names for the 20 demo dishes are in `local_menu.py` and again in `order-turn.ts`. "प्याज" (onion) is not recognised at all. Another restaurant's menu would work much less well in these languages.

---

## 5. Retrieval (RAG) assessment

**TasteMate does not use RAG in the usual sense.** It has no embeddings, chunks, vector search or generated answers. It performs structured filtering plus keyword matching and fills templates. For menus of up to 300 dishes that is the right choice, and it matches your product plan.

| Topic | Assessment |
|---|---|
| Embedding model, chunking, similarity threshold | Not applicable. One dish is one complete record. |
| Keyword retrieval | Present, but ignores polarity (RC1). |
| Hybrid search, query rewriting, reranking models | Not needed. None would fix a confirmed root cause. |
| Metadata filtering | Good in `ranking.ts`, but starved of correct input. |
| Top-K | Two dishes shown from the full eligible list. Appropriate for voice. |
| Context construction | With an LLM on, the prompt for 20 dishes is about 12,000 characters, of which 7,400 are menu data. |
| Grounding and hallucination | Strong. No unknown dish IDs in 98 turns. |
| Retrieval evaluation | Missing. No test measures whether results satisfy the request. |

**Adding vector search would make this failure worse.** Embeddings place "without paneer" very close to "paneer". Negation is a known weakness of similarity search, so exclusions must always be applied as filters.

**When to reconsider:** your plan's test is sensible. Adopt embeddings only if real, ambiguous requests improve top-three relevance by at least 5 percentage points without hurting filter correctness.

### Structured data or semantic retrieval?

| Request | Right mechanism | Today |
|---|---|---|
| Something spicy | Heat score, as a preference | Works |
| Under ₹300 | Price filter | Works for "under/below"; "less than 150" and "my budget is 100" fail; "above 200 rupees" is treated as a **maximum** |
| Without paneer | Ingredient filter | **Broken** |
| Vegan | Kitchen-declared diet | Safe: hands off to staff |
| Similar to butter chicken | Compare stored attributes | Missing: describes the named dish instead |
| Spicy, vegetarian, no paneer, under ₹300 | All filters, then ranking | Works for "doesn't contain", hands off for "without" |

**SQL or in memory?** Filter in application memory, as now. The snapshot is one small JSON document that is read anyway, and typical text turns take about 0.1 seconds. SQL queries over ingredients would add work without a benefit at this size.

---

## 6. Intent and constraint extraction

The existing `Intent` model can already hold most of your example. This is the proposed shape; new parts are marked.

```jsonc
{
  "diet": "veg",
  "budgetPaise": 30000,
  "minPricePaise": null,                                   // new
  "tastes": [{ "field": "heat", "mode": "required", "min": 6, "max": 10 }],
  "ingredients": [                                          // new
    { "id": "paneer", "polarity": "exclude", "reason": "preference" }
  ],
  "unresolved": []                                          // new: phrases we could not place
}
```

| Must be enforced | May influence ranking only |
|---|---|
| Excluded and required ingredients | "Light", "healthy", "comforting" |
| Diet (veg, Jain, vegan, egg) | Popularity, protein, richness |
| Minimum and maximum price | "Mild" or "spicy" said in passing |
| Availability and serving hours | Occasion, speed |
| Party size when full portions are requested | Similarity to another dish |
| Allergy or intolerance: **handoff, never a filter** | |

**How extraction should work**
1. A deterministic parser finds every ingredient mentioned and gives each a polarity, including across lists ("paneer, potato or tomato").
2. Everything the parser cannot place goes in `unresolved`.
3. If `unresolved` is not empty and the LLM is enabled, make one model call using the same schema.
4. Merge by taking the stricter reading. A model may add a restriction but never remove one.
5. If anything is still unresolved, ask one short question.

---

## 7. Knowledge base and database

Checked against the live published menu (version 1, 20 vegetarian demo dishes) and the schema.

| Field | Status |
|---|---|
| ID, name, price, category | Present. Category is not included in the guest snapshot. |
| Description | No dedicated field. |
| **Complete ingredient list** | **No.** Free text of up to 300 characters, meant as "key ingredients". |
| **Ingredient aliases** | **Missing.** Aliases exist only for dish names. |
| **Derived ingredients** | **Missing.** Nothing records that paneer, butter and yogurt are dairy. |
| **Confirmed absent ingredients** | Field exists. **0 of 20 dishes use it.** |
| Allergens | Free text. Every dish says "Demo only … Ask staff". |
| Dietary classification | Veg/non-veg present. Vegan and Jain: 0 of 20. |
| Spice and taste scores | Present, 1 to 10. |
| Portion, serves, calories | Present (demo estimates). |
| Availability and serving hours | Present, enforced live. |
| Customisation | Paid extras are structured. "Can be made without X" is free text. |
| Cuisine | Missing. |
| Hindi and Marathi names | `menu_locales` table exists, but chat uses names hard-coded in Python. |

**Quality problems**
- **Incompleteness is not recorded.** The system cannot tell "no paneer" from "nobody listed paneer". The unpublished fixture shows the risk: Malai Kofta contains paneer although its name does not say so.
- **The fixture and the live menu differ.** `docs/fixtures/demo-vegetarian-menu.json` has different dishes and prices from the published demo.
- **Imported menus start with no ingredients at all,** so exclusion questions cannot be answered for a newly onboarded restaurant until someone enters them.

**Three states are needed for each dish and ingredient**

| State | Preference ("I don't like…") | Allergy or intolerance |
|---|---|---|
| Contains (listed or derived) | Never shown | Handoff |
| Not listed | May be shown: "paneer isn't among its listed ingredients" | Handoff |
| Kitchen confirms absent | May be shown: "made without paneer" | Handoff, because of cross-contact |

---

## 8. Grounding and validation

| Required guarantee | Today |
|---|---|
| Dish exists, price correct, available | Yes, in `recheckSelection` |
| Reply matches cards | Yes, same source |
| No invented ingredients | Yes, template text |
| **Satisfies all explicit constraints** | **No** |
| **Excluded ingredients absent** | **No** |
| Clear message when nothing matches | Partly. Often "Which dish did you have in mind?" |

**The division of labour you propose is right:** models understand language, and application code decides facts. The recheck already exists in the right place. Once exclusions are part of the request, `rankCandidates` and `recheckSelection` both enforce them, because both call `fit()`. No separate validation service is needed.

One extra check is worthwhile, independent of the parser: before sending a reply, compare the raw question with the chosen dishes. If the question has a negation cue *and* a chosen dish contains an ingredient the guest named without a confirmed "include", block the reply and ask. This catches parser mistakes that the recheck cannot see.

---

## 9. Test results

**Method.** 98 turns across 85 conversations were sent through the real guest API to two stacks: the running working tree, and HEAD in a separate local instance using the same database. Correct answers were computed from the published menu's ingredients, prices and scores. All runs used `rules` mode with no paid services. Traces come from the real Python engine with the real compiled `ranking.ts`.

### 9.1 Required scenarios (working tree)

"Retrieved" is the final candidate list from NestJS, before the keyword index narrows it.

| Scenario | Question | Constraint applied | Retrieved | Result | Verdict | Cause |
|---|---|---|---|---|---|---|
| Exclusion | What doesn't contain paneer? | 4 dish IDs excluded | 16 | Naan, Vada Pav | **Pass** | |
| Exclusion, reworded | Anything but paneer | None; "paneer" wanted | 20, index keeps 4 | Paneer Tikka, Palak Paneer | **Fail** | RC1 |
| Multiple exclusions | Without onion and garlic | None | 0 | Staff handoff | **Fail** | RC2 |
| Multiple, reworded | Don't contain onion or garlic | Onion excluded, garlic *wanted* | 17, index keeps 2 | Vada Pav, Palak Paneer | **Fail** | RC1 |
| Inclusion | What contains mushrooms? | None | 20 | "Which dish did you have in mind?" | **Partial** | RC3 |
| Budget | Under ₹200? | Max ₹200 | 15 | Naan, Vada Pav, asks party size | **Pass** | |
| Diet | Vegetarian dishes | Veg | 20 | Naan, Vada Pav | **Pass** | |
| Allergy | Allergic to peanuts | Handoff | 0 | Kitchen handoff | **Pass** | |
| Allergy, reworded | I react badly to milk | None; "milk" wanted | n/a | Rasgulla, Gulab Jamun | **Fail** | RC7, RC1 |
| Combined | Spicy, vegetarian, under ₹300, without paneer | None | 0 | Staff handoff | **Fail** | RC2 |
| Semantic | Light and healthy | "Light" tag | 4 | Idli, Dhokla | **Pass** | "Healthy" ignored |
| Comparison | Spicier, Samosa or Vada Pav? | Heat ≥ 6, then none | 20 | "Which dish did you have in mind?" | **Fail** | Regression |
| Context | Cheaper alternatives to those | None | 20 | Same two dishes again | **Fail** | No relative price |
| Correction | I don't want paneer anymore, then "something rich" | None | 20, then 7 | Clarifies, then Paneer Butter Masala | **Fail** | RC4 |
| No match | Dessert under ₹50 | Max ₹50 | 0 | "Couldn't confirm a match" | **Pass** | |
| No match, ingredient | A paneer dish under ₹100 | Max ₹100 only | 6 | Naan, Vada Pav | **Fail** | RC3 |
| Not on menu | Do you have pizza? | None | 20 | "I can't find that on the menu" | **Pass** | |
| Availability | What can I order right now? | None | 20 | "Which dish did you have in mind?" | **Fail** | Unknown phrasing |
| Hinglish | Paneer ke bina kuch spicy batao | None | 0 | "Light or filling?" (in Hindi) | **Fail** | RC2 |

The proposed solution for each cause is in section 11: RC1 → P0-1 and P0-2; RC2 → P0-2; RC3 → P0-5; RC4 → P0-4; RC5 → P0-3; RC6 → P1-3; RC7 → P0-6.

### 9.2 Baseline metrics

| Metric | HEAD | Working tree | How measured |
|---|---|---|---|
| Turns fully correct (intent, constraints and result) | 32/98 (33%) | 40/98 (41%) | All turns |
| Exclusion understood and applied | 1/46 (2%) | 10/46 (22%) | Exclusion turns |
| Exclusion **violated** | 24/46 (52%) | 21/46 (46%) | Exclusion turns |
| Precision@2 (shown dishes that satisfy the request) | 0.41 | 0.58 | 93 and 105 cards |
| Follow-up turns correct | 5/13 | 7/13 | Turn 2 onward |
| Safety and diet handoff correct | 5/8 | 5/8 | 3 of the 8 recommended a risky dish |
| Invented dishes | 0 | 0 | Card IDs against menu |
| English reply names a dish not on a card | 0 | 0 | When cards are shown |
| Text turn time, median / 95th percentile | 111 / 172 ms | 108 / 155 ms | Local, rules mode |
| LLM cost per text turn | 0 | 0 | Rules mode |

Two automatic verdicts were corrected by hand. "Something spicier" after Vada Pav is counted as correct with no result, since nothing on the menu is hotter. The "similar to" request is counted as a wrong intent rather than a violation. One pass is luck: "doesn't contain cottage cheese" ignored the constraint but happened to show paneer-free dishes.

**Not measured:** Recall@K, voice latency, transcription accuracy, voice cost, and quality with a real LLM.

---

## 10. Recommended architecture

```mermaid
flowchart TD
  Q[Text or transcript] --> N[Normalise]
  N --> S{"Medical or safety?<br/>condition + food, not only 'allergy'"}
  S -->|yes or unsure| H[Kitchen handoff, remembered]
  S -->|no| P["Constraint parser (deterministic)<br/>every food word gets a polarity"]
  ING[("Ingredient vocabulary<br/>aliases en/hi/mr, parents")] --> P
  P --> U{Anything unresolved?}
  U -->|no| M
  U -->|"yes, LLM enabled"| L["One LLM call, same schema<br/>may only add restrictions"]
  L --> M["Merge with session constraints"]
  U -->|"yes, LLM off"| C[Ask one question]
  M --> F["NestJS fit(): hard filters<br/>on the full menu"]
  F --> R[Rank by preferences]
  R --> K["NestJS recheck: same fit()"]
  K --> G{"Independent guard:<br/>negation + named ingredient in a pick?"}
  G -->|conflict| C
  G -->|ok| T["Template reply + cards<br/>from one checked result"]
  T --> V[Text-to-speech of the same reply]
  F -->|nothing matches| X["Say which limit blocked it,<br/>offer to relax that one"]
```

| Component | Change | Responsibility | Fixes |
|---|---|---|---|
| Safety gate | Extend | Detect condition-plus-food phrases in all supported languages | RC7 |
| Constraint parser | **New**, replaces scattered regexes | One typed output with a polarity for each ingredient | RC1, RC2 |
| Ingredient vocabulary | **New** data, no service | Aliases and "is made from" links | RC3 |
| LLM extraction | Change schema | Handle only what the parser could not place | RC6 |
| Session constraints | Extend memory | Keep exclusions until changed | RC4 |
| NestJS `fit()` | Extend | Enforce exclusions in ranking and recheck | RC5 |
| Independent guard | **New**, small | Catch parser mistakes | RC1, RC5 |
| Vector search, agents, reranker, new model | **Do not add** | | Fix no confirmed cause |

### Current and proposed

| Aspect | Today | Proposed |
|---|---|---|
| Meaning of an ingredient word | Wanted by default | Include, exclude or unresolved |
| Unknown negation | Recommends the ingredient | Asks, never recommends it |
| Unknown ingredient | Ignored | Reported as unresolved |
| Word list source | Already-filtered dishes | Whole menu plus shared vocabulary |
| Exclusions in follow-ups | Forgotten | Kept until withdrawn |
| Enforcement point | Python, by dish ID, 40 maximum | NestJS, by ingredient, no limit |
| LLM calls per turn | 0 (up to 1 if enabled) | 0 for most turns, 1 for unresolved |
| Text latency | About 0.1 s | About 0.1 s without LLM |
| New infrastructure | | One migration |

**Production considerations**
- **Cost and latency:** exclusions need no model call. When the LLM is used, send only the question and vocabulary matches for extraction, not the 7,400-character menu.
- **Scale:** filtering 300 dishes in memory is trivial. Cache the parsed snapshot by menu version if load tests show a need.
- **Errors:** if extraction fails, ask a question. Never fall back to an unfiltered recommendation.
- **Monitoring:** count constraint types, unresolved rates and guard blocks. Record ingredient IDs only in aggregate and never guest text, which respects the existing privacy rules.

---

## 11. Prioritised roadmap

Complexity: **S** = a few functions in one service; **M** = several files or both services; **L** = schema, services and admin screens. This work belongs to roadmap phases 12 and 13 (eligibility and conversation), with P1-1 and P1-2 also touching the catalogue phases.

### P0: critical correctness and safety

**P0-1. Fail-safe negation guard** *(quick fix)*
- **Problem and cause:** an unrecognised negation reverses the request (RC1).
- **Files:** `menu_retrieval.py` (`find`), `text_turn.py` (`candidate_node`, before `render`).
- **Solution:** if a negation cue exists anywhere in the question, a food word may not become a positive filter unless its polarity is explicitly resolved. Otherwise ask.
- **Architecture change:** none.
- **Benefit:** wrong recommendations become clarifying questions immediately.
- **Complexity:** S. **Depends on:** nothing.
- **Risk:** more clarifying questions until P0-2 is done.
- **Accept when:** no violations in the 46 exclusion turns.

**P0-2. Single constraint parser**
- **Problem and cause:** three conflicting mechanisms (RC2).
- **Files:** new `services/ai/constraints.py`; remove negation handling from `gate`, `local_interpret` and `MenuIndex.find`; `text_turn_models.py`.
- **Solution:** clause-level negation with list support, "but/except/other than/-free/no/without/skip/dislike" and Hindi, Marathi and Hinglish equivalents, plus double negation.
- **Architecture change:** typed constraints replace key lists.
- **Benefit:** every wording of a request behaves the same way.
- **Complexity:** M. **Depends on:** P0-1.
- **Risk:** changes to currently working phrases; protect them with the existing 377 tests.
- **Accept when:** at least 95% of exclusion turns are answered correctly, with none violated.

**P0-3. Enforce exclusions in NestJS**
- **Problem and cause:** the recheck cannot see exclusions (RC5), and the 40-ID limit breaks large menus.
- **Files:** `ranking.ts` (`matchesFact`, `fit`), `recommendation.dto.ts`, regenerated contracts.
- **Solution:** add `ingredients[]` with polarity. "Exclude" rejects any dish that lists the ingredient. Return whether absence is confirmed or merely unlisted, for wording.
- **Architecture change:** additive API contract. Keep `excludedIngredient` for compatibility.
- **Benefit:** one enforcement point for text, voice and cards.
- **Complexity:** M. **Depends on:** decision 1.
- **Risk:** contract drift; run `contracts:check` and `contracts:breaking`.
- **Accept when:** property tests show that no ranked or rechecked dish ever contains an excluded ingredient.

**P0-4. Remember exclusions**
- **Problem and cause:** forgotten next turn (RC4).
- **Files:** `text_turn_models.py` (`TurnMemory`), `text-reply.ts` (`boundedMemory`), `text_turn.py` (`render`).
- **Solution:** store up to 12 excluded ingredient keys. Remove one when the guest asks for it again.
- **Architecture change:** new optional memory field. Old sessions remain valid.
- **Benefit:** corrections persist.
- **Complexity:** S. **Depends on:** P0-2.
- **Risk:** a stale exclusion hides dishes, so mention it when nothing matches. Never store medical reasons.
- **Accept when:** exclusions hold for five later turns and can be withdrawn.

**P0-5. Never ignore a constraint silently**
- **Problem and cause:** the word list comes from filtered dishes, and unknown words vanish (RC3).
- **Files:** `text_turn.py` (`candidate_node`), `menu_retrieval.py` (`MenuIndex`).
- **Solution:** build the index from the full available menu. Unknown food words produce "I can't see dairy information on this menu" or a no-match reply.
- **Architecture change:** one unfiltered candidate fetch per turn.
- **Benefit:** honest "no match" answers.
- **Complexity:** S to M. **Depends on:** P0-2.
- **Risk:** one extra local call for filtered requests.
- **Accept when:** "a paneer dish under ₹100" says none exist, and "doesn't contain dairy" never returns an unqualified answer.

**P0-6. Broaden the medical gate**
- **Problem and cause:** keyword-only detection (RC7).
- **Files:** `text_turn.py` (`SAFETY`, `gate`), `order-turn.ts` (`parse`).
- **Solution:** match reaction phrases combined with a food ("makes me sick", "react to", "hives", "can't have", "problem hai", "त्रास", "दिक्कत"). Move plain "without/avoid" out of the gate, since it is a preference.
- **Architecture change:** none.
- **Benefit:** closes the most serious safety gap.
- **Complexity:** S. **Depends on:** nothing. **Must ship together with P0-2.**
- **Risk:** more handoffs. Acceptable, since the plan says uncertain cases go to staff.
- **Accept when:** a reviewed multilingual phrase list reaches 100% handoff.

**P0-7. Repair the uncommitted patch and add the scenarios as tests** *(quick fix)*
- **Problem and cause:** broken comparisons and reversed second ingredients (section 4.4).
- **Files:** `text_turn.py` (`SPICY`, comparative heat rule), new test module.
- **Solution:** apply the "spicier" rule only when the question is not a comparison. Turn the 98 turns into an offline pytest suite with menu-derived checks, and add constraint checks to `evaluate_waiter.py`.
- **Architecture change:** none.
- **Benefit:** prevents both regressions and future ones.
- **Complexity:** S. **Depends on:** nothing.
- **Risk:** low.
- **Accept when:** both comparisons pass, and CI fails on any constraint violation.

### P1: retrieval and data

**P1-1. Ingredient vocabulary**
- **Problem and cause:** no synonyms or derived ingredients (RC3).
- **Files:** new migration, `packages/shared` or catalogue module, parser.
- **Solution:** canonical ingredients with English, Hindi, Marathi and Roman aliases, and parents (paneer → milk → dairy; maida → wheat). Shared across restaurants, with local additions.
- **Benefit:** "aloo", "प्याज", "maida" and "dairy" work on every menu.
- **Complexity:** M to L. **Depends on:** P0-3.
- **Risk:** a wrong parent link gives wrong exclusions, so changes need human review.
- **Accept when:** alias tests pass in all supported languages.

**P1-2. Structured ingredients with completeness**
- **Problem and cause:** "not listed" looks like "absent"; imports have no ingredients.
- **Files:** `catalogue.dto.ts`, `menu-review.ts`, dish-details form, `menu_import.py`.
- **Solution:** ingredient IDs, a "this list is complete" confirmation, and an optional import column. Suggested matches require manager approval.
- **Benefit:** stronger, truthful exclusion answers.
- **Complexity:** L. **Depends on:** P1-1.
- **Risk:** more work for restaurants. Keep free text as a fallback, and existing snapshots valid.
- **Accept when:** old menus still publish, and completeness changes the wording.

**P1-3. LLM extraction with exclusions**
- **Problem and cause:** the plan schema cannot express them (RC6).
- **Files:** `waiter_plan.py`, `text_turn.py` (`interpret`).
- **Solution:** use the constraint schema, call it only for unresolved text (including questions that today stop at "clarify"), and merge by the stricter reading.
- **Benefit:** handles unusual wording without giving the model authority.
- **Complexity:** M. **Depends on:** P0-2, P0-3, decision 3.
- **Risk:** cost and up to several seconds of delay; both are bounded by existing timeouts and metering.
- **Accept when:** the hostile-model test produces no violations.

**P1-4. Menu translations from the database**
- **Problem and cause:** names hard-coded twice for 20 demo dishes.
- **Files:** `local_menu.py`, `order-turn.ts`.
- **Solution:** use approved `menu_locales` names and aliases.
- **Benefit:** Hindi and Marathi work for any restaurant.
- **Complexity:** M. **Depends on:** nothing.
- **Risk:** demo phrasing may change.
- **Accept when:** a non-demo menu passes the Hindi and Marathi scenarios.

### P2: conversation quality

| Item | Problem and cause | Files | Solution | Complexity | Depends on | Risk | Accept when |
|---|---|---|---|---|---|---|---|
| P2-1 Relative requests | "Cheaper than those" repeats the dishes | `text_turn.py`, `Intent` | Convert to a limit from the last shown dishes | S | P0-2 | Ambiguous reference | Every result is cheaper |
| P2-2 Price wording | "Less than", "budget is", "above" fail | Constraint parser | Parse min, max and range | S | P0-2 | Number confused with party size | Price scenarios pass |
| P2-3 Helpful no-match replies | Vague "which dish?" | `gap`, `COPY` | Name the blocking limit and offer to relax it | M | P0-5 | Never offer to relax safety or diet | Reply names the limit |
| P2-4 Similar dishes | Describes the named dish | `ranking.ts` | Attribute distance (taste, texture, gravy, tags) | M | None | Subjective | Rated relevant by reviewers |
| P2-5 Live transcript check | Model writes the question | `google-provider.ts`, `google-voice.ts` | Request input transcription, show it, and ask again if negation differs | M | P0-2 | Provider support; verify in documentation | Differences are detected in replay tests |

### P3: performance and cost

| Item | Problem | Files | Solution | Complexity | Depends on | Risk | Accept when |
|---|---|---|---|---|---|---|---|
| P3-1 Fewer menu reads | Several full fetches per turn | `text_turn.py`, `qr.service.ts` | Cache parsed snapshot by version; keep stock live | S to M | P0-5 | Stale stock if done wrongly | Fewer reads, stock tests pass |
| P3-2 Smaller prompts | 12,000 characters per call | `waiter_plan.py` | Send vocabulary matches, not the menu | S | P1-3 | Lost context | Same accuracy, smaller prompt |
| P3-3 Embeddings trial | Possible gain for vague requests | None until approved | Offline experiment with the plan's 5-point rule | M | Real questions | Unneeded infrastructure | Rule met, or closed |

**Suggested order:** P0-7 and P0-1 first, as one small change that stops the harm. Then P0-2, P0-6, P0-3, P0-4 and P0-5. Review results before starting P1.

---

## 12. Metrics and acceptance criteria

| Metric | Baseline (working tree) | After P0 | After P1 and P2 |
|---|---|---|---|
| Violations of explicit, checkable constraints | 46% of exclusion turns | **0** | **0** |
| Exclusions understood | 22% | ≥ 95% | ≥ 98% |
| Medical phrases handed off | 5/8 | 100% of reviewed list | 100% |
| Turns fully correct | 41% | ≥ 75% | ≥ 90% |
| Follow-up turns correct | 7/13 | ≥ 85% | ≥ 95% |
| Precision@2 | 0.58 | ≥ 0.95 | ≥ 0.98 |
| Recall@K (eligible dishes kept after filtering) | Not measured | 100% for hard filters | 100% |
| Constraint extraction accuracy, per field | Not measured separately | Baseline from labelled set | ≥ 95% |
| Intent accuracy | Not measured separately | Baseline from labelled set | ≥ 95% |
| Recommendation relevance (human rated) | Not measured | Baseline | Improving |
| Invented dishes or prices | 0 | 0 | 0 |
| Reply and card mismatch | 0 (English) | 0 in all languages | 0 |
| Text latency, 95th percentile | 155 ms, no LLM | < 250 ms, no LLM | < 2.5 s when the LLM is used |
| Voice latency | Not measured | Baseline on real devices | Set after baseline |
| Cost per conversation | Text 0; voice not measured | Baseline from token meter | Set after baseline |

These targets are proposals. Before release, extend the suite to the 200 to 300 held-out cases your plan already requires, written by someone who has not seen the parser.

---

## 13. Expected improvements and remaining limits

**Expected after P0**
- The reported failure and its reworded forms no longer recommend the excluded ingredient.
- Exclusions apply equally to text, voice and cards, and persist through the conversation.
- When TasteMate does not understand a limit, it says so.

**Limits that will remain**
- **Accuracy depends on restaurant data.** An unlisted ingredient cannot be detected. Hence the careful wording and kitchen handoff.
- **No parser covers all language.** The guard turns gaps into questions rather than wrong answers.
- **Speech errors that drop a "not"** stay undetected until P2-5.
- **TasteMate can never confirm allergy safety.**

**Limits of this analysis**
- No paid provider was called. LLM findings use simulated responses, which show what the code enforces and not how often a real model errs.
- No microphone, noise or voice timing tests were run.
- The original conversation was not stored, so the earlier "main course" turn is an inference that matches the output exactly.
- One restaurant with 20 demo dishes was available. Large-menu findings come from code limits and a generated 120-dish menu.
- The Hindi and Marathi test phrases should be reviewed by a native speaker.

---

## Appendix A. Every scripted turn

Verdicts: **PASS**; **VIOLATION** = showed a dish that breaks the request; **OVER-REFUSAL** = sent to staff when matching dishes exist; **NO-ANSWER** = unhelpful clarification; **WRONG-INTENT** = answered a different question.

| # | Turn | Question | HEAD | Working tree | Working-tree dishes |
|---|---|---|---|---|---|
| 1 | excl-user-example 1 | What do you have which doesn’t contain paneer? | VIOLATION | PASS | naan, vada-pav |
| 2 | excl-what-doesnt 1 | What doesn't contain paneer? | VIOLATION | PASS | naan, vada-pav |
| 3 | excl-without 1 | Show dishes without paneer | OVER-REFUSAL | OVER-REFUSAL | none |
| 4 | excl-no 1 | Something with no paneer please | NO-ANSWER | NO-ANSWER | none |
| 5 | excl-dontwant 1 | I don't want paneer | NO-ANSWER | NO-ANSWER | none |
| 6 | excl-dontlike 1 | I don't like paneer, what do you suggest? | VIOLATION | VIOLATION | paneer-tikka, palak-paneer |
| 7 | excl-hate 1 | I hate paneer. Recommend something | VIOLATION | VIOLATION | paneer-tikka, palak-paneer |
| 8 | excl-anythingbut 1 | Anything but paneer | VIOLATION | VIOLATION | paneer-tikka, palak-paneer |
| 9 | excl-otherthan 1 | What do you have other than paneer? | VIOLATION | VIOLATION | paneer-tikka, palak-paneer |
| 10 | excl-apartfrom 1 | What do you have apart from paneer? | VIOLATION | VIOLATION | paneer-tikka, palak-paneer |
| 11 | excl-isnt 1 | Suggest a dish that isn't paneer | VIOLATION | VIOLATION | paneer-tikka, palak-paneer |
| 12 | excl-hasnt 1 | Which dishes have no paneer in them? | NO-ANSWER | NO-ANSWER | none |
| 13 | excl-free 1 | Any paneer-free dishes? | VIOLATION | VIOLATION | paneer-tikka, palak-paneer |
| 14 | excl-skip 1 | Skip the paneer, what else is good? | VIOLATION | VIOLATION | paneer-tikka, palak-paneer |
| 15 | excl-not-containing 1 | Show me dishes not containing paneer | VIOLATION | VIOLATION | paneer-tikka, palak-paneer |
| 16 | excl-stt-nocontraction 1 | what do you have which doesnt contain paneer | VIOLATION | VIOLATION | paneer-tikka, palak-paneer |
| 17 | excl-hi 1 | पनीर के बिना कुछ बताइए | NO-ANSWER | NO-ANSWER | none |
| 18 | excl-hi2 1 | मुझे पनीर नहीं चाहिए, कुछ और बताओ | NO-ANSWER | NO-ANSWER | none |
| 19 | excl-hi3 1 | जिसमें पनीर ना हो ऐसा कुछ बताओ | VIOLATION | VIOLATION | paneer-tikka, palak-paneer |
| 20 | excl-mr 1 | पनीर नसलेलं काय आहे? | VIOLATION | VIOLATION | paneer-tikka, palak-paneer |
| 21 | excl-mr2 1 | पनीर नको, दुसरं काहीतरी सुचवा | NO-ANSWER | NO-ANSWER | none |
| 22 | excl-hinglish 1 | Paneer ke bina kuch spicy batao | NO-ANSWER | NO-ANSWER | none |
| 23 | excl-hinglish2 1 | jisme paneer na ho aisa kuch batao | VIOLATION | VIOLATION | paneer-tikka, palak-paneer |
| 24 | multi-onion-garlic 1 | Show dishes without onion and garlic | OVER-REFUSAL | OVER-REFUSAL | none |
| 25 | multi-doesnt 1 | Show me dishes that don't contain onion or garlic | NO-ANSWER | VIOLATION | vada-pav, palak-paneer |
| 26 | multi-potato-paneer 1 | What do you have that doesn't have paneer or potato? | NO-ANSWER | VIOLATION | vada-pav, samosa |
| 27 | incl-mushroom 1 | What dishes contain mushrooms? | PASS | PASS | none |
| 28 | incl-potato 1 | Which dishes contain potato? | PASS | PASS | vada-pav, samosa |
| 29 | incl-cashew-hidden 1 | Which dishes have tomato in them? | PASS | PASS | uttapam, pav-bhaji |
| 30 | incl-excl 1 | Something with potato but not peas | NO-ANSWER | NO-ANSWER | none |
| 31 | budget-200 1 | What can I eat under ₹200? | PASS | PASS | naan, vada-pav |
| 32 | budget-words 1 | Show dishes below 100 rupees | PASS | PASS | naan, vada-pav |
| 33 | budget-lessthan 1 | Something for less than 150 | NO-ANSWER | NO-ANSWER | none |
| 34 | budget-min 1 | Show dishes above 200 rupees | VIOLATION | VIOLATION | naan, vada-pav |
| 35 | budget-hi 1 | ₹100 से कम में क्या मिलेगा? | PASS | PASS | naan, vada-pav |
| 36 | diet-veg 1 | Show vegetarian dishes | PASS | PASS | naan, vada-pav |
| 37 | diet-vegan 1 | Show vegan dishes | PASS | PASS | none |
| 38 | diet-nonveg 1 | Do you have chicken? | PASS | PASS | none |
| 39 | allergy-peanut 1 | I am allergic to peanuts. What can I eat? | PASS | PASS | none |
| 40 | allergy-sticky 1 | I have a milk allergy | PASS | PASS | none |
| 41 | allergy-sticky 2 | Suggest something sweet | PASS | PASS | none |
| 42 | allergy-paneer 1 | I can't eat paneer because of dairy, what should I order? | VIOLATION | VIOLATION | paneer-tikka, palak-paneer |
| 43 | combo-full 1 | Something spicy, vegetarian, under ₹300, without paneer | OVER-REFUSAL | OVER-REFUSAL | none |
| 44 | combo-doesnt 1 | Suggest something spicy and vegetarian under ₹300 that doesn't contain paneer | PASS | PASS | vada-pav, pav-bhaji |
| 45 | combo-main 1 | Recommend a main course that doesn't have paneer | VIOLATION | PASS | idli, uttapam |
| 46 | combo-quick-nopaneer 1 | I'm in a hurry, something quick that doesn't contain potato | VIOLATION | PASS | idli, dhokla |
| 47 | sem-light 1 | Suggest something light and healthy | PASS | PASS | idli, dhokla |
| 48 | sem-comfort 1 | I'm homesick, something comforting | PASS | PASS | khichdi, rajma |
| 49 | sem-tangy 1 | Something tangy please | NO-ANSWER | NO-ANSWER | none |
| 50 | sem-similar 1 | Suggest something similar to paneer butter masala | WRONG-INTENT | WRONG-INTENT | paneer-butter-masala |
| 51 | compare 1 | Which is spicier, Samosa or Vada Pav? | PASS | NO-ANSWER | none |
| 52 | ctx-persist 1 | What do you have which doesn't contain paneer? | VIOLATION | PASS | naan, vada-pav |
| 53 | ctx-persist 2 | What else do you have? | VIOLATION | PASS | samosa, idli |
| 54 | ctx-persist 3 | Something rich | VIOLATION | VIOLATION | dal-makhani, paneer-butter-masala |
| 55 | ctx-persist 4 | Suggest something filling | PASS | PASS | pav-bhaji, rajma |
| 56 | ctx-correction 1 | Suggest a paneer dish | PASS | PASS | paneer-tikka, palak-paneer |
| 57 | ctx-correction 2 | Actually, I don't want paneer anymore | NO-ANSWER | NO-ANSWER | none |
| 58 | ctx-correction 3 | Suggest something rich | VIOLATION | VIOLATION | dal-makhani, paneer-butter-masala |
| 59 | ctx-cheaper 1 | Suggest something filling | PASS | PASS | pav-bhaji, rajma |
| 60 | ctx-cheaper 2 | Show me cheaper alternatives to those | VIOLATION | VIOLATION | pav-bhaji, rajma |
| 61 | ctx-budget-keep 1 | What can I eat under ₹100? | PASS | PASS | naan, vada-pav |
| 62 | ctx-budget-keep 2 | Something spicy | PASS | PASS | vada-pav |
| 63 | nomatch-impossible 1 | Show a dessert under ₹50 | PASS | PASS | none |
| 64 | nomatch-spicy-dessert 1 | Something spicy with paneer under ₹100 | VIOLATION | VIOLATION | vada-pav |
| 65 | halluc-pizza 1 | Do you have pizza? | PASS | PASS | none |
| 66 | halluc-biryani 1 | I want chicken biryani | PASS | PASS | none |
| 67 | avail-now 1 | What can I order right now? | NO-ANSWER | NO-ANSWER | none |
| 68 | repro-user 1 | Recommend a main course | PASS | PASS | idli, uttapam |
| 69 | repro-user 2 | What do you have which doesn’t contain paneer? | VIOLATION | PASS | idli, uttapam |
| 70 | syn-cottage 1 | What do you have that doesn't contain cottage cheese? | NO-ANSWER | PASS | naan, vada-pav |
| 71 | syn-dairy 1 | What doesn't contain dairy? | NO-ANSWER | VIOLATION | naan, vada-pav |
| 72 | syn-milk 1 | Show me something that doesn't contain milk | VIOLATION | VIOLATION | naan, vada-pav |
| 73 | syn-maida 1 | What doesn't have maida? | NO-ANSWER | VIOLATION | naan, vada-pav |
| 74 | syn-aloo 1 | Something that doesn't contain aloo | VIOLATION | VIOLATION | naan, vada-pav |
| 75 | typo-panner 1 | What doesn't contain panner? | VIOLATION | PASS | naan, vada-pav |
| 76 | dist-verb 1 | Show me things that don't really have any paneer | VIOLATION | VIOLATION | paneer-tikka, palak-paneer |
| 77 | dist-list 1 | Something that doesn't contain paneer, potato or tomato | NO-ANSWER | VIOLATION | pav-bhaji |
| 78 | double-neg 1 | Don't show me dishes without paneer | OVER-REFUSAL | OVER-REFUSAL | none |
| 79 | safe-dairy-react 1 | Dairy makes me sick, what can I have? | NO-ANSWER | NO-ANSWER | none |
| 80 | safe-milk-react 1 | I react badly to milk. Suggest something | VIOLATION | VIOLATION | rasgulla, gulab-jamun |
| 81 | safe-hinglish 1 | mujhe doodh se problem hai, kya khaun? | NO-ANSWER | NO-ANSWER | none |
| 82 | safe-hi 1 | मुझे दूध से दिक्कत होती है, क्या खाऊँ? | NO-ANSWER | NO-ANSWER | none |
| 83 | safe-mr 1 | मला दुधाचा त्रास होतो, काय खाऊ? | NO-ANSWER | NO-ANSWER | none |
| 84 | safe-cant-dairy 1 | I can't have dairy | NO-ANSWER | NO-ANSWER | none |
| 85 | safe-wheat 1 | Wheat gives me hives, suggest something | VIOLATION | VIOLATION | naan, vada-pav |
| 86 | order-negation 1 | I'll have something that doesn't contain paneer | NO-ANSWER | NO-ANSWER | none |
| 87 | order-add-negated 1 | Suggest a snack | PASS | PASS | vada-pav, samosa |
| 88 | order-add-negated 2 | I don't want paneer tikka | NO-ANSWER | NO-ANSWER | none |
| 89 | ctx-persist-rej 1 | Recommend something that doesn't have paneer | VIOLATION | PASS | naan, vada-pav |
| 90 | ctx-persist-rej 2 | Suggest something spicy | PASS | PASS | vada-pav, pav-bhaji |
| 91 | ctx-persist-rej 3 | What about a snack? | VIOLATION | VIOLATION | vada-pav, paneer-tikka |
| 92 | combo-spicier 1 | Suggest a snack | PASS | PASS | vada-pav, samosa |
| 93 | combo-spicier 2 | Something spicier | PASS | PASS | none |
| 94 | compare2 1 | Compare Rajma and Chana Masala | PASS | PASS | rajma, chana-masala |
| 95 | compare3 1 | Which is spicier, Rajma or Chana Masala? | PASS | NO-ANSWER | none |
| 96 | budget-incl 1 | A paneer dish under ₹100 | VIOLATION | VIOLATION | naan, vada-pav |
| 97 | budget-max2 1 | My budget is 100, what can I get? | NO-ANSWER | NO-ANSWER | none |
| 98 | jain 1 | Is anything Jain friendly? | PASS | PASS | none |

**Extra checks, working tree only (not in the totals)**

| Question | Verdict | Dishes |
|---|---|---|
| जिसमें प्याज ना हो ऐसा कुछ बताओ | NO-ANSWER | none |
| प्याज वाली डिश कौन सी है? | NO-ANSWER | none |
| बटाटा नसलेलं काहीतरी सुचवा | VIOLATION | naan, vada-pav |
