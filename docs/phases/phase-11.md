# Phase 11 · Guest session, privacy and text shell

**Status · Verified locally**

Guests open **Menu chat** from a published QR menu. The notice explains the
four-hour chat limit and the optional review record before the guest starts.
The shell works in English, Hindi and Marathi. It accepts a typed question
and directs the guest to the published menu or restaurant staff with a fixed
reply. Grounded answers are scheduled for Phase 13.

## Session and data handling

- The API binds each anonymous session and server-generated thread ID to
  the active QR code for the restaurant. The browser holds the session
  token in an HTTP-only cookie scoped to the QR path.
- Redis 7 uses an absolute expiry four hours after session creation. Reads
  and writes leave that timestamp in place. Ending the session removes its
  checkpoint and pending turn together. A delayed result cannot reopen it.
- The question is kept in the current page's memory to display the
  conversation, and the page clears it when the guest ends chat or reaches
  expiry. Redis receives an outcome and turn ID for the checkpoint. There
  are no provider calls or transcript logging from the shell.
- Review is unchecked by default. After an opted-in turn, Redis can retain
  a redacted placeholder and fixed outcome for up to 14 days from session
  start. The guest can delete it and withdraw consent with **Delete review
  record**, including after ending the session. There is no review reader in
  this phase.
- Each QR accepts up to 75 chat starts per minute, and each session accepts
  six turns per minute with one in flight. Menu browsing works independently
  of chat limits and Redis.

The API uses `GUEST_REDIS_URL` and defaults to the workspace's local Redis.
Both AI feature flags still default to OFF. The Redis checkpoint stores
bounded shell state. A LangGraph saver still needs its own compatibility
and expiry review when recommendations are integrated.

## Verification

Run the Redis integration tests against a local dependency instance.

```sh
GUEST_REDIS_TEST_URL=redis://127.0.0.1:6379/15 pnpm --filter @tastemate/api exec jest --runInBand session.store
```

The CI smoke job includes these tests. The cases cover cross-session and
cross-QR isolation, absolute expiry, deletion of pending state, rejection
of late writes, review deletion after close and while a turn is pending,
and turn throttling.

All 17 API and web tests passed with disposable PostgreSQL and Redis 7.4.7
enabled. Workspace lint, typecheck and build passed. OpenAPI generation
passed, and oasdiff reported no breaking changes against `origin/dev`.
A phone-sized Chromium session verified signed-out access, default-off
review, the fixed reply, clearing messages on close, deletion after a
reload, and successful menu browsing after the seventh turn was throttled.
Hosted CI is pending.
