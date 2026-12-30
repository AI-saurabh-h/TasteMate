# TasteMate answer accuracy roadmap

**Goal:** the guest waiter never recommends something the guest ruled out, and says so when it doesn't know. Speed and cost work comes later (see the end).

- Evidence for each problem: [TASTEMATE_ARCHITECTURE_ANALYSIS.md](TASTEMATE_ARCHITECTURE_ANALYSIS.md). Codes such as P0-2 refer to section 11 there, which lists files, risks and dependencies.
- How the system works today: [TASTEMATE_CURRENT_ARCHITECTURE.md](TASTEMATE_CURRENT_ARCHITECTURE.md).
- Phases here are numbered A1 to A6 so they aren't confused with product phases 01 to 20. The work falls within product phases 12 and 13. A3 also touches the catalogue phases.

**Status (30 December 2026):** A1 code is written and tested but not committed. Its blind question set is still to be written. A2 and A3 are written and tested but not committed. The A3 ingredient list is a draft that still needs approval. A4 and A5 are written and tested but not committed. The A4 model is **off by default** and works in text chat only. A6 has not started.

---

## The plan on one page

| Phase | What the guest gets | Size | Paid AI calls |
|---|---|---|---|
| **A1. Stop wrong answers** | When "not" is unclear, the waiter asks instead of recommending the wrong dish | Small | No |
| **A2. Exclusions and safety** | "No paneer" works in every wording, is remembered, and allergies go to the kitchen | Medium | No |
| **A3. Ingredient knowledge** | "No dairy" also rules out paneer; "aloo", "potato" and "बटाटा" mean the same | Large | No |
| **A4. Small LLM for understanding** | Unusual and mixed-language questions are understood | Medium | Yes, with approval |
| **A5. Better conversation** | Follow-ups, price limits and "nothing matches" replies are useful | Medium | No |
| **A6. Voice and release check** | A misheard "not" is caught; a blind test decides release | Medium | Yes, with approval |

```mermaid
flowchart LR
  A1["A1<br/>Stop wrong answers"] --> A2["A2<br/>Exclusions, safety"]
  A2 --> A3["A3<br/>Ingredient knowledge"]
  A3 --> A4["A4<br/>Small LLM"]
  A2 --> A5["A5<br/>Conversation"]
  A4 --> A6["A6<br/>Voice, release check"]
  A5 --> A6
```

**Why the LLM is fourth:** the current code would discard an exclusion even if a model understood it perfectly. A2 gives the exclusion somewhere to live, and A3 lets us match the model's words to real ingredients.

## Rules for every phase

1. The LLM may *understand* a question. Only code may decide which dishes are allowed.
2. If a limit isn't understood, ask or say so. Never ignore it.
3. No rules written for one ingredient. Everything uses the menu or the shared vocabulary.
4. A phase is finished only when its checks pass **and** all earlier tests still pass.
5. Automated tests never call a paid provider.

---

## A1. Stop wrong answers

| Task | Ref |
|---|---|
| Turn the 98 test turns into an automated, offline test suite that checks replies against menu data | P0-7 |
| Fix the two regressions in the uncommitted changes: "Which is spicier, A or B?" and the second item in "no onion or garlic" | P0-7 |
| Add a guard: if a question contains a negation that isn't clearly resolved, a food word can't be treated as wanted | P0-1 |
| Start a blind set of 200 to 300 questions, written by someone who hasn't seen the code. Keep it unused until A4 | New |

**Done when**
- None of the 46 exclusion turns recommends an excluded ingredient. Asking a question is acceptable at this stage.
- Both regressions pass.
- The test run fails if any reply breaks a stated limit, apart from the known gaps listed below.

**Result (LLM off, offline replay of the 98 turns)**

| | Before A1 | After A1 |
|---|---|---|
| Fully correct | 41 | 49 |
| Asks or refers to staff instead of answering | 25 | 39 |
| Wrong | 32 | 10 |
| Exclusion turns that recommend an excluded item | 21 of 46 | 0 of 46 |

- The 10 wrong turns left are forgotten exclusions, medical wording and price or similarity requests. They belong to A2 and A5.
- `GAPS` in `services/ai/test_answer_accuracy.py` lists every remaining gap with its phase. Fixing one also fails the test until its entry is removed, so the list stays accurate.
- "Before" shows 41 where the Targets table shows 40 because one reply was re-marked as correct: nothing on the menu is hotter than Vada Pav.
- The offline menu service gave the same replies as the real NestJS ranking code on all 98 turns.
- **Still open:** someone who hasn't seen the code needs to write the blind set.

---

## A2. Exclusions and safety

| Task | Ref |
|---|---|
| One parser for "without", "no", "not", "except", "anything but", "don't like", and the Hindi, Marathi and Roman-script equivalents. It replaces today's three | P0-2 |
| Broaden allergy and reaction detection, such as "I react badly to milk". **Ships together with the parser** | P0-6 |
| Enforce exclusions in NestJS, in both ranking and the final check, so text, voice and cards all follow them | P0-3 |
| Remember exclusions for the session, and drop one when the guest asks for it again | P0-4 |
| Say so when a limit isn't understood or nothing matches | P0-5 |

**Example**

> **Guest:** What do you have which doesn't contain paneer?
> **Now:** I'd go with Palak Paneer for ₹250…
> **After A2:** two dishes that don't list paneer, described as "doesn't list paneer", with paneer still excluded on the next question.

**Done when**
- At least 95% of exclusion turns are answered correctly, with none violated. *(Met after A3: 46 of 46.)*
- Every phrase on a reviewed multilingual allergy list goes to the kitchen.
- An exclusion lasts at least five further turns and can be withdrawn.
- "A paneer dish under ₹100" says there are none.
- Generated tests find no approved dish that lists an excluded ingredient.

**Result (LLM off; offline and over the live local API, with identical scores)**

| | Before A1 | After A1 | After A2 |
|---|---|---|---|
| Fully correct | 41 | 49 | **87** |
| Asks or refers to staff instead of answering | 25 | 39 | 8 |
| Wrong | 32 | 10 | 3 |
| Exclusion turns answered correctly | 10 of 46 | 17 of 46 | **42 of 46** |
| Exclusion turns that recommend an excluded item | 21 of 46 | 0 | 0 |
| Follow-up turns correct | 7 of 13 | 7 of 13 | 12 of 13 |

- The four exclusion turns left use "dairy", "maida", "cottage cheese" and "aloo". The waiter says it can't tell, instead of guessing. A3 fixes these.
- The three wrong turns are a minimum price, "similar to" and "cheaper than those". A5 fixes these.
- A dish with no ingredients listed is never offered after an exclusion, unless the restaurant has confirmed that ingredient is absent. Restaurants that haven't entered ingredients will therefore get "nothing fits" replies.
- "Paneer Tikka without onion" goes to staff, because it changes a recipe.
- The allergy phrase list in `services/ai/test_safety.py` and the new Hindi and Marathi replies **still need review by a native speaker**.

---

## A3. Ingredient knowledge

| Task | Ref |
|---|---|
| Shared vocabulary with English, Hindi, Marathi and Roman-script names | P1-1 |
| Ingredient families, such as paneer → milk → dairy and maida → wheat. A person reviews every link | P1-1 |
| Link each dish's ingredients to the vocabulary. The manager approves suggested matches | P1-2 |
| Let the manager confirm "this ingredient list is complete" | P1-2 |
| Use each restaurant's approved translations instead of names hard-coded for the 20 demo dishes | P1-4 |

**Done when**
- "No dairy" excludes every dish whose listed ingredients belong to the dairy family.
- Synonym tests pass in every supported language.
- Replies differ when a list is confirmed complete and when it isn't.
- A non-demo menu passes the Hindi and Marathi tests, and existing menus still publish.

**Needs from the business:** someone to review the vocabulary, a native Hindi and Marathi speaker, and restaurants willing to complete ingredient lists. This phase limits accuracy more than any model choice.

**Result (LLM off; offline and over the live local API, with identical scores)**

| | After A2 | After A3 |
|---|---|---|
| Fully correct | 87 | **91** |
| Asks or refers to staff instead of answering | 8 | 4 |
| Wrong | 3 | 3 |
| Exclusion turns answered correctly | 42 of 46 | **46 of 46** |

- `packages/shared/ingredients.json` holds 98 ingredients and families in five spellings. NestJS and Python both read it and share one set of test cases.
- On "no milk", a dish listing coconut milk stays, because longer names are matched first.
- The dish details form suggests what each listed ingredient is, and saving approves it. An approved match can add an ingredient but never hide one that the menu states.
- "The ingredient list is complete" needs a listed source before publishing. If the ingredients change, the kitchen must confirm again. The reply says the list is confirmed only when every offered dish is.
- Chat and the guest's list use the restaurant's approved dish names in the language of the question. The 20-dish table is now only a fallback for the demo menu.
- **Still open:** a person must approve the list, using [INGREDIENT_VOCABULARY_REVIEW.md](INGREDIENT_VOCABULARY_REVIEW.md). Hindi and Marathi texture and colour descriptions still exist only for the demo dishes. The new replies need a native speaker.

---

## A4. Small LLM for understanding

| Task | Ref |
|---|---|
| Give the model's answer format fields for wanted, excluded, budget and follow-up references | P1-3 |
| Call it when the rules aren't sure: negation, comparison, unknown words or mixed conditions | P1-3 |
| If the rules and the model disagree, use the stricter reading or ask | P1-3 |
| Use the rules if the model fails or is too slow | P1-3 |
| Compare rules only with rules plus LLM, on the 98 turns and half of the blind set | New |

**Done when**
- A deliberately wrong or hostile model response can't cause a broken limit or skip an allergy handoff.
- Rules plus LLM is clearly more accurate than rules only, with no new violations. **Otherwise the LLM stays off.**

**Approval needed:** the comparison makes real Gemini calls. It uses only made-up questions. Approved on 30 December 2026.

**Result (`gemini-3.1-flash-lite`)**

| Questions | Rules only: right / asks / wrong | Rules plus LLM: right / asks / wrong |
|---|---|---|
| 98 roadmap turns | 96 / 2 / 0 | **98 / 0 / 0** |
| 102 held-out questions, scored once | 52 / 43 / 7 | **97 / 5 / 0** |
| 98 questions used while building | 53 / 45 / 0 | 93 / 5 / 0 |

- The bar is met: clearly more accurate, with no new violations. It is still off until someone sets `TEXT_UNDERSTANDING_MODE=gemini` and `GEMINI_API_KEY` for the AI service.
- The rules always run first. The model is asked only when they ask back, find nothing or leave words unread: 8 of the 98 roadmap turns, but 86 of the 102 held-out questions, which were worded to be unusual.
- A call takes about 1.0 s (95th percentile 1.3 s) and uses about 600 input and 30 output tokens. Over the live local API, the median turn stayed at 164 ms and the 95th percentile rose to 1.7 s.
- The model gets the question, the dish names, the dishes just shown and the foods already excluded. It gets no prices or recipes, and it can't pick a dish or write a reply.
- It can add limits, and it can add a kitchen handoff. It can't remove an exclusion, price limit or handoff that the rules found. If it misses a food the guest seems to rule out, the waiter asks.
- If it fails, is slow or is out of allowance, the guest gets the rules' reply.
- The held-out run exposed three questions where the rules alone offered an excluded food, because they couldn't read the negation. The rules now ask instead. After that fix the rules alone score 54 / 46 / 2 on the held-out set. The two wrong replies are a missed mood and a repeated samosa, not a broken limit.

**Limits of this result**
- The 200 questions were written by one Gemini model and cross-checked by another. They don't replace questions from real guests, and all of them have now been seen, so A6 needs a new set.
- All of them are single questions about one 20-dish demo menu.
- Voice still uses the rules alone.

---

## A5. Better conversation

| Task | Ref |
|---|---|
| "Something cheaper than those" uses the prices just shown | P2-1 |
| "Less than", "above", "between" and "my budget is" | P2-2 |
| When nothing matches, name the limit responsible and offer to relax it, but never diet or safety | P2-3 |
| "Something similar to…" suggests a different dish with comparable taste and texture | P2-4 |
| Stop order commands from capturing questions such as "I'll have something that doesn't contain paneer" | New |

**Done when**
- At least 95% of follow-up turns are correct (7 of 13 today).
- All price tests pass.
- Every "nothing matches" reply names the reason.

**Result (LLM off)**

| | After A3 | After A5 |
|---|---|---|
| Fully correct | 91 | **96** |
| Asks or refers to staff instead of answering | 4 | 2 |
| Wrong | 3 | **0** |
| Follow-up turns correct | 12 of 13 | **13 of 13** |

- The two turns left, "Something tangy please" and "What can I order right now?", are answered when the A4 model is on.
- Price limits work in all three languages and Roman script, including common written amounts such as "पन्नास रुपये". NestJS also enforces the lowest price, when ranking and again when rechecking.
- When nothing fits, the reply names each limit and offers to relax one. A "yes" shows those dishes. Diet, exclusions and portions for a group are never offered for relaxing.
- "Similar to" compares recorded ingredients, taste and texture. If nothing is close enough, the waiter says so.
- **Still open:** the new Hindi and Marathi replies need a native speaker.

---

## A6. Voice and release check

| Task | Ref |
|---|---|
| Get the guest's actual words from the voice provider, compare them with the question the model wrote, and ask again if a "not" is missing | P2-5 |
| Test on real phones, in noise, in every supported language | New |
| Run the unused half of the blind set once, as the final check | New |
| Pilot in one restaurant, with staff reporting wrong answers | New |

**Done when**
- Every release target below is met on the unused questions.
- Voice and text give the same answer to the same words.

**Open risk:** whether the provider reliably supplies the guest's words hasn't been checked. If it doesn't, the waiter should read exclusions back before recommending.

---

## Targets

| Measure | Today | After A2 | Release (A6) |
|---|---|---|---|
| Exclusion turns that recommend an excluded item | 21 of 46 | **0** | **0** |
| Exclusion turns answered correctly | 10 of 46 | ≥ 95% | ≥ 98% |
| Allergy and medical phrases sent to the kitchen | 5 of 8 | 100% of the reviewed list | 100% |
| All turns fully correct | 40 of 98 | ≥ 75% | ≥ 90% |
| Follow-up turns correct | 7 of 13 | ≥ 85% | ≥ 95% |
| Invented dishes or prices | 0 | 0 | 0 |

"Today" is the current working tree, including uncommitted changes, with the LLM off. Targets are proposals. Zero violations in a test doesn't guarantee zero in real use, which is why the pilot is part of A6.

## Decisions

| # | Decision | Recommendation | Needed before |
|---|---|---|---|
| 1 | What does "without paneer" return? | Dishes that don't list paneer, worded that way. Allergies always go to the kitchen | A2 |
| 2 | Commit the current chat changes as they are? | No. Fix the two regressions first | A1 |
| 3 | Who reviews the vocabulary and translations? | A named person plus a native speaker | A3 |
| 4 | Approve paid Gemini tests? | Approved and done | A4 |
| 5 | Turn the A4 model on for text chat? | Yes, for the pilot restaurant first. It sends guests' questions to Google, so check the privacy notice before that | A6 |

## Left for later: speed and cost

Smaller prompts, reused connections, caching, fewer menu reads and an embeddings trial (P3-1 to P3-3). Existing time limits stay in place, so accuracy work can't leave a guest waiting indefinitely.

## What will still be imperfect

- An ingredient the restaurant didn't list can't be detected.
- TasteMate can never confirm that a dish is safe for an allergy.
- No system understands every sentence. The aim is to ask rather than guess.
