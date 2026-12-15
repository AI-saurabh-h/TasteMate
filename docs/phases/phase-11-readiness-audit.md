# TasteMate readiness audit through Phase 11

**Reviewed 14 December 2026 against `dev` at `fcce7dc`.** Four independent
Codex agents reviewed foundation and admin access, catalogue and publishing,
QR and guest privacy, and voice. I consolidated their findings, reran the
local workspace and browser checks, and added HTTP and Redis regression tests.
[Roadmap](../ai-better-implementation-roadmap.html) · [Progress](../../progress.md)

The single-restaurant workflow is ready for local demos. Before building
Phase 12 on top of it, I would close the verified menu freshness defect and
make the core browser flow a required PR check. The actual pilot also needs
physical-device, restaurant labelling, and guest data-retention sign-off.
Phase 02's Text-first decision allows Phase 12 to proceed with public voice
off. The private voice demo supplies feasibility evidence.

## Findings and acceptance criteria

| Priority | Finding | Evidence to close it |
| --- | --- | --- |
| Before Phase 12 | **An open QR menu can keep an old price or a retired menu visible.** A Chromium test kept ₹100 on screen after revision 2 changed it to ₹200 and again after the QR endpoint returned 404. A fresh navigation showed the new price or 404. The poll currently groups version changes and failures into the same unknown-stock state. [Stock polling](../../apps/web/app/menu/%5Bcode%5D/stock.tsx#L41) | An open tab detects a new revision and refreshes or prompts the guest to load it. A retired QR shows the unavailable state and removes old prices and actions. A temporary outage still shows the last verified menu with a freshness notice while eligible. |
| Before Phase 12 | **Full hosted CI evidence is missing for the current build.** GitHub reported `dev` as unprotected with no active branch rules. The hosted run on this commit passed standalone secret scanning. The last recorded full PR run predates the current build. The two negative PR scenarios have local evidence. [Hosted scan](https://github.com/AI-saurabh-h/TasteMate/actions/runs/49310004314) · [Phase 01 report](phase-01.md) | Run a PR that changes this code and require the hosted checks on `dev`. Confirm each negative control in an isolated PR using generated fixture values. Record PR, check name, result, and commit. |
| Before Phase 12 | **The main browser journey is missing from the repository's automated suite.** The local browser harness can publish a test menu and verify signed-out chat, receipt deletion, and throttling. PR smoke checks service and dependency health. [CI](../../.github/workflows/ci.yml) · [Smoke](../../infra/ci-smoke.sh) | A checked-in browser suite runs on a clean stack in PR CI. It signs in with the restricted DB role, creates and publishes an approved dish, scans the QR in a fresh context, updates availability, and verifies chat privacy and fallback. Any retry records the original failure and retains the trace. |
| Before wider use | **Large draft saves hit a lower transport limit than the product allows.** A signed-in request saved 10 dishes. The same endpoint rejected 300 dishes with ordinary profiles at 152,197 bytes with HTTP 413. The stored revision stayed intact. The catalogue allows 300 dishes and submits the whole draft. [Draft schema](../../apps/api/src/catalogue/catalogue.dto.ts#L222) · [Bootstrap](../../apps/api/src/main.ts#L12) | Save a 300-dish fixture with ordinary profiles and update one price by one paise. Confirm all stable IDs survive, and rejected payloads leave the last saved revision intact. Define tested item and byte ceilings together. |
| Before pilot | **Review and retention controls need deployment evidence.** PostgreSQL tests cover missing labels, egg classification and private provenance. The code uses a labelling environment switch, and the local Redis instance has periodic snapshotting enabled. The plan requires guest checkpoint storage without backups or snapshots. [Publication policy](../../apps/api/src/publication/publication.service.ts#L233) · [Retention plan](../ai-better-plan.html#s4) | Record the restaurant's approved policy, approver and date. Verify these facts stay internal. Verify guest Redis persistence and backup policy on the pilot stack, inspect Redis for raw text, and prove session and review deletion survive restart. |
| Before pilot | **Media and import failure recovery need stronger coverage.** The media proxy re-fetches the upstream clip for each byte-range request. A claimed import can remain processing after the grant is revoked. Parser checks found that Marathi numerals and grouped prices can require manual correction. [Range handling](../../apps/web/app/menu/%5Bcode%5D/media/%5Bid%5D/%5Bpart%5D/route.ts#L15) · [Import grant check](../../apps/api/migrations/0006_menu_imports.sql#L63) | Measure actual transferred bytes on a slow phone. Verify private partial uploads are cleaned. Make an abandoned import observable and recoverable without applying stale output, and document unsupported number formats or normalize them with fixtures. |
| Before pilot | **Guest chat can mix interface and reply languages on resume.** The URL controls the page language and the session controls the stored reply language. [Chat page](../../apps/web/app/menu/%5Bcode%5D/chat/page.tsx#L27) · [Chat controller](../../apps/api/src/guest-chat/chat.controller.ts#L127) | Start in English and reopen in Marathi or Hindi with the same cookie. Confirm the notice, controls and fixed reply agree on language. Verify deletion still works after switching locale, closing chat, or retiring the QR. |
| Before public voice | **The demo and provider fixtures do not establish voice performance.** The private tester buffers push-to-talk audio. Its mock generates silence. A fake selector returning a valid dish ID for an allergy question led to a normal price caption during the audit. [Private voice tests](../../services/ai/test_menu_voice.py) · [Voice protocol](phase-02-protocol.md) | Enforce a deterministic staff handoff for allergy or gluten-free questions before recommendation generation. Prove native output withholding and meet the phone benchmark below before enabling customer voice. Rotate any provider keys previously shared in chat before a live retest. |

## Test cases to keep

Use a disposable restaurant with two staff browser tabs and two signed-out
guest contexts. Include one vegetarian dish, one egg dish, one unreviewed
dish, a renamed Marathi dish, and a dish priced ₹125.50. Use local
PostgreSQL, Redis and S3/SQS, and fake AI adapters. A case below describes
the expected outcome. Where an issue is listed above, the corresponding
test belongs with the fix so the required PR suite stays green.

| ID | Scenario | Pass condition | Where to run |
| --- | --- | --- | --- |
| 01-A | Install frozen pnpm and uv lockfiles from a fresh checkout, generate contracts twice, migrate a clean DB and start all four services with dev-only credentials. | Build, contracts and smoke pass. A restricted runtime account completes sign-in and a DB-backed menu request. | PR integration |
| 01-B | In isolated CI trials, remove an existing API route from the spec and submit a generated secret-scanner fixture or a dummy ignored env file. | The schema change fails compatibility after regeneration, and the secret/env case fails its check. Branch rules block merge while a required check fails. | GitHub PR |
| 02-A | Fake provider picks an unknown ID, a sold-out dish, or a known dish after receiving an allergy question. Change stock during TTS and cancel an earlier turn. | Unknown IDs, stale or cancelled output and unsafe recommendations never reach playback. Allergy questions go to staff. | Python and HTTP |
| 02-B | Sign in on Android Chrome and iPhone Safari, deny the mic, block autoplay and interrupt the network during a private preview question. | Marathi and English answers use the published price. Typed input and the readable caption still work. Errors clear stale audio. Signed-out or expired sessions cannot call the preview. | Phone and browser |
| 03-A | Sign in, navigate to the editor, reload, then sign out or revoke access in another tab. | Reload preserves a valid session. Revocation and sign-out stop subsequent reads and writes. A signed-out QR guest still browses. | Browser with PostgreSQL |
| 03-B | Concurrently try to provision two outlet admins in a single installation. Reuse one pooled connection across synthetic scopes, including after rollback. | Exactly one outlet is provisioned. A wrong scope, worker retry after revocation, and a privileged runtime DSN all fail closed. | PostgreSQL |
| 04-A | Add a name and ₹0.01, update to ₹199.99, reopen, then try a negative price, a third decimal and a stale second-tab save. | Paise round-trip exactly, invalid submissions leave the stored price in place, and stale saves prompt reload. Legacy dishes retain their stable ID and effective price. | API and browser |
| 04-B | Submit 300 populated dishes and change one price by one paise. | The supported-size menu saves and reopens without dropping fields. A truly oversized menu gets an actionable error and does not change the draft. | API and browser |
| 05-A | Save taste values 1, 10, blank and N/A, plus an out-of-range value. Leave an allergen declaration incomplete, then correct it and approve. | Values remain distinct, invalid input is rejected, incomplete regulated dishes are blocked, egg labelling is correct and the guest never sees internal provenance. Editing invalidates approval. | API and browser |
| 06-A | Upload real photo and video fixtures, interrupt the upload or inject a storage write error, replace an approved clip and try a stale approval. | Draft, rejected, removed and partial assets stay private. Cleanup removes orphaned bytes and only the current approved clip is served. | API and S3 |
| 06-B | Open a QR page and seek within a near-limit clip on a throttled phone. | The page fetches no clip before a tap. Normal and suffix ranges return partial bytes, invalid ranges are rejected, and measured origin traffic stays proportional to the requested range. | Browser and real Safari |
| 07-A | Import real CSV, digital PDF and Marathi photo fixtures through the queue. Include duplicate POS IDs, invalid prices, ₹1,200.50 and पोहे ८०. | Suggestions keep provenance, exact paise and stable IDs where supported. Uncertain values require correction. Applying selected rows changes the draft once and leaves the published menu alone. | SQS, worker and browser |
| 07-B | Replay a delivery or apply action, fail SQS enqueue, replace a processing job, and revoke scope before it completes. | Retry recovers an enqueue failure, stale work cannot overwrite the new result, and revoked work reaches a visible terminal state without publishing or retaining unjustified source data. | API, SQS and PostgreSQL |
| 08-A | Publish with an approved Marathi name, an unapproved Hindi name, and an edited but unapproved draft. Race publish or restore in two tabs. | Locale fallback uses approved source facts, stale drafts stay private, and only one action advances a version with a corresponding outbox event. | API and PostgreSQL |
| 08-B | Restore an earlier version after revoking old media or requiring new declarations. | Restore creates a traceable new version from allowed facts, does not restore revoked media, and refuses an ineligible historical snapshot. | PostgreSQL and QR |
| 09-A | Scan a printed QR on Android/iOS and selected payment-app browsers. Try EN/HI/MR, keyboard, screen reader, slow 4G, and print readability. | A signed-out guest can browse at the intended HTTPS origin. Budget is ≤200 KB initial compressed JS/CSS and p75 LCP ≤3.5 s at 1.6 Mbps with 150 ms RTT. Record devices and repetitions. | Phone and deployed origin |
| 09-B | Keep a QR tab open through republish, QR replacement, and a temporary outage. Test again with a fresh instance and after the five-minute fallback cap. | New prices supersede the old snapshot, retirement removes access and fallback, and a bounded stale notice appears only when a known menu is still eligible for fallback. | Browser and deployed origin |
| 10-A | Toggle a published dish sold out, clear it, then test exact opening/closing of an overnight window and midnight in Asia/Kolkata. | An open guest page updates at the next five-second poll under healthy local conditions. Daily and persistent overrides behave correctly and no menu republish is needed. | PostgreSQL and browser |
| 10-B | Fail the availability request and restore it. Change stock between selection and delivery during a private voice turn. | Browse stays available with a staff-check notice, then recovers. The private tester withholds a stale price. | Browser and fake adapters |
| 11-A | Reject obsolete notice, extra location data, whitespace, oversized input and a closed in-flight turn. Request a Marathi fallback. | HTTP returns the expected 400/404/429, the fixed localized response is uncached, and storage sees only turn metadata. | **Added HTTP regressions** |
| 11-B | Start 75 sessions, attempt the 76th, use another QR and expire the start window. Complete multiple opted-in turns and compare the review expiry. | The cap is per QR, a fresh window accepts starts, and the redacted record retains the same expiry at original session start +14 days. | **Added Redis regressions** |
| 11-C | On the deployed path, deny location, leave consent unchecked, open two tabs, send a synthetic marker and end while a turn is pending. Repeat with Redis unavailable and then restored. | No location, mic or AI provider is accessed. No late reply is released. The marker is absent from logs, URLs, Redis and browser storage. The menu stays usable during throttling or Redis outage. | Browser with real Redis |
| 11-D | Opt in, send a turn, close, reload and use the review receipt. Repeat after retirement. | Only the redacted record remains after close, deletion works separately from session access, and late completion cannot recreate the record. Production backups follow the same retention boundary. | Browser and deployment |

## What to verify with the restaurant owner

1. From a phone, sign in as the manager, set a dish to ₹125.50, approve its
   details, publish it, and print the QR. Use the actual guest HTTPS origin.
2. Open the QR signed out. Change language, request a video with a tap, and
   leave the page open. On the admin phone, change the price and publish,
   mark the dish sold out, and replace the QR. Record what the diner sees
   without reloading and after a fresh scan.
3. Start chat with review off. Then start a separate chat with review on,
   close it, reload, and delete the review record. Confirm that browsing
   still works. Record phone, browser, tested commit and pass or fail.

For the later public-voice release, score **≥90% Marathi required-slot
accuracy on ≥60 distinct requests**, **≤5% false stops on ≥50 playback
trials without intended interruption**, and **p95 ≤2.0 seconds from
client end-of-turn to first usable audio on ≥100 turns**. Count timeouts
and failed speech starts as misses. Measure tap or VAD end and the first
played sample on the client clock. Capture server stages separately,
alternate raw adapters and graph order, verify native routes withhold
output until validation, and follow the protocol's consent and deletion
rules for a fresh cohort. [Voice protocol](phase-02-protocol.md)

## Codex features that fit the next pass

- **Multi-agent review** is useful for independent checks of CI, data
  boundaries and guest UX. Give each agent the commit, paths, constraints and
  expected evidence, then have one agent reconcile overlap and rerun the
  highest-impact findings. This audit used four agents. [Codex multi-agent](https://developers.openai.com/codex/multi-agent)
- **`/review` and GitHub Codex review** fit a hardening PR against `dev`.
  Ask for regressions in menu revision handling, RLS, queue retries and
  retention. Keep the actual PR checks required independently. [CLI commands](https://developers.openai.com/codex/cli/slash-commands) · [GitHub integration](https://developers.openai.com/codex/integrations/github)
- **`/goal`** fits the follow-up once the acceptance criteria are agreed.
  A concrete goal is to fix QR freshness, land a reproducible Playwright
  journey and prove a green PR run with links. Playwright runs the browser
  assertions in CI. [CLI commands](https://developers.openai.com/codex/cli/slash-commands)
- **Skills and Automations** fit recurring QA after the commands are
  stable. A project skill can document fixture setup and evidence collection.
  A scheduled audit can check for failed CI and report flaky tests or
  contract drift. [Skills](https://developers.openai.com/codex/skills) · [Automations](https://developers.openai.com/codex/automations)

## Local evidence from this audit

- Workspace production build, lint, and typecheck passed. The fresh
  Compose project reported all four apps and three dependencies healthy.
- All 29 API and web tests passed with a disposable PostgreSQL database and
  Redis enabled. The new coverage comprises 11 HTTP cases and one Redis
  start-limit case, plus stronger assertions on review retention.
- All 20 Python tests passed, including the local SQS worker test and
  mocked voice cases.
- Contract regeneration produced no drift and oasdiff reported no changes
  against `origin/dev`. Environment ignore checks and the Git history
  secret scan passed.
- The isolated phone-sized Chromium run passed admin edit, declaration
  review and publication, anonymous QR chat, opt-in deletion after reload,
  and reading the menu after the seventh turn was throttled.
- These checks used synthetic fixtures. This audit did not run hosted PR CI,
  the real-device voice benchmark, a deployed CDN, or a restaurant review.

With the development Redis container running, rerun the added guest-chat
checks from the repository root.

```sh
GUEST_REDIS_TEST_URL=redis://127.0.0.1:6379/15 pnpm --filter @tastemate/api exec jest --runInBand guest-chat
```
