# Phase 16 · Interruptible guest voice

**Status** · Implemented for gated testing. Guest voice stays off under the Phase 02 text-first decision while device and provider acceptance is pending.

## Guest flow

Open a live QR menu and start a chat. In a voice-enabled fixture, tap **Start voice** to verify access, then **Record a question**. Tap **Finish recording** or wait for the 12-second limit. TasteMate shows the transcript and its checked menu reply, plays the audio, and lets the guest save recommended dishes to the shortlist. If the browser blocks autoplay, tap Play. **Stop voice turn** stops recording, a pending answer, or playback. **Stop and record a new question** interrupts the active answer and starts another recording. A short disconnect offers **Reconnect voice** within the existing lease's reconnect window. Guests can type in the same chat if voice is unavailable.

This path uses push-to-talk and a deliberate tap to interrupt. Capture is bounded to 12 seconds in the browser and a 2 MB upload. Sarvam Saaras produces a final transcript. The same LangGraph and NestJS menu tools used by written chat check that transcript with the session's locale and preferences. Sarvam Bulbul prepares audio from the checked reply, including dish names and prices. The server checks availability, the active turn ID, and the voice lease again before releasing the WAV, captions and cards together. The browser discards replies for stopped turns. Audio and transcripts are held in memory for the request or chat display. Persisted turn data is limited to the existing bounded session state and optional redacted review record.

The Phase 15 pass, voice budget, manager pause and platform pause apply. A pause blocks further server output and the browser stops playback when its next heartbeat detects the pause. This integration buffers the final response and uses an explicit tap for interruption. Automatic acoustic interruption and provider-native realtime routes require separate validation.

## Local fixture configuration

Use a disposable outlet with an approved, published menu and an active QR. Follow the Phase 15 mock configuration, with matching `VOICE_WORKLOAD_TOKEN` in web, API and AI, matching `VOICE_WEB_TOKEN` in web and API, and matching `RECOMMENDATION_WORKLOAD_TOKEN` in API and AI. Set the web and service origins to the local ports and use `VOICE_PROVIDER_MODE=mock` and `VOICE_TURNSTILE_MODE=mock`. A browser fixture must stub Turnstile with the fixture challenge. The mock uses a fixed transcript and a silent WAV. The voice and text model calls can be exercised with local adapters and zero paid provider traffic. Keep the outlet paused outside the fixture. [Phase 15 configuration](phase-15.md)

## Local verification

- A phone-sized Chromium session exercised admission, denied microphone permission, microphone capture, recording and in-flight cancellation, captions, checked menu cards, playback and stop, saving to the shortlist, reconnecting, platform pause, text fallback, chat close and usage settlement. The browser used a synthetic microphone and the services used the mock provider.
- Passed 45 API tests with migrated PostgreSQL and Redis, 31 AI tests, one web test, and five worker tests. The AI tests checked that a cancelled turn and a recommendation invalidated after synthesis both withhold audio and cards. The Redis test checked that a stopped voice turn leaves the newer turn and written chat state available.
- Generated API and AI contracts twice with matching checksums. OpenAPI compatibility passed against the previous local commit, `3e58fef`.

## Acceptance before public voice

- Run the Phase 02 gates on physical Android and iPhone devices, with consented Marathi audio from restaurant conditions and the planned device, network and noise profiles. Include Hindi and Hinglish, speaker echo, deliberate interruption during the graph and playback, quota failures and spoken prices.
- Measure the end-of-turn and first usable sample on the client clock. The server reports separate stage timings in the gated voice response. A mock WAV and a browser playback event do not validate those latency thresholds.
- Keep any native provider route ineligible until it demonstrates that recommendation output can be withheld through validation. [Phase 02 benchmark protocol](phase-02-protocol.md)
