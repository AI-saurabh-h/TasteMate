# TasteMate current architecture

How the system works today, as read from the code on 30 December 2026 (`feature/gemini-live`, HEAD `ec7edef`, plus uncommitted changes).

- **This document** describes what exists.
- **[TASTEMATE_ARCHITECTURE_ANALYSIS.md](TASTEMATE_ARCHITECTURE_ANALYSIS.md)** covers what is wrong, the test results and the improvement plan.
- **[ai-better-plan.html](ai-better-plan.html)** and the **[roadmap](ai-better-implementation-roadmap.html)** remain the source of truth for product intent.

The guest chat, ranking and data sections were checked by running the local app. Managed voice, AWS and billing were read from code only.

---

## 1. The system at a glance

```mermaid
flowchart LR
  GUEST["Guest phone<br/>QR menu, chat, shortlist"] --> WEB
  MANAGER["Restaurant manager<br/>/admin"] --> WEB
  OPERATOR["TasteMate operator<br/>/platform"] --> WEB
  WEB["apps/web<br/>Next.js :3000"] --> API["apps/api<br/>NestJS :3001"]
  WEB -->|speech and managed voice| AI["services/ai<br/>FastAPI :3002"]
  API -->|text turn| AI
  AI -->|candidates, recheck,<br/>token metering, voice leases| API
  API --> PG[("PostgreSQL")]
  API --> REDIS[("Redis<br/>guest sessions")]
  API --> S3[("S3<br/>dish media")]
  API --> SQS[["SQS jobs"]]
  SQS --> WORKER["apps/worker<br/>Python :3003"]
  WORKER --> PG
  WEB -.->|voice trial| GOOGLE["Google Gemini, WaveNet"]
  AI -.->|optional| PROVIDERS["Gemini, OpenAI, Sarvam"]
```

| Part | Responsibility | Must not do |
|---|---|---|
| `apps/web` | Pages, cookies, microphone, playback | Decide menu facts |
| `apps/api` | **Authority** on menu, prices, stock, ranking, tenants, sessions, billing | Interpret free-form questions (one exception: order commands, section 4) |
| `services/ai` | Understand the question, choose from allowed dishes, write the reply | Invent facts or skip the recheck |
| `apps/worker` | Menu and sales imports, voice budget alerts | Serve guests |

**The central rule:** Python may *select*, but only NestJS can *approve*. Every recommendation is rechecked before the guest sees it.

---

## 2. Data

### Tenancy

- One tenant is one restaurant, with one outlet and one manager login.
- Restaurant tables are partitioned. Each restaurant's rows live in its own `restaurant_…` schema.
- Row-level security uses the tenant, outlet and user set inside each transaction (`tenant-transaction.ts`).
- Guests have no account. The 16-character QR code identifies the restaurant.

### Menu lifecycle

```mermaid
flowchart LR
  IMP["Import CSV, PDF or photo<br/>name + price only"] --> D["Draft"]
  EDIT["Manual entry<br/>ingredients, taste, diet"] --> D
  D --> REV["Manager review<br/>menu-review.ts"]
  REV --> PUB["Publish<br/>immutable version"]
  PUB --> SNAP[("menu_versions.snapshot<br/>JSONB")]
  SNAP --> READ["Guest read by QR code"]
  STOCK[("dish_availability<br/>stock, serving hours")] --> READ
```

Chat always reads the **published snapshot plus live availability**, never the draft.

### A dish as chat sees it

| Group | Fields |
|---|---|
| Basics | `id`, `name`, `pricePaise` |
| Free text | `ingredients`, `allergens`, `texture`, `gravy`, `aroma`, `colour`, `temperature`, `prepStyle`, `occasion`, `portion` |
| Scores, 1 to 10 | `sweetness`, `sourness`, `bitterness`, `saltiness`, `umami`, `heat` |
| Declarations | `menuMark` (veg/non-veg), `containsEgg`, `calories` |
| `recommendation` | `aliases`, `serves`, `diets` (vegan, Jain), `excludedIngredients`, `includedSides`, `textures`, `pairingDishIds` |
| `recommendation.demo` | Made-up demo data: tags, minutes, rating, protein, richness, oiliness |

**Demo data matters.** Preferences such as "quick", "comfort" and "rich" depend on `demo.tags`. A real restaurant without that block gets noticeably weaker recommendations.

### Guest session (Redis)

| Rule | Value |
|---|---|
| Lifetime | 4 hours, fixed from the start |
| Questions | 6 per minute per session |
| New sessions | 75 per minute per QR code |
| Turns at once | 1. A late result for an ended turn is rejected |
| Stored | Structured preferences, shortlist, last outcome. **Not the conversation text** |
| Optional review record | Redacted, kept 14 days, only with consent |

**Conversation memory** (`TurnMemory` in Python, `boundedMemory` in TypeScript; both must list a field for it to survive):

- *Preferences:* diet, budget, party size, heat, course, texture, light or filling.
- *References:* last shown, last offered, shown and rejected dishes; last detail asked; search focus (hashed menu words).
- *State:* kitchen check needed, awaiting party size, greeted, pending side dish.
- *Missing:* **excluded ingredients.**

---

## 3. A typed question, step by step

```mermaid
sequenceDiagram
  participant W as Next.js
  participant N as NestJS
  participant R as Redis
  participant P as Python graph
  W->>N: POST /v1/guest/sessions/:code/turn
  N->>R: begin turn, load memory
  N->>N: check menu and billing, try order command
  N->>P: POST /internal/text-turn
  P->>P: safety gate, interpret
  P->>N: recommendation-candidates (intent)
  N-->>P: eligible, ranked dishes
  P->>P: keyword match, choose up to 2
  P->>N: recommendation-check (per dish)
  N-->>P: verified, or a reason
  P-->>N: reply, cards, memory
  N->>R: finish turn, save memory
  N-->>W: reply and cards together
```

Measured locally with the LLM off: median 108 ms, 95th percentile 155 ms.

**Optional second pass (A4, off by default).** With `TEXT_UNDERSTANDING_MODE=gemini`, `run_text_turn` runs the graph with the rules first. If the rules are unsure, it asks a small model what the guest meant and runs the graph once more with that reading. The rules' limits stay in force, and NestJS checks every dish as before.

### Inside the Python graph (`text_turn.py`)

| Node | What it does |
|---|---|
| *(before the graph)* | Answers praise, jokes, weather and "are you a bot?" directly |
| `safety_gate` | Keyword patterns for allergy and safety. Sends to `handoff` |
| `interpret` | `local_interpret` turns text into an action and an `Intent` using regular expressions. Calls the LLM only if enabled |
| `fetch_candidates` | Gets eligible dishes, matches words (`MenuIndex`), resolves "it" and "the second one" (`follow_up.py`), applies remembered preferences |
| `compose` | Chooses up to two dishes |
| `recheck` | Asks NestJS to verify each choice, and verifies the arithmetic again |
| `phrase` | Optionally picks a lead-in |
| `render` | Fills templates from checked values; updates memory |
| `clarify`, `explain_gap`, `handoff` | The three ways to end without a recommendation |

**Actions:** recommend, more, lookup, describe, compare, pairing, popular, clarify, handoff, hello, thanks.

### Ranking in NestJS (`ranking.ts`)

1. **Remove** dishes that are unavailable, over budget, explicitly excluded by ID, or that fail a *required* rule.
2. **Score** preferred rules, taste distance, demo relevance, pairings and portion coverage.
3. **Break ties** by light preference, then lowest price, then ID.

With no preference stated, price decides. That is why Naan and Vada Pav appear so often.

`recheckSelection` applies the same `fit()` rules again and also checks that the menu version and stock have not changed.

### Languages

- Replies: English, Hindi, Marathi, and Roman-script Hindi and Marathi.
- `style_for` picks the style per question from marker words.
- Dish names in Hindi and Marathi come from the translations the restaurant approved (since A3). A table for the 20 demo dishes is the fallback. Texture and colour wording is still **hard-coded for the 20 demo dishes**.
- Ingredient names and families are in `packages/shared/ingredients.json`. NestJS and Python both read it.

---

## 4. Order commands and the shortlist

`order-turn.ts` runs **before** the AI. Phrases such as "add two samosas" or "remove the naan" are matched by regular expressions in NestJS and change the shortlist directly.

- It may offer one approved side dish per session.
- It steps aside for allergy words, "without" and "बिना".
- The shortlist is not an order. The guest shows the waiter view to staff.
- **Side effect:** "I'll have something that doesn't contain paneer" is read as an add command and gets "Which dish on the menu should I change?"

---

## 5. Voice

Five routes exist. All guest routes use the same text engine, so an understanding error affects all of them.

| Route | Speech to text | Speech output | Where it is allowed |
|---|---|---|---|
| **Gemini Live** (`?voice=live`) | Gemini writes the question into a `check_menu` call | Gemini reads the reply; played only if its transcript matches. Otherwise WaveNet | Development, demo menu only |
| **Flash-Lite + WaveNet** (`?voice=flash`) | Gemini transcribes one clip | WaveNet | Development, demo menu only |
| **Classic** (`?voice=classic`) | Browser, or an OpenAI recording for Hindi and Marathi | OpenAI if enabled, else the browser | Development |
| **Managed push-to-talk** (`live_voice.py`) | Sarvam, or a mock | Sarvam, or a mock | Intended for production; off by default |
| **Manager preview** (`/admin/voice-test`) | Sarvam or mock | Sarvam or mock | Signed-in manager |

### Managed voice controls

The production route adds an admission layer: a bot check, a short-lived pass, a lease with heartbeat, monthly minutes, per-outlet hours and caps, and manager and platform pause. The answer is rechecked after audio is generated and before it is released.

---

## 6. AI providers

| Setting (`TEXT_PROVIDER_MODE`) | Behaviour |
|---|---|
| `rules` **(current local setting)** | No model call |
| `gemini` | Gemini plans the turn. For English, Hindi and Marathi, failure falls back to rules |
| `openai` | OpenAI plans the turn |
| `local` | Small local classifier for preference labels only |

**What a model may do:** suggest dish IDs from the supplied list, pick tags, name a requested ingredient, flag caution, and propose an opening phrase that must match an approved pattern.

**What it may not do:** state facts or prices, add dishes, or remove a restriction found by the rules.

**Metering:** each call first reserves its maximum tokens from the restaurant's allowance through NestJS, then settles actual use. Without allowance the guest can still browse the menu.

There are **no embeddings and no vector database**. Search is structured filtering plus exact and near-spelling word matching.

---

## 7. Background work, security and operations

| Area | How it works |
|---|---|
| Jobs | API records a job, sends its ID through SQS, and the worker checks tenant ownership before processing |
| Service trust | Internal endpoints need a workload token *and* an active guest turn |
| Guest token | HTTP-only cookie. Redis stores only a hash of it as the key |
| Failure behaviour | If the AI service is down, the guest gets a fixed "browse the menu or ask staff" message |
| Billing states | Trial and active: all features. Grace: text only. Suspended: browse only |
| Observability | OpenTelemetry timing and outcomes per graph step, without guest text |
| Activity report | Counts of dishes asked about and recommended |
| Local infrastructure | Docker Compose: PostgreSQL 16, Redis 7, LocalStack (S3, SQS) |
| AWS definition | Terraform for ECS, load balancer, RDS, ElastiCache, S3, SQS and alarms. Whether it is deployed was not checked |

---

## 8. Where to look in the code

| To change… | Open |
|---|---|
| Question understanding | [`text_turn.py`](../services/ai/text_turn.py): `local_interpret`, `interpret` |
| What the A4 model is asked, and how its answer is checked | [`understanding.py`](../services/ai/understanding.py), and `use_meaning` in [`text_turn.py`](../services/ai/text_turn.py) |
| Exclusions, prices, "similar to", "nothing matches" | [`negation.py`](../services/ai/negation.py), [`price_limits.py`](../services/ai/price_limits.py), [`similar.py`](../services/ai/similar.py), [`no_match.py`](../services/ai/no_match.py) |
| Accuracy scoring | [`test_answer_accuracy.py`](../services/ai/test_answer_accuracy.py), [`evaluate_understanding.py`](../services/ai/evaluate_understanding.py) |
| Allergy detection | [`safety.py`](../services/ai/safety.py) and `gate` in [`text_turn.py`](../services/ai/text_turn.py) |
| Ingredient and name matching | [`menu_retrieval.py`](../services/ai/menu_retrieval.py): `MenuIndex.find` |
| Eligibility and ranking | [`ranking.ts`](../apps/api/src/recommendations/ranking.ts): `fit`, `rankCandidates`, `recheckSelection` |
| Request format | [`text_turn_models.py`](../services/ai/text_turn_models.py) and [`recommendation.dto.ts`](../apps/api/src/recommendations/recommendation.dto.ts) |
| Conversation memory | `TurnMemory` in the models file and `boundedMemory` in [`text-reply.ts`](../apps/api/src/guest-chat/text-reply.ts) |
| Reply wording | [`text_waiter.py`](../services/ai/text_waiter.py), [`local_menu.py`](../services/ai/local_menu.py) |
| LLM instructions | [`waiter_plan.py`](../services/ai/waiter_plan.py) |
| Order commands | [`order-turn.ts`](../apps/api/src/guest-chat/order-turn.ts) |
| Dish fields | [`catalogue.dto.ts`](../apps/api/src/catalogue/catalogue.dto.ts), [`menu-review.ts`](../apps/api/src/catalogue/menu-review.ts) |
| Browser voice | [`google-voice.ts`](../apps/web/app/menu/%5Bcode%5D/chat/google-voice.ts), [`google-provider.ts`](../apps/web/app/menu/%5Bcode%5D/chat/google-provider.ts) |

---

## 9. Findings in brief

Evidence and fixes are in the [analysis](TASTEMATE_ARCHITECTURE_ANALYSIS.md).

**Sound and worth keeping**
- NestJS is the only authority on facts, and every recommendation is rechecked.
- Replies and cards come from the same checked data. No invented dishes appeared in 98 test turns.
- No vector database, which suits menus of this size.
- Tenant isolation, token metering and limited data retention.

**Needs to change**

| # | Finding | Effect |
|---|---|---|
| RC1 | An ingredient mentioned is assumed to be wanted | "Anything but paneer" recommends paneer |
| RC2 | Negation is handled in three places that disagree | The same request gets four different outcomes |
| RC3 | Limits that are not understood are dropped silently | "Paneer under ₹100" returns Naan |
| RC4 | Exclusions are not remembered | Paneer returns on a later turn |
| RC5 | The recheck sees only the extracted request | Wrong dishes are marked "verified" |
| RC6 | The LLM format cannot express an exclusion | Turning on the LLM does not help |
| RC7 | Safety detection depends on keywords | "I react badly to milk" recommends milk desserts |

**Data gaps:** ingredients are incomplete free text, there are no ingredient synonyms or derived ingredients, and imports capture only names and prices.
