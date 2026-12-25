# Private menu voice preview

Voice is the next product priority. The Phase 02 text-first result is the
historical feasibility decision. This preview lets the owner test an
integrated voice turn against a published restaurant menu.

## Try a turn

Publish a test menu, then open **Restaurant admin → Test menu voice**.
Choose Marathi or English, record a price question or a recommendation request, and tap
**Finish question**. Sarvam Saaras v4 transcribes the recording and the
tester displays the transcript under **Heard**. The preview matches clear
price questions directly against published dish names. Other questions,
including requests such as “मला काहीतरी क्रिस्पी खायचं आहे”, use the same
checked menu path as guest text chat. They require a published menu with an active
QR code. The tester opens a temporary chat with review storage off and
closes it after the recommendation. The voice path rechecks availability
before releasing the answer.
TasteMate formats the dish name and price from that version before sending
the answer to Sarvam Bulbul. The preview also accepts a typed question and
shows the answer without requesting speech synthesis.

**Stop turn** cancels the browser request and playback. A new turn drops any
earlier response from the browser. In-flight provider steps may finish, but
an abandoned turn does not release stale audio to the tester. The preview
does not save raw audio or transcripts. Use synthetic or consented questions.

This is push-to-talk for price lookups and single-turn recommendations. Phase 10 now rechecks live stock and serving hours before releasing a price.
Streaming, voice barge-in and broader recommendation slots belong to the
integrated voice rollout. The client playback event shown in the tester is
diagnostic. It does not measure the first usable audio sample required by
the [Phase 02 benchmark](phase-02-protocol.md).

## Configuration

Configure the same random `VOICE_PREVIEW_TOKEN` on the web and AI processes.
The browser never receives the token. Set the web server's `AI_ORIGIN` and
the AI server's `MENU_API_ORIGIN` to the internal service addresses.

- `VOICE_PREVIEW_MODE=mock` exercises the path without paid calls and labels
  the result as simulated.
- `VOICE_PREVIEW_MODE=sarvam` uses `SARVAM_API_KEY` and `GEMINI_API_KEY` from
  private process configuration. Keep these values out of Git.
- With `VOICE_PREVIEW_MODE=off` or no private token, the route is disabled.

The preview is separate from customer voice admission. Before public voice,
complete the server-side admission controls and score the integrated route
against the Marathi slot accuracy, false-stop and first-usable-audio gates.

## Local verification

All 13 AI tests passed. A mobile-sized Chromium run with a simulated
microphone and mocked providers verified a recorded Marathi turn, an English
typed fallback, published price accuracy, cancellation without a late
response, and the staff sign-in boundary. The owner reported that the private voice test worked on the demo menu. The
formal physical-phone benchmark is still pending.
