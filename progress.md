# TasteMate progress

Updated 17 December 2026.

| Phase | Status | Evidence and remaining work |
| --- | --- | --- |
| 01 · Workspace, contracts and CI | Foundation delivered | The NestJS API, Next.js web app, FastAPI AI service, and Python SQS worker share local smoke and CI checks. The roadmap exit gate still requires enforced PR checks on `dev`. See [Phase 01](docs/phases/phase-01.md). |
| 02 · Voice feasibility | Closed with a text-first decision | Synthetic fixture calls completed on the primary Sarvam/Gemini route and OpenAI text fallback. Physical-phone Marathi slot accuracy, false stops, and client playback latency remain unverified. Native routes still need to demonstrate that they withhold recommendations until validation. See the [decision](docs/phases/phase-02.md) and [benchmark protocol](docs/phases/phase-02-protocol.md). |
| 03 · Outlet admin sign-in and tenant isolation | Closed under the revised scope | The restaurant has one login ID and password for its manager or chef. Waiters can view a shortlist on the diner’s phone without signing in. The outlet session scopes access to that outlet. Seven PostgreSQL integration tests and a local web/API sign-in and sign-out smoke test passed. See [Phase 03](docs/phases/phase-03.md). |
| 04 · Single-restaurant catalogue | Closed · Verified locally | One restaurant admin maintains one menu draft with a name and price for each dish. The setup command rejected a second restaurant in a local check. All 12 API and web tests passed, including 7 PostgreSQL integration tests. A preview smoke test verified that a dish name and ₹125.50 survived saving and refreshing. See [Phase 04](docs/phases/phase-04.md). |
| 05 · Dish profiles and menu declarations | Software gate verified locally | The separate Dish details screen saves profiles and reviews the current draft revision. The phone-sized browser test verified that missing declarations block approval, only approved facts appear in the guest preview, and edits clear approval. Confirm the real restaurant’s labelling obligations before activating publication. |
| 06 · Dish photos and short videos | Verified locally | Admins upload and approve one photo and one short clip per dish. Originals stay private, and the guest preview fetches a video only after a tap. Local tests covered rejected and interrupted uploads, outlet isolation, replacement, and removal. See [Phase 06](docs/phases/phase-06.md). |
| 07 · Menu import and extraction | Verified locally | CSV, digital PDF and photo OCR run through the SQS worker. Admins can correct and select suggested rows before adding them to the draft. A browser test verified replacement, an interrupted worker claim, and stable POS ID updates. See [Phase 07](docs/phases/phase-07.md). |
| 08 · Approval, localization and versioned publication | Verified locally | An admin can publish an approved menu, include separately approved dish name translations, and restore an earlier snapshot as a new version. PostgreSQL and a phone-sized browser verified source fallback, draft isolation and rollback. See [Phase 08](docs/phases/phase-08.md). |
| 09 · Public QR menu and mobile browsing | Software verified locally | The admin can create, print and replace a QR card. The guest menu shows the published version, supports English, Hindi and Marathi, and fetches video on tap. A throttled Chromium test verified QR decoding, retirement and outage fallback and measured 144 KB compressed JS/CSS and 0.69 s p75 LCP. CloudFront and physical-phone checks are pending. See [Phase 09](docs/phases/phase-09.md). |
| 10 · Live availability and service windows | Verified locally | The admin can mark a published dish sold out for today or until cleared, and set daily serving hours. The QR menu updates without republishing. The private voice tester rechecks availability before releasing an answer. See [Phase 10](docs/phases/phase-10.md). |
| 11 · Guest session, privacy and text shell | Verified locally | Guests can start an anonymous text chat from a published QR menu. Redis enforces four-hour expiry and rate limits, and guests can delete optional redacted review records after closing chat. A phone-sized browser verified the fixed reply, deletion, and menu browsing during throttling. See [Phase 11](docs/phases/phase-11.md). |
| 12 · Deterministic eligibility, prices and ranking | Implemented · Acceptance pending | Session-bound NestJS contracts rank approved dishes and recheck selections against current price, stock, group constraints, and budget. See [Phase 12](docs/phases/phase-12.md). |
| 13 · Grounded multilingual text conversation | Implemented · Acceptance pending | The text graph uses approved menu facts, a staff handoff for food-safety questions, and a final NestJS recheck before release. The public text flag defaults to OFF. See [Phase 13](docs/phases/phase-13.md). |
| 14 · Shortlist, waiter view and feedback | Implemented · Acceptance pending | Diners can save dishes and extras, review live totals, and show a large-type shortlist to staff. Optional feedback and a diner-shared kitchen confirmation expire with the guest session. See [Phase 14](docs/phases/phase-14.md). |
| 15 · Voice admission, usage and controls | Verified locally with a mock stream | A single-use pass is required before streaming. Manager policy, Redis capacity and Postgres usage reservations enforce the limits. A platform pause stopped an active mock stream while text remained available. Guest voice defaults to off. See [Phase 15](docs/phases/phase-15.md). |
| 16 · Interruptible guest voice | Implemented for gated testing | Guests can record a question, read captions, play or stop a checked audio reply, reconnect, and switch to typing. The flow uses the same menu checks as text chat. Public voice stays off until physical-phone and provider acceptance passes. See [Phase 16](docs/phases/phase-16.md). |
| 17 · POS sales CSV and outlet reconciliation | Verified locally | Managers can import completed sales, refunds and voids, map POS IDs, and review exact outlet totals, unmapped events, and data freshness. A phone-sized browser exercised CSV upload through SQS and verified the reconciled totals after re-import. See [Phase 17](docs/phases/phase-17.md). |
| 18 · Dashboard, usage alerts and adoption | Software verified locally · Owner check pending | The Pilot dashboard shows guest activity, independently recorded POS sales, menu health, and voice allowance. Local tests covered report permissions, a sold-out action, the QR kit and both help pages, and one simulated email delivery. A restaurant manager still needs to interpret and act on the report unassisted. See [Phase 18](docs/phases/phase-18.md). |
| 19 · Entitlements and manual pilot invoicing | Verified locally | The restaurant can view its pilot state, voice balance, and GST invoice references. An operations-only ledger controls renewals and credits. Suspension preserves the public QR menu. Paid activation awaits approved outlet terms and labelling. See [Phase 19](docs/phases/phase-19.md). |
| 20 · Production readiness and release candidate | Local release candidate · Production gate open | Mumbai Terraform, release images, a synthetic check, alert wiring, and a rollback procedure are in place. Local graph, privacy, browser, and restore checks passed. AWS staging drills, independent assessment, and outlet and operations approvals remain. Voice stays off. See [Phase 20](docs/phases/phase-20.md). |
| 21 · Frontend UX and visualizations | Frontend verified locally · Pilot acceptance pending | The QR menu has a mobile-first design with localized search, vegetarian and live availability filters, and persistent navigation between the menu, chat, and shortlist. The manager dashboard gives menu editing, publishing, availability, and QR access priority. The Pilot dashboard has a keyboard-operable chart for questions, recommendations, and saves. See the [frontend design review](docs/frontend-design.md). |

`voice_enabled` and `text_chat_enabled` both default to OFF. The [product plan](docs/ai-better-plan.html) and [roadmap](docs/ai-better-implementation-roadmap.html) reflect the outlet-admin model.

The [Phase 11 readiness audit](docs/phases/phase-11-readiness-audit.md) records the verified QR freshness issue, the hosted CI evidence gap, and test cases for the next hardening pass.

## Manual milestone 1 · Through Phase 04

Implementation and local verification are complete. The owner reported that the Phase 08 manual preview worked. Sign in at `/admin/login`, choose **Edit menu draft**, and add a dish by entering its name and price. Save and reopen the draft, then change a price. Sign out and confirm the editor requires sign-in.

Record the Phase 04 phone feedback here when available. See the [manual testing milestones](docs/ai-better-implementation-roadmap.html#manual-checkpoints) for later checkpoints.

This milestone covered one restaurant per installation. The editor carries forward existing menu items at their effective prices.

## Consolidated frontend walkthrough

1. Sign in and use the main dashboard to edit a dish price, publish the menu, and mark a dish sold out. Open the restaurant QR from the same dashboard.
2. On a phone, browse the QR menu in English, Marathi, and Hindi. Search for a dish, try **Vegetarian** and **Available now**, use a chat suggestion, and open the saved shortlist for staff.
3. In **Pilot dashboard**, switch between **Asked about**, **Recommended**, and **Saved**. Compare the chart with the exact dish breakdown, review POS sales independently, and check the voice usage and billing displays.

Automated Chromium checks covered the 390 px guest menu, search and empty results, typed chat, desktop manager navigation, keyboard chart controls, billing, and POS reconciliation. A one-dish synthetic menu measured 0.54 s p75 LCP and 149 KiB of Next.js static transfers in four cold throttled Chromium loads. The manual phone walkthrough and live pilot acceptance are pending.

The redesigned menu passed Chromium checks at 320–1440 px, including language switching, keyboard navigation, and availability changes while a filter was active. The web production build, lint, typecheck, and five unit tests passed.

## SaaS rollout

**Phase 1 · Tenant foundation verified locally.** Operators can provision independent restaurants with one manager login each. PostgreSQL registers a private schema for each tenant. Tests verified onboarding, separate manager scopes, database permissions, and rollback on a duplicate login.

**Phase 2 · Restaurant data migration verified locally.** Fourteen tables now store restaurant rows in tenant schemas. Tests verified that two managers can publish independently, QR menus keep their own media and live stock, and worker and database access stays scoped. The upgrade rehearsal preserved an existing restaurant’s published menu, QR and table data. Shared-environment deployment is pending. [SaaS rollout and acceptance checks](docs/saas-rollout.md#phase-2-restaurant-data-migration)

**Phase 3 · Platform admin verified locally.** TasteMate operators can onboard restaurants, create and assign plans, and pause or resume AI per restaurant. The console records each change. Managers can view their own plan and voice usage, and paused restaurants retain browse-only QR menus. PostgreSQL, Redis, and Chromium checks passed. Shared-environment deployment is pending. [Platform setup and verification](docs/saas-rollout.md#phase-3-platform-admin)

**Phase 4 · AI metering verified locally.** Text and voice share a monthly token allowance per restaurant. PostgreSQL holds tokens before Gemini or OpenAI calls and reconciles each receipt once. The QR menu stays browsable at exhaustion, and Sarvam speech time uses the existing voice allowance. PostgreSQL, Redis, mocked-provider and Chromium checks passed. Shared-environment deployment is pending. [Metering and verification](docs/saas-rollout.md#phase-4-ai-metering)

## Voice testing

The owner reported that the private voice test worked on the demo menu. The preview uses the current published menu and live availability. It accepts a
short recorded Marathi or English question and speaks a validated dish price.
A typed question uses the same validation path. The preview is opt-in, and
public menu voice remains gated on the existing device and admission checks.
[Voice preview setup and verification](docs/phases/voice-preview.md)
