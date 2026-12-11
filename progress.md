# TasteMate progress

Updated 11 December 2026.

| Phase | Status | Evidence and remaining work |
| --- | --- | --- |
| 01 · Workspace, contracts and CI | Foundation delivered | The NestJS API, Next.js web app, FastAPI AI service, and Python SQS worker share local smoke and CI checks. The roadmap exit gate still requires enforced PR checks on `dev`. See [Phase 01](docs/phases/phase-01.md). |
| 02 · Voice feasibility | Closed with a text-first decision | Synthetic fixture calls completed on the primary Sarvam/Gemini route and OpenAI text fallback. Physical-phone Marathi slot accuracy, false stops, and client playback latency remain unverified. Native routes still need to demonstrate that they withhold recommendations until validation. See the [decision](docs/phases/phase-02.md) and [benchmark protocol](docs/phases/phase-02-protocol.md). |
| 03 · Outlet admin sign-in and tenant isolation | Closed under the revised scope | Each outlet has one login ID and password for its manager or chef. Waiters can view a shortlist on the diner’s phone without signing in. The outlet session scopes access to that outlet. Seven PostgreSQL integration tests and a local web/API sign-in and sign-out smoke test passed. See [Phase 03](docs/phases/phase-03.md). |
| 04 · Catalogue and chain ownership | Closed · Verified locally | Outlet admins can maintain their menu draft and set or clear inherited prices. PostgreSQL verified chain inheritance and outlet isolation. A 390 px browser smoke test verified the editing flow. See [Phase 04](docs/phases/phase-04.md). |

`voice_enabled` and `text_chat_enabled` both default to OFF. The [product plan](docs/ai-better-plan.html) and [roadmap](docs/ai-better-implementation-roadmap.html) reflect the outlet-admin model.

## Manual milestone 1 · Through Phase 04

Implementation and local verification are complete. Owner sign-off on a phone is pending. Sign in at `/admin/login`, choose **Edit menu draft**, and add a category, dish, variant and add-on. Save and reopen the draft, then change a price. With a chain test outlet, set a local override and clear it to restore the inherited price. Sign out and confirm the editor requires sign-in.

Record feedback here before starting Phase 05. See the [manual testing milestones](docs/ai-better-implementation-roadmap.html#manual-checkpoints) for later checkpoints.
