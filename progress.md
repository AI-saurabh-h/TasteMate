# TasteMate progress

Updated 14 December 2026.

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

`voice_enabled` and `text_chat_enabled` both default to OFF. The [product plan](docs/ai-better-plan.html) and [roadmap](docs/ai-better-implementation-roadmap.html) reflect the outlet-admin model.

The [Phase 11 readiness audit](docs/phases/phase-11-readiness-audit.md) records the verified QR freshness issue, the hosted CI evidence gap, and test cases for the next hardening pass.

## Manual milestone 1 · Through Phase 04

Implementation and local verification are complete. The owner reported that the Phase 08 manual preview worked. Sign in at `/admin/login`, choose **Edit menu draft**, and add a dish by entering its name and price. Save and reopen the draft, then change a price. Sign out and confirm the editor requires sign-in.

Record the Phase 04 phone feedback here when available. See the [manual testing milestones](docs/ai-better-implementation-roadmap.html#manual-checkpoints) for later checkpoints.

**Current scope** covers one restaurant per installation. The editor carries forward existing menu items at their effective prices. Chain and multi-outlet features are deferred.

## Voice is the next priority

The owner reported that the private voice test worked on the demo menu. The preview uses the current published menu and live availability. It accepts a
short recorded Marathi or English question and speaks a validated dish price.
A typed question uses the same validation path. The preview is opt-in, and
public menu voice remains gated on the existing device and admission checks.
[Voice preview setup and verification](docs/phases/voice-preview.md)
