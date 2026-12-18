# Phase 15 · Voice admission, usage and controls

**Status · Implemented and verified with a mock voice stream**

The **Guest voice settings** page lets the restaurant manager pause voice,
set local hours, and change the hourly cap within the plan. The page shows
reconciled usage and usage still held in reservations. The outlet starts
paused. `VOICE_ENABLED` defaults to false. A separate platform credential
can pause the installation through `/internal/voice-platform`.

With a Turnstile site key configured, the chat's **Check voice access**
button loads the widget on demand. NestJS verifies the token, action and
hostname, then issues a signed one-use pass valid for at most 60 seconds.
The separate guest microphone and live audio connection are Phase 16.

The Python workload redeems the pass before opening its stream. Redis
checks the guest session, browser, shared-network limit and active pool. It
enforces hourly and daily starts, a five-minute maximum lease, a 30-second
idle timeout and a 10-second reconnect window after detaching. Postgres
holds up to five minutes against the outlet's monthly allowance before
the lease is returned. A usage receipt settles the actual billed duration
once. An unacknowledged receipt keeps the reservation charged. A superseded
connection cannot settle a resumed lease.

Changes to the outlet or platform policy invalidate outstanding passes
and active leases. The mock stream checks once per second and stops when
voice is paused or the guest session ends. QR browsing and text use their
existing paths. Voice admission accepts no coordinates. When a trusted
ingress supplies a client address, Redis uses an HMAC bucket for short-lived
network throttling. A missing address uses the shared fallback bucket.

## Configuration for a gated test

- Apply migration `0010_voice_admission.sql`. The admin outlet starts paused.
- Generate private values for `VOICE_SIGNING_KEY`, `VOICE_WEB_TOKEN`,
  `VOICE_WORKLOAD_TOKEN` and `VOICE_PLATFORM_TOKEN`. Share the web token
  with Next.js and the workload token with FastAPI. Keep the signing and
  platform credentials in NestJS.
- In the isolated mock stack, set `VOICE_ENABLED=true` in NestJS and
  FastAPI, `VOICE_PROVIDER_MODE=mock` in FastAPI and
  `VOICE_TURNSTILE_MODE=mock` in NestJS. The synthetic challenge is accepted
  only with the mock provider. Production verification uses the managed
  Turnstile site key, secret and expected hostname.
- Use the existing feature flags and a configured workload token for the
  guest text path. The private owner voice preview has its own configuration.

## Verification

The local tests covered one-use and expired passes, overnight hours, atomic
capacity across guests sharing a network, duplicate reconnects, the lease
deadline, an atomic monthly reservation, usage receipt retries and absent
provider credentials. An isolated NestJS, Redis, Postgres and FastAPI run
also verified manager settings, rejection of coordinates, a platform pause
that stopped an active mock stream, and text access after the pause.

The deployed Turnstile browser flow and real-provider device benchmarks
are still pending. Vendor metering and the live microphone come with the
Phase 16 integration.
