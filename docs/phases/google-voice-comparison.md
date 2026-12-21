# TasteMate voice comparison

Private demo for phases 15 and 16. Both development branches contain both engines so the same guest can compare replies on one device. The branch selects the starting engine. A URL override takes priority.

| Branch | Demo path |
| --- | --- |
| `feature/gemini-live` | `/menu/<code>/chat?voice=live` |
| `feature/gemini-flash-lite-wavenet` | `/menu/<code>/chat?voice=flash` |

Use the [vegetarian demo](vegetarian-voice-demo.md) for the database, Redis, workload token and published Tulsi menu. Keep provider settings off in automated tests. For a private test with synthetic questions, set the following in the respective server environments and restart them. Restrict keys to the relevant APIs. Never use client-visible environment variables.

| Process | Settings |
| --- | --- |
| Next.js | `VOICE_ENABLED=true`, `GOOGLE_VOICE_TRIAL=true`, `GEMINI_API_KEY` for the Gemini Developer API and `GOOGLE_TTS_API_KEY` for Google Cloud Text-to-Speech with billing enabled |
| FastAPI | `TEXT_PROVIDER_MODE=gemini`, `GEMINI_API_KEY`, `TEXT_GEMINI_MODEL=gemini-3.1-flash-lite`. Use `rules` for deterministic offline menu lookup. |
| NestJS and FastAPI | Keep `TEXT_CHAT_ENABLED=true` and matching workload tokens. |

Live requires only the Gemini key. The default web models are `gemini-live-1` and `gemini-3.1-flash-lite`. Override with `GEMINI_LIVE_MODEL` or `GEMINI_FLASH_MODEL` if the account offers other compatible models. Both voice paths use the same existing guest turn service. Its planner is independent of the voice switch. Configure it once for a fair comparison.

## Phone check

Use HTTPS and a browser with AudioWorklet. Start chat, choose the engine and tap Talk to TasteMate. Switch languages within one conversation.

1. Ask “मला काहीतरी कुरकुरीत खायचं आहे.”
2. Ask “पहला वाला कितना तीखा है?” and then “How much is it?”
3. Interrupt a reply and ask “अब कुछ मीठा चाहिए.”
4. Ask “वडापाव गोड असतो का?” and verify the sweetness score is 2 out of 10.
5. Stop voice and switch the dropdown. This preserves menu memory. End chat and start a new one for a clean comparison. Repeat on the same connection. The displayed timing estimates time from the last loud microphone frame to scheduled playback. Background noise and echo can affect it.

The trial is limited to published demo dishes and active guest sessions. The server throttles provider starts per session in process. Client capture stops after a minute idle, five minutes total, tab hiding, or Stop. The menu API still limits questions to six per minute. This trial lacks distributed admission and spend enforcement. Keep it private and set provider quotas.

Live streams microphone PCM to Google over a constrained WebSocket with a single-use credential. Each tool call checks the menu. Playback waits for a complete output transcript that matches the checked answer after normalization. Differences such as spoken numbers can cause a text-only response. This check adds delay. Flash-Lite receives one short audio clip at a time, returns a transcript and language, and WaveNet speaks the validated answer. A missing voice credential or failed speech response leaves text available. Neither demo bypasses the kitchen handoff for dietary safety.

See [Gemini Live credentials](https://ai.google.dev/gemini-api/docs/live-api/ephemeral-tokens), [audio input](https://ai.google.dev/gemini-api/docs/audio) and [Cloud TTS](https://cloud.google.com/text-to-speech/docs/voices).
